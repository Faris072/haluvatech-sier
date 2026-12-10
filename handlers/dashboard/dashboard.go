package dashboard

import (
	"context"

	"go.laravel.com/auth"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/handlers/recap"
	"app/models"
)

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
	user := models.CurrentUser(r)
	if user != nil && user.IsAdminOrTI() {
		recentAuditLogs, err = model.Query[models.AuditLog]().
			With("actor").
			Latest("created_at").
			Latest("id").
			Limit(5).
			Get(r)
		if err != nil {
			return web.Fail(err)
		}
	}

	currentMonth := date.Now(r).Format("2006-01")
	masterCounts := map[string]int{
		models.EntityTenant:   0,
		models.EntityAset:     0,
		models.EntityLokasi:   0,
		models.EntityUtilitas: 0,
	}
	periodStatus := map[string]any{
		"period_month": currentMonth,
		"status_label": "Belum lengkap",
		"is_complete":  false,
	}

	if user != nil && (user.IsAdminOrTI() || user.InstansiID != nil) {
		var instansiID *int64
		if !user.IsAdminOrTI() {
			instansiID = user.InstansiID
		}
		summary, err := recap.BuildRecapSummary(r, currentMonth, instansiID)
		if err != nil {
			return web.Fail(err)
		}
		masterCounts = summary.Counts
		periodStatus["status_label"] = summary.StatusLabel
		periodStatus["is_complete"] = summary.IsComplete
	}

	reconciliationCounts, err := loadReconciliationCounts(r, user)
	if err != nil {
		return web.Fail(err)
	}

	reminders, err := loadUnreadReminders(r, user)
	if err != nil {
		return web.Fail(err)
	}

	return inertia.Render("Dashboard", inertia.Props{
		"stats": map[string]int{
			"instansi_count":     instansiCount,
			"divisi_count":       divisiCount,
			"active_users_count": activeUsersCount,
		},
		"recent_audit_logs":     recentAuditLogs,
		"master_counts":         masterCounts,
		"reconciliation_counts": reconciliationCounts,
		"period_status":         periodStatus,
		"reminders":             reminders,
	})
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

func loadReconciliationCounts(ctx context.Context, user *models.User) (map[string]int, error) {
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
