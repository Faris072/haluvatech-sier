package dashboard

import (
	"context"
	"regexp"
	"slices"
	"strings"

	"go.laravel.com/auth"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/handlers/recap"
	"app/models"
)

var dashboardPeriodPattern = regexp.MustCompile(`^\d{4}-\d{2}$`)

type DashboardFilters struct {
	PeriodMonth string `json:"period_month"`
}

func Show(r *web.Request) *web.Response {
	instansiCount, err := model.Query[models.Instansi]().WhereEq("is_active", true).Count(r)
	if err != nil {
		return web.Fail(err)
	}

	divisiCount, err := model.Query[models.Divisi]().WhereEq("is_active", true).Count(r)
	if err != nil {
		return web.Fail(err)
	}

	activeUsersCount, err := model.Query[models.User]().WhereEq("is_active", true).Count(r)
	if err != nil {
		return web.Fail(err)
	}

	var recentAuditLogs []models.AuditLog
	pendingSuggestionsCount := 0
	user := models.CurrentUser(r)
	if user != nil && user.IsAdminOrTI() {
		recentAuditLogs, err = model.Query[models.AuditLog]().
			With("actor").
			WhereNotIn("action", []any{"auth.login", "auth.logout"}).
			Latest("created_at").
			Latest("id").
			Limit(5).
			Get(r)
		if err != nil {
			return web.Fail(err)
		}
		pendingSuggestionsCount, err = model.Query[models.SuggestionDictionary]().
			WhereIn("status", []any{
				models.SuggestionPending,
				models.SuggestionAISuggested,
				models.SuggestionAmbiguous,
			}).
			Count(r)
		if err != nil {
			return web.Fail(err)
		}
	}

	currentMonth := date.Now(r).Format("2006-01")
	selectedPeriod := currentMonth
	if filters, err := r.Query[DashboardFilters](); err == nil {
		trimmed := strings.TrimSpace(filters.PeriodMonth)
		if dashboardPeriodPattern.MatchString(trimmed) {
			selectedPeriod = trimmed
		}
	}

	availablePeriods, err := loadAvailablePeriods(r, user, currentMonth, selectedPeriod)
	if err != nil {
		return web.Fail(err)
	}

	masterCounts := map[string]int{
		models.EntityTenant:   0,
		models.EntityAset:     0,
		models.EntityLokasi:   0,
		models.EntityUtilitas: 0,
	}
	periodStatus := map[string]any{
		"period_month": selectedPeriod,
		"status_label": "Belum lengkap",
		"is_complete":  false,
	}
	var divisions []recap.RecapDivisionSummary

	var divisionProgress []recap.RecapDivisionSummary
	if user != nil && (user.IsAdminOrTI() || user.InstansiID != nil) {
		var instansiID *int64
		if !user.IsAdminOrTI() {
			instansiID = user.InstansiID
		}
		summary, err := recap.BuildRecapSummary(r, selectedPeriod, instansiID)
		if err != nil {
			return web.Fail(err)
		}
		masterCounts = summary.Counts
		periodStatus["status_label"] = summary.StatusLabel
		periodStatus["is_complete"] = summary.IsComplete
		divisions = summary.Divisions
		divisionProgress = summary.Divisions
	}

	reconciliationCounts, err := loadReconciliationCounts(r, user, selectedPeriod)
	if err != nil {
		return web.Fail(err)
	}

	submissionStats, err := loadSubmissionStats(r, user, selectedPeriod)
	if err != nil {
		return web.Fail(err)
	}

	reminders, err := loadUnreadReminders(r, user)
	if err != nil {
		return web.Fail(err)
	}

	totalPublishedMasters := 0
	for _, c := range masterCounts {
		totalPublishedMasters += c
	}

	props := inertia.Props{
		"stats": map[string]int{
			"instansi_count":          instansiCount,
			"divisi_count":            divisiCount,
			"active_users_count":      activeUsersCount,
			"total_batches":           submissionStats["total_batches"],
			"submitted_batches":       submissionStats["submitted_batches"],
			"draft_batches":           submissionStats["draft_batches"],
			"total_published_masters": totalPublishedMasters,
		},
		"recent_audit_logs":         recentAuditLogs,
		"pending_suggestions_count": pendingSuggestionsCount,
		"master_counts":             masterCounts,
		"reconciliation_counts": reconciliationCounts,
		"period_status":         periodStatus,
		"selected_period":       selectedPeriod,
		"available_periods":     availablePeriods,
		"divisions":             divisions,
		"reminders":             reminders,
	}

	if user != nil && user.HasRole(models.RolePicDivisi) && user.DivisiID != nil {
		if err := enrichPicDivisiProps(r, *user.DivisiID, reconciliationCounts, props); err != nil {
			return web.Fail(err)
		}
	}
	if user != nil && user.HasRole(models.RolePicMaster) && user.InstansiID != nil {
		if err := enrichPicMasterProps(r, *user.InstansiID, reconciliationCounts, divisionProgress, props); err != nil {
			return web.Fail(err)
		}
	}

	return inertia.Render("Dashboard", props)
}

func MarkReminderRead(r *web.Request) *web.Response {
	reminder, err := model.FromRoute[models.PeriodReminder](r, "reminder")
	if err != nil {
		return web.Fail(err)
	}

	if err := auth.Authorize(r, func(_ context.Context, user *models.User) error {
		return auth.Allow(canAccessReminder(user, reminder))
	}); err != nil {
		return web.Fail(err)
	}

	if reminder.ReadAt == nil {
		if err := model.Update(r, &reminder, db.Values{"read_at": date.Now(r)}); err != nil {
			return web.Fail(err)
		}
	}

	inertia.Flash(r, "toast", "Pengingat ditandai sudah dibaca.")
	return web.Back()
}

func canAccessReminder(user *models.User, reminder models.PeriodReminder) bool {
	if user == nil || !user.IsActive {
		return false
	}
	if user.IsAdminOrTI() {
		return true
	}
	if user.HasRole(models.RolePicMaster) && user.InstansiID != nil && *user.InstansiID == reminder.InstansiID {
		return true
	}
	if user.HasRole(models.RolePicDivisi) && user.DivisiID != nil && *user.DivisiID == reminder.DivisiID {
		return true
	}
	return false
}

func loadReconciliationCounts(ctx context.Context, user *models.User, periodMonth string) (map[string]int, error) {
	counts := map[string]int{
		models.ReconcileClean:         0,
		models.ReconcileConflict:      0,
		models.ReconcileNeedsEvidence: 0,
		models.ReconcileApproved:      0,
	}
	if user == nil {
		return counts, nil
	}

	batchQuery := model.Query[models.ImportBatch]()
	if periodMonth != "" {
		batchQuery = batchQuery.WhereEq("period_month", periodMonth)
	}
	if !user.IsAdminOrTI() {
		if user.HasRole(models.RolePicDivisi) {
			if user.DivisiID == nil {
				return counts, nil
			}
			batchQuery = batchQuery.WhereEq("divisi_id", *user.DivisiID)
		} else if user.InstansiID != nil {
			batchQuery = batchQuery.WhereEq("instansi_id", *user.InstansiID)
		} else {
			return counts, nil
		}
	}

	batches, err := batchQuery.Get(ctx)
	if err != nil {
		return counts, err
	}
	if len(batches) == 0 {
		return counts, nil
	}

	batchIDs := make([]any, 0, len(batches))
	for _, b := range batches {
		batchIDs = append(batchIDs, b.ID)
	}

	rows, err := model.Query[models.SubmissionRow]().
		WhereIn("batch_id", batchIDs).
		WhereIn("reconciliation_status", []any{
			models.ReconcileClean,
			models.ReconcileConflict,
			models.ReconcileNeedsEvidence,
			models.ReconcileApproved,
		}).
		Get(ctx)
	if err != nil {
		return counts, err
	}

	for _, row := range rows {
		if _, ok := counts[row.ReconciliationStatus]; ok {
			counts[row.ReconciliationStatus]++
		}
	}

	return counts, nil
}

func loadUnreadReminders(ctx context.Context, user *models.User) ([]models.PeriodReminder, error) {
	if user == nil || !user.IsActive {
		return []models.PeriodReminder{}, nil
	}

	q := model.Query[models.PeriodReminder]().
		With("instansi", "divisi").
		WhereNull("read_at").
		OrderByDesc("id").
		Limit(20)

	if !user.IsAdminOrTI() {
		switch {
		case user.HasRole(models.RolePicMaster) && user.InstansiID != nil:
			q = q.WhereEq("instansi_id", *user.InstansiID)
		case user.HasRole(models.RolePicDivisi) && user.DivisiID != nil:
			q = q.WhereEq("divisi_id", *user.DivisiID)
		default:
			return []models.PeriodReminder{}, nil
		}
	}

	return q.Get(ctx)
}

func loadSubmissionStats(ctx context.Context, user *models.User, periodMonth string) (map[string]int, error) {
	stats := map[string]int{
		"total_batches":     0,
		"submitted_batches": 0,
		"draft_batches":     0,
	}
	if user == nil {
		return stats, nil
	}

	q := model.Query[models.ImportBatch]()
	if periodMonth != "" {
		q = q.WhereEq("period_month", periodMonth)
	}
	if !user.IsAdminOrTI() {
		if user.HasRole(models.RolePicDivisi) {
			if user.DivisiID == nil {
				return stats, nil
			}
			q = q.WhereEq("divisi_id", *user.DivisiID)
		} else if user.InstansiID != nil {
			q = q.WhereEq("instansi_id", *user.InstansiID)
		} else {
			return stats, nil
		}
	}

	batches, err := q.Get(ctx)
	if err != nil {
		return stats, err
	}

	stats["total_batches"] = len(batches)
	for _, b := range batches {
		if b.Status == models.BatchDraft {
			stats["draft_batches"]++
		} else {
			stats["submitted_batches"]++
		}
	}

	return stats, nil
}

func loadAvailablePeriods(ctx context.Context, user *models.User, currentMonth, selectedPeriod string) ([]string, error) {
	seen := map[string]struct{}{
		currentMonth: {},
	}
	if selectedPeriod != "" {
		seen[selectedPeriod] = struct{}{}
	}

	if user != nil {
		q := model.Query[models.ImportBatch]()
		if !user.IsAdminOrTI() {
			if user.HasRole(models.RolePicDivisi) && user.DivisiID != nil {
				q = q.WhereEq("divisi_id", *user.DivisiID)
			} else if user.InstansiID != nil {
				q = q.WhereEq("instansi_id", *user.InstansiID)
			}
		}
		batches, err := q.OrderByDesc("period_month").Get(ctx)
		if err != nil {
			return nil, err
		}
		for _, b := range batches {
			if dashboardPeriodPattern.MatchString(b.PeriodMonth) {
				seen[b.PeriodMonth] = struct{}{}
			}
		}
	}

	periods := make([]string, 0, len(seen))
	for p := range seen {
		periods = append(periods, p)
	}
	slices.SortFunc(periods, func(a, b string) int {
		return strings.Compare(b, a)
	})
	return periods, nil
}

func enrichPicDivisiProps(
	ctx context.Context,
	divisiID int64,
	reconciliationCounts map[string]int,
	props inertia.Props,
) error {
	draftBatches, err := model.Query[models.ImportBatch]().
		With("instansi", "divisi").
		WhereEq("divisi_id", divisiID).
		WhereEq("status", models.BatchDraft).
		OrderByDesc("id").
		Get(ctx)
	if err != nil {
		return err
	}

	recentSubmissions, err := model.Query[models.ImportBatch]().
		With("instansi", "divisi").
		WhereEq("divisi_id", divisiID).
		OrderByDesc("id").
		Limit(5).
		Get(ctx)
	if err != nil {
		return err
	}

	rejectedCount, err := model.Query[models.ImportBatch]().
		WhereEq("divisi_id", divisiID).
		WhereEq("status", models.BatchRejected).
		Count(ctx)
	if err != nil {
		return err
	}

	needsFixCount := rejectedCount
	for _, b := range draftBatches {
		if b.FlaggedRows > 0 {
			needsFixCount++
		}
	}

	props["draft_batches"] = draftBatches
	props["draft_batches_count"] = len(draftBatches)
	props["needs_fix_count"] = needsFixCount
	props["evidence_requests_count"] = reconciliationCounts[models.ReconcileNeedsEvidence]
	props["recent_submissions"] = recentSubmissions
	return nil
}

func enrichPicMasterProps(
	ctx context.Context,
	instansiID int64,
	reconciliationCounts map[string]int,
	divisionProgress []recap.RecapDivisionSummary,
	props inertia.Props,
) error {
	pendingBatchesCount, err := model.Query[models.ImportBatch]().
		WhereEq("instansi_id", instansiID).
		WhereEq("status", models.BatchSubmitted).
		Count(ctx)
	if err != nil {
		return err
	}

	nonDraftBatches, err := model.Query[models.ImportBatch]().
		WhereEq("instansi_id", instansiID).
		Where("status", "!=", models.BatchDraft).
		Get(ctx)
	if err != nil {
		return err
	}

	duplicateCount := 0
	evidenceSubmittedCount := 0
	if len(nonDraftBatches) > 0 {
		batchIDs := make([]any, 0, len(nonDraftBatches))
		for _, b := range nonDraftBatches {
			batchIDs = append(batchIDs, b.ID)
		}

		rows, err := model.Query[models.SubmissionRow]().
			WhereIn("batch_id", batchIDs).
			Get(ctx)
		if err != nil {
			return err
		}

		for _, row := range rows {
			if row.ReconciliationStatus != models.ReconcilePublished && row.ReconciliationStatus != models.ReconcileRejected {
				if row.AnomalyType != nil && (*row.AnomalyType == models.AnomalyIntraDuplicate || *row.AnomalyType == models.AnomalyInterDuplicate) {
					duplicateCount++
				}
			}
			if row.ReconciliationStatus == models.ReconcileConflict || row.ReconciliationStatus == models.ReconcileNeedsEvidence {
				hasNote := row.EvidenceNote != nil && strings.TrimSpace(*row.EvidenceNote) != ""
				hasFile := row.EvidenceFileName != nil && strings.TrimSpace(*row.EvidenceFileName) != ""
				if hasNote || hasFile {
					evidenceSubmittedCount++
				}
			}
		}
	}

	props["pending_batches_count"] = pendingBatchesCount
	props["duplicate_count"] = duplicateCount
	props["conflict_count"] = reconciliationCounts[models.ReconcileConflict]
	props["needs_evidence_count"] = reconciliationCounts[models.ReconcileNeedsEvidence]
	props["evidence_submitted_count"] = evidenceSubmittedCount
	props["ready_to_publish_count"] = reconciliationCounts[models.ReconcileClean] + reconciliationCounts[models.ReconcileApproved]
	props["division_progress"] = divisionProgress
	return nil
}
