package recap

import (
	"context"
	"encoding/csv"
	"fmt"
	"io"
	"strconv"
	"strings"
	"time"

	"go.laravel.com/auth"
	"go.laravel.com/date"
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/policies"
)

const periodMonthPattern = `^\d{4}-(0[1-9]|1[0-2])$`

type RecapFilters struct {
	PeriodMonth string `json:"period_month" query:"period_month"`
	InstansiID  *int64 `json:"instansi_id" query:"instansi_id"`
	Format      string `json:"format" query:"format"`
}

type SendRemindersForm struct {
	PeriodMonth string  `json:"period_month"`
	InstansiID  *int64  `json:"instansi_id"`
	DivisiID    *int64  `json:"divisi_id"`
	DivisiIDs   []int64 `json:"divisi_ids"`
	Reason      string  `json:"reason"`
}

func (SendRemindersForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.SendReminders())
}

func (f *SendRemindersForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.PeriodMonth, rule.Required, rule.Regex(periodMonthPattern)),
		rule.Field(&f.InstansiID, model.Exists[models.Instansi]()),
		rule.Field(&f.DivisiID, model.Exists[models.Divisi]()),
		rule.Field(&f.Reason, rule.Max(500)),
	)
}

type RecapDivisionSummary struct {
	DivisiID              int64  `json:"divisi_id"`
	DivisiCode            string `json:"divisi_code"`
	DivisiName            string `json:"divisi_name"`
	SubmittedBatches      int    `json:"submitted_batches"`
	DraftBatches          int    `json:"draft_batches"`
	DraftBatchID          *int64 `json:"draft_batch_id,omitempty"`
	TotalRows             int    `json:"total_rows"`
	ValidationFlaggedRows int    `json:"validation_flagged_rows"`
	PublishedRows         int    `json:"published_rows"`
	ConflictRows          int    `json:"conflict_rows"`
	NeedsEvidenceRows     int    `json:"needs_evidence_rows"`
	PendingReviewRows     int    `json:"pending_review_rows"`
	IsComplete            bool   `json:"is_complete"`
}

type RecapSummary struct {
	PeriodMonth  string                 `json:"period_month"`
	InstansiID   *int64                 `json:"instansi_id"`
	InstansiName *string                `json:"instansi_name"`
	IsComplete   bool                   `json:"is_complete"`
	StatusLabel  string                 `json:"status_label"`
	Counts       map[string]int         `json:"counts"`
	Divisions    []RecapDivisionSummary `json:"divisions"`
}

func Index(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ViewRecap()); err != nil {
		return web.Fail(err)
	}

	filters, instansiID, err := resolveFilters(r)
	if err != nil {
		return web.Fail(err)
	}

	summary, err := BuildRecapSummary(r, filters.PeriodMonth, instansiID)
	if err != nil {
		return web.Fail(err)
	}

	instansis, err := loadAccessibleInstansis(r, models.CurrentUser(r))
	if err != nil {
		return web.Fail(err)
	}

	remQuery := model.Query[models.PeriodReminder]().
		With("divisi", "creator").
		WhereEq("period_month", filters.PeriodMonth).
		OrderByDesc("id").
		Limit(30)
	if instansiID != nil && *instansiID > 0 {
		remQuery = remQuery.WhereEq("instansi_id", *instansiID)
	}
	reminderHistory, err := remQuery.Get(r)
	if err != nil {
		return web.Fail(err)
	}

	return inertia.Render("Recap/Index", inertia.Props{
		"summary":          summary,
		"instansis":        instansis,
		"filters":          filters,
		"reminder_history": reminderHistory,
	})
}

func Export(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ViewRecap()); err != nil {
		return web.Fail(err)
	}

	filters, instansiID, err := resolveFilters(r)
	if err != nil {
		return web.Fail(err)
	}

	summary, err := BuildRecapSummary(r, filters.PeriodMonth, instansiID)
	if err != nil {
		return web.Fail(err)
	}

	masterQuery := model.Query[models.MasterRecord]().
		With("instansi", "owner_divisi").
		WhereEq("status", models.MasterPublished)
	if instansiID != nil && *instansiID > 0 {
		masterQuery = masterQuery.WhereEq("instansi_id", *instansiID)
	}
	records, err := masterQuery.OrderBy("entity_type").OrderBy("master_code").Get(r)
	if err != nil {
		return web.Fail(err)
	}

	instansiLabel := "Semua Instansi"
	if summary.InstansiName != nil {
		instansiLabel = *summary.InstansiName
	}

	metadata := [][]string{
		{"Rekap Data Master SIER", filters.PeriodMonth},
		{"Instansi", instansiLabel},
		{"Status Kelengkapan", summary.StatusLabel},
		{"Tenant Resmi", strconv.Itoa(summary.Counts[models.EntityTenant])},
		{"Aset Resmi", strconv.Itoa(summary.Counts[models.EntityAset])},
		{"Lokasi Resmi", strconv.Itoa(summary.Counts[models.EntityLokasi])},
		{"Utilitas Resmi", strconv.Itoa(summary.Counts[models.EntityUtilitas])},
	}
	tableHeaders := []string{"ID", "Instansi", "Divisi Pemilik", "Template Format", "Kode Master", "Nama", "Status", "Dipublikasikan Pada"}
	tableRows := make([][]string, 0, len(records))
	for _, rec := range records {
		instName := ""
		if rec.Instansi != nil {
			instName = rec.Instansi.Name
		}
		divName := ""
		if rec.OwnerDivisi != nil {
			divName = rec.OwnerDivisi.Name
		}
		publishedAt := ""
		if rec.PublishedAt != nil {
			publishedAt = rec.PublishedAt.Format(time.RFC3339)
		}
		tableRows = append(tableRows, []string{
			strconv.FormatInt(rec.ID, 10),
			instName,
			divName,
			rec.EntityType,
			rec.MasterCode,
			rec.Name,
			rec.Status,
			publishedAt,
		})
	}

	if strings.EqualFold(filters.Format, "xlsx") {
		filename := fmt.Sprintf("rekap-master-%s.xlsx", filters.PeriodMonth)
		return web.StreamDownload(filename, func(w io.Writer) error {
			return actions.WriteRecapXLSX(w, metadata, tableHeaders, tableRows)
		})
	}

	filename := fmt.Sprintf("rekap-master-%s.csv", filters.PeriodMonth)
	return web.StreamDownload(filename, func(w io.Writer) error {
		if _, err := w.Write([]byte{0xEF, 0xBB, 0xBF}); err != nil {
			return err
		}

		cw := csv.NewWriter(w)
		for _, row := range metadata {
			if err := cw.Write(row); err != nil {
				return err
			}
		}
		if err := cw.Write([]string{}); err != nil {
			return err
		}
		if err := cw.Write(tableHeaders); err != nil {
			return err
		}
		for _, row := range tableRows {
			if err := cw.Write(row); err != nil {
				return err
			}
		}

		cw.Flush()
		return cw.Error()
	})
}

func SendReminders(r *web.Request) *web.Response {
	form, err := r.Validate[SendRemindersForm]()
	if err != nil {
		return web.Fail(err)
	}

	user := models.CurrentUser(r)
	instansiID := form.InstansiID
	if user != nil && !user.HasRole(models.RoleTI) {
		if user.InstansiID != nil {
			instansiID = user.InstansiID
		} else if !user.IsAdminOrTI() {
			instansiID = user.InstansiID
		}
	}

	var actorID *int64
	if user != nil {
		actorID = &user.ID
	}

	targetDivisiIDs := make([]int64, 0, len(form.DivisiIDs)+1)
	if form.DivisiID != nil && *form.DivisiID > 0 {
		targetDivisiIDs = append(targetDivisiIDs, *form.DivisiID)
	}
	for _, id := range form.DivisiIDs {
		if id > 0 {
			targetDivisiIDs = append(targetDivisiIDs, id)
		}
	}

	// Enforce instansi scope on targeted divisions for non-TI actors (e.g. instansi-scoped Admin / PIC Master).
	if instansiID != nil && len(targetDivisiIDs) > 0 && (user == nil || !user.HasRole(models.RoleTI)) {
		divs, err := model.Query[models.Divisi]().WhereIn("id", targetDivisiIDs).Get(r)
		if err != nil {
			return web.Fail(err)
		}
		divInstansi := make(map[int64]int64, len(divs))
		for _, d := range divs {
			divInstansi[d.ID] = d.InstansiID
		}
		for _, reqDivID := range targetDivisiIDs {
			divInst, ok := divInstansi[reqDivID]
			if !ok || divInst != *instansiID {
				return web.Fail(auth.Deny("Anda tidak memiliki akses untuk mengirim pengingat ke divisi di luar instansi Anda."))
			}
		}
	}

	created, err := GeneratePeriodRemindersForDivisions(r, form.PeriodMonth, instansiID, targetDivisiIDs, strings.TrimSpace(form.Reason), actorID)
	if err != nil {
		return web.Fail(err)
	}

	if err := actions.RecordAudit(r, user, "recap.send_reminders", "period_reminder", nil, nil, map[string]any{
		"period_month":  form.PeriodMonth,
		"instansi_id":   instansiID,
		"divisi_ids":    targetDivisiIDs,
		"reason":        strings.TrimSpace(form.Reason),
		"created_count": created,
	}, nil); err != nil {
		return web.Fail(err)
	}

	if created > 0 {
		if len(targetDivisiIDs) == 1 {
			inertia.Flash(r, "toast", "Pengingat berhasil dikirim ke divisi terkait.")
		} else {
			inertia.Flash(r, "toast", fmt.Sprintf("%d pengingat periode berhasil dikirim.", created))
		}
	} else {
		inertia.Flash(r, "toast", "Pengingat serupa sudah terkirim dan belum dibaca. Tidak ada pengingat duplikat yang dikirim.")
	}

	return web.Back()
}

// GeneratePeriodReminders creates deduplicated unread PeriodReminder records
// for active divisions with an incomplete period or needs_evidence rows.
func GeneratePeriodReminders(ctx context.Context, periodMonth string, instansiID *int64, actorID *int64) (int, error) {
	return GeneratePeriodRemindersForDivisions(ctx, periodMonth, instansiID, nil, "", actorID)
}

// GeneratePeriodRemindersForDivisions creates deduplicated unread PeriodReminder records
// optionally scoped to specific target division IDs and with a custom reason.
func GeneratePeriodRemindersForDivisions(ctx context.Context, periodMonth string, instansiID *int64, targetDivisiIDs []int64, customReason string, actorID *int64) (int, error) {
	divQuery := model.Query[models.Divisi]().WhereEq("is_active", true).OrderBy("code").OrderBy("id")
	if instansiID != nil && *instansiID > 0 {
		divQuery = divQuery.WhereEq("instansi_id", *instansiID)
	}
	if len(targetDivisiIDs) > 0 {
		idsAny := make([]any, 0, len(targetDivisiIDs))
		for _, id := range targetDivisiIDs {
			idsAny = append(idsAny, id)
		}
		divQuery = divQuery.WhereIn("id", idsAny)
	}
	divisis, err := divQuery.Get(ctx)
	if err != nil {
		return 0, err
	}
	if len(divisis) == 0 {
		return 0, nil
	}

	batchQuery := model.Query[models.ImportBatch]().
		WhereEq("period_month", periodMonth).
		Where("status", "!=", models.BatchDraft)
	if instansiID != nil && *instansiID > 0 {
		batchQuery = batchQuery.WhereEq("instansi_id", *instansiID)
	}
	batches, err := batchQuery.Get(ctx)
	if err != nil {
		return 0, err
	}

	batchDivisi := make(map[int64]int64, len(batches))
	batchIDs := make([]any, 0, len(batches))
	submittedBatchesByDivisi := make(map[int64]int)
	for _, b := range batches {
		batchDivisi[b.ID] = b.DivisiID
		batchIDs = append(batchIDs, b.ID)
		if b.Status != models.BatchDraft {
			submittedBatchesByDivisi[b.DivisiID]++
		}
	}

	pendingByDivisi := make(map[int64]int)
	needsEvidenceByDivisi := make(map[int64]int)
	if len(batchIDs) > 0 {
		rows, err := model.Query[models.SubmissionRow]().WhereIn("batch_id", batchIDs).Get(ctx)
		if err != nil {
			return 0, err
		}
		for _, row := range rows {
			divID := batchDivisi[row.BatchID]
			if row.ReconciliationStatus == models.ReconcileNeedsEvidence {
				needsEvidenceByDivisi[divID]++
			}
			if row.ReconciliationStatus != models.ReconcilePublished && row.ReconciliationStatus != models.ReconcileRejected {
				pendingByDivisi[divID]++
			}
		}
	}

	existingQuery := model.Query[models.PeriodReminder]().
		WhereEq("period_month", periodMonth).
		WhereNull("read_at")
	if instansiID != nil && *instansiID > 0 {
		existingQuery = existingQuery.WhereEq("instansi_id", *instansiID)
	}
	existing, err := existingQuery.Get(ctx)
	if err != nil {
		return 0, err
	}

	type reminderKey struct {
		divisiID     int64
		reminderType string
	}
	seen := make(map[reminderKey]bool, len(existing))
	for _, rem := range existing {
		seen[reminderKey{divisiID: rem.DivisiID, reminderType: rem.ReminderType}] = true
	}

	created := 0
	createReminder := func(d models.Divisi, remType, msg string) error {
		key := reminderKey{divisiID: d.ID, reminderType: remType}
		if seen[key] {
			return nil
		}
		rem := models.PeriodReminder{
			InstansiID:   d.InstansiID,
			DivisiID:     d.ID,
			PeriodMonth:  periodMonth,
			ReminderType: remType,
			Message:      msg,
			CreatedBy:    actorID,
		}
		if err := model.Create(ctx, &rem); err != nil {
			return err
		}
		seen[key] = true
		created++
		return nil
	}

	for _, d := range divisis {
		submitted := submittedBatchesByDivisi[d.ID]
		pending := pendingByDivisi[d.ID]
		if submitted == 0 || pending > 0 {
			msg := customReason
			if msg == "" {
				if submitted == 0 {
					msg = fmt.Sprintf("Divisi %s belum mengirimkan laporan untuk periode %s.", d.Name, periodMonth)
				} else {
					msg = fmt.Sprintf("Periode %s untuk divisi %s masih memiliki %d baris data yang belum selesai.", periodMonth, d.Name, pending)
				}
			}
			if err := createReminder(d, models.ReminderIncompletePeriod, msg); err != nil {
				return created, err
			}
		}
		if needsEvidenceByDivisi[d.ID] > 0 {
			msg := customReason
			if msg == "" {
				msg = fmt.Sprintf("Terdapat %d baris data pada periode %s untuk divisi %s yang membutuhkan bukti klarifikasi.", needsEvidenceByDivisi[d.ID], periodMonth, d.Name)
			}
			if err := createReminder(d, models.ReminderNeedsEvidence, msg); err != nil {
				return created, err
			}
		}
	}

	return created, nil
}

func resolveFilters(r *web.Request) (RecapFilters, *int64, error) {
	filters, err := r.Query[RecapFilters]()
	if err != nil {
		return filters, nil, err
	}

	if _, parseErr := time.Parse("2006-01", filters.PeriodMonth); parseErr != nil {
		filters.PeriodMonth = date.Now(r).Format("2006-01")
	}

	user := models.CurrentUser(r)
	var instansiID *int64
	if user != nil && !user.IsAdminOrTI() {
		instansiID = user.InstansiID
		filters.InstansiID = user.InstansiID
	} else if filters.InstansiID != nil && *filters.InstansiID > 0 {
		instansiID = filters.InstansiID
	} else {
		filters.InstansiID = nil
	}

	return filters, instansiID, nil
}

func loadAccessibleInstansis(r *web.Request, user *models.User) ([]models.Instansi, error) {
	q := model.Query[models.Instansi]().OrderBy("code").OrderBy("id")
	if user != nil && !user.IsAdminOrTI() {
		if user.InstansiID == nil {
			return []models.Instansi{}, nil
		}
		q = q.WhereEq("id", *user.InstansiID)
	}
	return q.Get(r)
}

func BuildRecapSummary(ctx context.Context, periodMonth string, instansiID *int64) (RecapSummary, error) {
	counts := map[string]int{
		models.EntityTenant:   0,
		models.EntityAset:     0,
		models.EntityLokasi:   0,
		models.EntityUtilitas: 0,
	}

	masterQuery := model.Query[models.MasterRecord]().WhereEq("status", models.MasterPublished)
	if instansiID != nil {
		masterQuery = masterQuery.WhereEq("instansi_id", *instansiID)
	}
	masters, err := masterQuery.Get(ctx)
	if err != nil {
		return RecapSummary{}, err
	}
	for _, m := range masters {
		if _, ok := counts[m.EntityType]; ok {
			counts[m.EntityType]++
		}
	}

	var instansiName *string
	if instansiID != nil {
		inst, err := model.Find[models.Instansi](ctx, *instansiID)
		if err == nil {
			instansiName = &inst.Name
		}
	}

	divQuery := model.Query[models.Divisi]().WhereEq("is_active", true).OrderBy("code").OrderBy("id")
	if instansiID != nil {
		divQuery = divQuery.WhereEq("instansi_id", *instansiID)
	}
	divisis, err := divQuery.Get(ctx)
	if err != nil {
		return RecapSummary{}, err
	}

	batchQuery := model.Query[models.ImportBatch]().
		WhereEq("period_month", periodMonth).
		Where("status", "!=", models.BatchDraft)
	if instansiID != nil {
		batchQuery = batchQuery.WhereEq("instansi_id", *instansiID)
	}
	batches, err := batchQuery.Get(ctx)
	if err != nil {
		return RecapSummary{}, err
	}

	batchDivisi := make(map[int64]int64, len(batches))
	batchIsDraft := make(map[int64]bool, len(batches))
	batchIDs := make([]any, 0, len(batches))
	submittedBatchesByDivisi := make(map[int64]int)
	draftBatchesByDivisi := make(map[int64]int)
	draftBatchIDByDivisi := make(map[int64]int64)
	for _, b := range batches {
		batchDivisi[b.ID] = b.DivisiID
		batchIsDraft[b.ID] = b.Status == models.BatchDraft
		batchIDs = append(batchIDs, b.ID)
		if b.Status != models.BatchDraft {
			submittedBatchesByDivisi[b.DivisiID]++
		} else {
			draftBatchesByDivisi[b.DivisiID]++
			if prev, exists := draftBatchIDByDivisi[b.DivisiID]; !exists || b.ID > prev {
				draftBatchIDByDivisi[b.DivisiID] = b.ID
			}
		}
	}

	totalRowsByDivisi := make(map[int64]int)
	validationFlaggedByDivisi := make(map[int64]int)
	publishedRowsByDivisi := make(map[int64]int)
	conflictRowsByDivisi := make(map[int64]int)
	needsEvidenceByDivisi := make(map[int64]int)
	pendingReviewByDivisi := make(map[int64]int)
	unresolvedByDivisi := make(map[int64]int)

	if len(batchIDs) > 0 {
		rows, err := model.Query[models.SubmissionRow]().WhereIn("batch_id", batchIDs).Get(ctx)
		if err != nil {
			return RecapSummary{}, err
		}
		for _, row := range rows {
			divID := batchDivisi[row.BatchID]
			totalRowsByDivisi[divID]++
			if row.ValidationStatus == models.RowFlagged {
				validationFlaggedByDivisi[divID]++
			}
			if batchIsDraft[row.BatchID] {
				// Draft rows have not been submitted for reconciliation yet;
				// do not count draft validation issues as reconciliation conflicts.
				unresolvedByDivisi[divID]++
				continue
			}
			switch row.ReconciliationStatus {
			case models.ReconcilePublished:
				publishedRowsByDivisi[divID]++
			case models.ReconcileRejected:
				// Rejected rows do not block period completion.
			case models.ReconcileConflict:
				conflictRowsByDivisi[divID]++
				unresolvedByDivisi[divID]++
			case models.ReconcileNeedsEvidence:
				needsEvidenceByDivisi[divID]++
				unresolvedByDivisi[divID]++
			default:
				pendingReviewByDivisi[divID]++
				unresolvedByDivisi[divID]++
			}
		}
	}

	divisions := make([]RecapDivisionSummary, 0, len(divisis))
	overallComplete := len(divisis) > 0
	for _, d := range divisis {
		submitted := submittedBatchesByDivisi[d.ID]
		unresolved := unresolvedByDivisi[d.ID]
		complete := submitted > 0 && unresolved == 0
		if !complete {
			overallComplete = false
		}
		var draftBatchID *int64
		if id, ok := draftBatchIDByDivisi[d.ID]; ok {
			idCopy := id
			draftBatchID = &idCopy
		}
		divisions = append(divisions, RecapDivisionSummary{
			DivisiID:              d.ID,
			DivisiCode:            d.Code,
			DivisiName:            d.Name,
			SubmittedBatches:      submitted,
			DraftBatches:          draftBatchesByDivisi[d.ID],
			DraftBatchID:          draftBatchID,
			TotalRows:             totalRowsByDivisi[d.ID],
			ValidationFlaggedRows: validationFlaggedByDivisi[d.ID],
			PublishedRows:         publishedRowsByDivisi[d.ID],
			ConflictRows:          conflictRowsByDivisi[d.ID],
			NeedsEvidenceRows:     needsEvidenceByDivisi[d.ID],
			PendingReviewRows:     pendingReviewByDivisi[d.ID],
			IsComplete:            complete,
		})
	}

	statusLabel := "Belum lengkap"
	if overallComplete {
		statusLabel = "Lengkap"
	}

	return RecapSummary{
		PeriodMonth:  periodMonth,
		InstansiID:   instansiID,
		InstansiName: instansiName,
		IsComplete:   overallComplete,
		StatusLabel:  statusLabel,
		Counts:       counts,
		Divisions:    divisions,
	}, nil
}
