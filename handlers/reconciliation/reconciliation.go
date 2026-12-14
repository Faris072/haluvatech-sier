package reconciliation

import (
	"context"
	"errors"
	"fmt"
	"io"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"go.laravel.com/auth"
	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/storage"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/policies"
	"app/services"
)

type ReconciliationFilters struct {
	Status               string `json:"status"`
	ReconciliationStatus string `json:"reconciliation_status"`
	EntityType           string `json:"entity_type"`
	BatchID              string `json:"batch_id"`
	PeriodMonth          string `json:"period_month"`
}

type ReviewerNoteForm struct {
	ReviewerNote string `json:"reviewer_note"`
}

func (ReviewerNoteForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ReconcileData())
}

func (f *ReviewerNoteForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.ReviewerNote, rule.Required, rule.Max(2000)),
	)
}

type OptionalReviewerNoteForm struct {
	ReviewerNote *string `json:"reviewer_note"`
}

func (OptionalReviewerNoteForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ReconcileData())
}

func (f *OptionalReviewerNoteForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.ReviewerNote, rule.Max(2000)),
	)
}

type EvidenceNoteForm struct {
	EvidenceNote string      `json:"evidence_note"`
	EvidenceFile *web.Upload `json:"evidence_file"`

	batch models.ImportBatch
}

func (f *EvidenceNoteForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.SubmitEvidence(f.batch))
}

func (f *EvidenceNoteForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.EvidenceNote, rule.Required, rule.Max(2000)),
	)
}

type CorrectRowForm struct {
	Values map[string]any `json:"values"`
	Reason string         `json:"reason"`
}

func (CorrectRowForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ReconcileData())
}

func (f *CorrectRowForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Reason, rule.Required, rule.Max(2000)),
	)
}

func Index(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ViewSubmissionFlow()); err != nil {
		return web.Fail(err)
	}

	filters, err := r.Query[ReconciliationFilters]()
	if err != nil {
		return web.Fail(err)
	}
	if filters.Status == "" && filters.ReconciliationStatus != "" {
		filters.Status = filters.ReconciliationStatus
	}

	user := models.CurrentUser(r)
	batches, err := accessibleBatches(r, user)
	if err != nil {
		return web.Fail(err)
	}

	targetBatchIDs := filterBatchIDs(batches, filters.EntityType, filters.BatchID, filters.PeriodMonth)

	rowQuery := model.Query[models.SubmissionRow]().
		With("batch", "batch.divisi", "batch.template", "batch.template.columns", "conflict_master", "conflict_row")
	if len(targetBatchIDs) == 0 {
		rowQuery = rowQuery.WhereEq("batch_id", -1)
	} else {
		rowQuery = rowQuery.WhereIn("batch_id", targetBatchIDs)
	}

	if filters.Status == "action_needed" {
		rowQuery = rowQuery.WhereIn("reconciliation_status", []any{
			models.ReconcileConflict,
			models.ReconcileNeedsEvidence,
		})
	} else if strings.Contains(filters.Status, ",") {
		parts := strings.Split(filters.Status, ",")
		statuses := make([]any, 0, len(parts))
		for _, p := range parts {
			if trimmed := strings.TrimSpace(p); trimmed != "" {
				statuses = append(statuses, trimmed)
			}
		}
		if len(statuses) > 0 {
			rowQuery = rowQuery.WhereIn("reconciliation_status", statuses)
		}
	} else if filters.Status != "" {
		rowQuery = rowQuery.WhereEq("reconciliation_status", filters.Status)
	} else {
		rowQuery = rowQuery.Where("reconciliation_status", "!=", models.ReconcilePending)
	}

	rows, err := rowQuery.OrderByDesc("id").Paginate(r, r.Page(15))
	if err != nil {
		return web.Fail(err)
	}

	items := rows.Items()
	for i := range items {
		actions.MaskSubmissionRowForUser(&items[i], user)
		if items[i].ConflictMaster != nil {
			actions.MaskMasterForUser(items[i].ConflictMaster, user)
		}
		if items[i].ConflictRow != nil {
			actions.MaskSubmissionRowForUser(items[i].ConflictRow, user)
		}
	}

	pendingBatches := make([]models.ImportBatch, 0, len(batches))
	for _, b := range batches {
		if b.Status == models.BatchSubmitted || b.Status == models.BatchPartiallyPublished {
			pendingBatches = append(pendingBatches, b)
		}
	}

	return inertia.Render("Reconciliation/Index", inertia.Props{
		"rows":            rows,
		"batches":         batches,
		"pending_batches": pendingBatches,
		"filters":         filters,
	})
}

func RequestEvidence(r *web.Request) *web.Response {
	row, batch, err := loadRowAndBatch(r)
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.AccessBatch(batch)); err != nil {
		return web.Fail(err)
	}

	form, err := r.Validate[ReviewerNoteForm]()
	if err != nil {
		return web.Fail(err)
	}
	if row.ReconciliationStatus == models.ReconcilePublished || row.PublishedAt != nil {
		return web.Invalid("status", "Baris yang sudah terbit tidak dapat diubah.")
	}
	if err := ensureReviewStartedInTx(r, batch.ID, models.CurrentUser(r)); err != nil {
		return web.Invalid("status", err.Error())
	}

	oldStatus := row.ReconciliationStatus
	note := strings.TrimSpace(form.ReviewerNote)
	if err := model.Update(r, &row, db.Values{
		"reconciliation_status": models.ReconcileNeedsEvidence,
		"reviewer_note":         note,
	}); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(
		r,
		models.CurrentUser(r),
		"submission_row.request_evidence",
		"submission_row",
		&row.ID,
		map[string]any{"reconciliation_status": oldStatus},
		map[string]any{"reconciliation_status": models.ReconcileNeedsEvidence, "reviewer_note": note},
		&note,
	)

	inertia.Flash(r, "toast", "Permintaan bukti berhasil dikirim ke PIC Divisi.")
	return web.Back()
}

func SubmitEvidence(r *web.Request) *web.Response {
	row, batch, err := loadRowAndBatch(r)
	if err != nil {
		return web.Fail(err)
	}

	form := EvidenceNoteForm{batch: batch}
	if err := r.ValidateInto(&form); err != nil {
		return web.Fail(err)
	}

	oldStatus := row.ReconciliationStatus
	note := strings.TrimSpace(form.EvidenceNote)
	values := db.Values{
		"reconciliation_status": models.ReconcileConflict,
		"evidence_note":         note,
	}
	auditNew := map[string]any{
		"reconciliation_status": models.ReconcileConflict,
		"evidence_note":         note,
	}

	if form.EvidenceFile != nil {
		const maxEvidenceSize = 5 << 20
		ext := strings.ToLower(filepath.Ext(strings.TrimSpace(form.EvidenceFile.Name)))
		switch ext {
		case ".pdf", ".png", ".jpg", ".jpeg", ".txt", ".csv":
		default:
			return web.Invalid("evidence_file", "Format berkas bukti harus .pdf, .png, .jpg, .jpeg, .txt, atau .csv.")
		}
		if form.EvidenceFile.Size > maxEvidenceSize {
			return web.Invalid("evidence_file", "Ukuran berkas bukti maksimal 5 MB.")
		}

		f, err := form.EvidenceFile.Open()
		if err != nil {
			return web.Invalid("evidence_file", "Gagal membaca berkas bukti yang diunggah.")
		}
		content, readErr := io.ReadAll(f)
		_ = f.Close()
		if readErr != nil {
			return web.Invalid("evidence_file", "Gagal membaca isi berkas bukti.")
		}
		if int64(len(content)) > maxEvidenceSize {
			return web.Invalid("evidence_file", "Ukuran berkas bukti maksimal 5 MB.")
		}

		relPath := fmt.Sprintf("evidence/row-%d-%d%s", row.ID, time.Now().Unix(), ext)
		if err := storage.Put(r, relPath, content); err != nil {
			return web.Fail(err)
		}

		ocrRes, err := services.From(r).OCR.ExtractText(r, form.EvidenceFile.Name, form.EvidenceFile.ContentType(), content)
		if err != nil {
			return web.Fail(err)
		}

		values["evidence_file_name"] = form.EvidenceFile.Name
		values["evidence_file_path"] = relPath
		values["ocr_extracted_text"] = ocrRes.ExtractedText
		auditNew["evidence_file_name"] = form.EvidenceFile.Name
	}

	if err := model.Update(r, &row, values); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(
		r,
		models.CurrentUser(r),
		"submission_row.evidence_submitted",
		"submission_row",
		&row.ID,
		map[string]any{"reconciliation_status": oldStatus},
		auditNew,
		&note,
	)

	inertia.Flash(r, "toast", "Bukti klarifikasi berhasil dikirim untuk ditinjau ulang.")
	return web.Back()
}

func Approve(r *web.Request) *web.Response {
	row, batch, err := loadRowAndBatch(r)
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.AccessBatch(batch)); err != nil {
		return web.Fail(err)
	}

	form, err := r.Validate[OptionalReviewerNoteForm]()
	if err != nil {
		return web.Fail(err)
	}
	if row.ReconciliationStatus == models.ReconcilePublished || row.PublishedAt != nil {
		return web.Invalid("status", "Baris yang sudah terbit tidak dapat diubah.")
	}
	if err := ensureReviewStartedInTx(r, batch.ID, models.CurrentUser(r)); err != nil {
		return web.Invalid("status", err.Error())
	}

	oldStatus := row.ReconciliationStatus
	values := db.Values{
		"reconciliation_status": models.ReconcileApproved,
	}
	var reason *string
	if form.ReviewerNote != nil && strings.TrimSpace(*form.ReviewerNote) != "" {
		trimmed := strings.TrimSpace(*form.ReviewerNote)
		values["reviewer_note"] = trimmed
		reason = &trimmed
	}

	if err := model.Update(r, &row, values); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(
		r,
		models.CurrentUser(r),
		"submission_row.approved",
		"submission_row",
		&row.ID,
		map[string]any{"reconciliation_status": oldStatus},
		map[string]any{"reconciliation_status": models.ReconcileApproved, "reviewer_note": reason},
		reason,
	)

	inertia.Flash(r, "toast", "Baris data disetujui.")
	return web.Back()
}

func Reject(r *web.Request) *web.Response {
	row, batch, err := loadRowAndBatch(r)
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.AccessBatch(batch)); err != nil {
		return web.Fail(err)
	}

	form, err := r.Validate[ReviewerNoteForm]()
	if err != nil {
		return web.Fail(err)
	}
	if row.ReconciliationStatus == models.ReconcilePublished || row.PublishedAt != nil {
		return web.Invalid("status", "Baris yang sudah terbit tidak dapat diubah.")
	}
	if err := ensureReviewStartedInTx(r, batch.ID, models.CurrentUser(r)); err != nil {
		return web.Invalid("status", err.Error())
	}

	oldStatus := row.ReconciliationStatus
	note := strings.TrimSpace(form.ReviewerNote)
	if err := model.Update(r, &row, db.Values{
		"reconciliation_status": models.ReconcileRejected,
		"reviewer_note":         note,
	}); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(
		r,
		models.CurrentUser(r),
		"submission_row.rejected",
		"submission_row",
		&row.ID,
		map[string]any{"reconciliation_status": oldStatus},
		map[string]any{"reconciliation_status": models.ReconcileRejected, "reviewer_note": note},
		&note,
	)

	inertia.Flash(r, "toast", "Baris data ditolak.")
	return web.Back()
}

func CorrectRow(r *web.Request) *web.Response {
	row, batch, err := loadRowAndBatch(r)
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.AccessBatch(batch)); err != nil {
		return web.Fail(err)
	}

	form, err := r.Validate[CorrectRowForm]()
	if err != nil {
		return web.Fail(err)
	}
	if len(form.Values) == 0 {
		return web.Invalid("values", "Minimal satu nilai kolom harus diisi untuk koreksi.")
	}
	if row.ReconciliationStatus == models.ReconcilePublished || row.PublishedAt != nil {
		return web.Invalid("status", "Baris yang sudah terbit tidak dapat dikoreksi.")
	}
	if err := ensureReviewStartedInTx(r, batch.ID, models.CurrentUser(r)); err != nil {
		return web.Invalid("status", err.Error())
	}

	if _, err := actions.CorrectRowValues(r, models.CurrentUser(r), row.ID, form.Values, form.Reason); err != nil {
		return web.Invalid("reason", err.Error())
	}

	inertia.Flash(r, "toast", "Nilai baris berhasil dikoreksi.")
	return web.Back()
}

func PublishRow(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ReconcileData()); err != nil {
		return web.Fail(err)
	}

	row, batch, err := loadRowAndBatch(r)
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.AccessBatch(batch)); err != nil {
		return web.Fail(err)
	}
	if err := ensureReviewStartedInTx(r, batch.ID, models.CurrentUser(r)); err != nil {
		return web.Invalid("publish", err.Error())
	}

	if err := actions.PublishSubmissionRow(r, models.CurrentUser(r), row.ID); err != nil {
		return web.Invalid("publish", err.Error())
	}

	inertia.Flash(r, "toast", "Baris data berhasil dipublikasikan ke Master Data.")
	return web.Back()
}

func ReverifyReferences(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ReconcileData()); err != nil {
		return web.Fail(err)
	}

	row, batch, err := loadRowAndBatch(r)
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.AccessBatch(batch)); err != nil {
		return web.Fail(err)
	}
	if row.ReconciliationStatus == models.ReconcilePublished || row.PublishedAt != nil {
		return web.Invalid("status", "Baris yang sudah terbit tidak dapat diperiksa ulang.")
	}
	if err := ensureReviewStartedInTx(r, batch.ID, models.CurrentUser(r)); err != nil {
		return web.Invalid("status", err.Error())
	}

	_, msg, err := actions.ReverifyRowReferences(r, models.CurrentUser(r), row.ID)
	if err != nil {
		return web.Fail(err)
	}

	inertia.Flash(r, "toast", msg)
	return web.Back()
}

func TraceRow(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ViewSubmissionFlow()); err != nil {
		return web.Fail(err)
	}

	row, batch, err := loadRowAndBatch(r)
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.AccessBatch(batch)); err != nil {
		return web.Fail(err)
	}

	trace, err := actions.BuildSubmissionRowTrace(r, row.ID, models.CurrentUser(r))
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(trace)
}

func PublishCleanBatch(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ReconcileData()); err != nil {
		return web.Fail(err)
	}

	batch, err := model.FromRoute[models.ImportBatch](r, "batch")
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.AccessBatch(batch)); err != nil {
		return web.Fail(err)
	}
	if err := ensureReviewStartedInTx(r, batch.ID, models.CurrentUser(r)); err != nil {
		return web.Invalid("publish", err.Error())
	}

	publishedCount, skippedReasons, err := actions.PublishCleanBatchRows(r, models.CurrentUser(r), batch.ID)
	if err != nil {
		return web.Fail(err)
	}

	msg := fmt.Sprintf("%d baris berhasil dipublikasikan.", publishedCount)
	if len(skippedReasons) > 0 {
		msg = fmt.Sprintf("%d baris berhasil dipublikasikan, %d dilewati: %s", publishedCount, len(skippedReasons), strings.Join(skippedReasons, "; "))
	}

	inertia.Flash(r, "toast", msg)
	return web.Back()
}

func StartReview(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ReconcileData()); err != nil {
		return web.Fail(err)
	}

	batch, err := model.FromRoute[models.ImportBatch](r, "batch")
	if err != nil {
		return web.Fail(err)
	}
	if err := auth.Authorize(r, policies.AccessBatch(batch)); err != nil {
		return web.Fail(err)
	}

	actor := models.CurrentUser(r)
	if err := ensureReviewStartedInTx(r, batch.ID, actor); err != nil {
		return web.Invalid("status", err.Error())
	}

	inertia.Flash(r, "toast", "Pemeriksaan pengajuan telah dimulai. Pembatalan oleh PIC Divisi kini terkunci.")
	return web.Back()
}

func ensureReviewStartedInTx(ctx context.Context, batchID int64, actor *models.User) error {
	return db.Transaction(ctx, func(txCtx context.Context) error {
		lockedBatch, err := model.Query[models.ImportBatch]().
			WhereEq("id", batchID).
			LockForUpdate().
			First(txCtx)
		if err != nil {
			return err
		}
		if lockedBatch.Status == models.BatchDraft {
			return errors.New("pengajuan berstatus draf atau telah dibatalkan oleh PIC Divisi")
		}
		if lockedBatch.Status == models.BatchPublished || lockedBatch.Status == models.BatchRejected {
			return nil
		}
		if lockedBatch.ReviewStartedAt != nil {
			return nil
		}
		now := date.Now(txCtx)
		var actorID *int64
		if actor != nil {
			actorID = &actor.ID
		}
		if err := model.Update(txCtx, &lockedBatch, db.Values{
			"review_started_at": &now,
			"review_started_by": actorID,
		}); err != nil {
			return err
		}
		return actions.RecordAudit(
			txCtx,
			actor,
			"import_batch.review_started",
			"import_batch",
			&lockedBatch.ID,
			nil,
			map[string]any{"review_started_at": now},
			nil,
		)
	})
}

func loadRowAndBatch(r *web.Request) (models.SubmissionRow, models.ImportBatch, error) {
	row, err := model.FromRoute[models.SubmissionRow](r, "row")
	if err != nil {
		return models.SubmissionRow{}, models.ImportBatch{}, err
	}
	batch, err := model.Find[models.ImportBatch](r, row.BatchID)
	if err != nil {
		return models.SubmissionRow{}, models.ImportBatch{}, err
	}
	return row, batch, nil
}

func accessibleBatches(r *web.Request, user *models.User) ([]models.ImportBatch, error) {
	query := model.Query[models.ImportBatch]().
		With("divisi", "instansi", "template").
		Where("status", "!=", models.BatchDraft)
	if user == nil {
		query = query.WhereEq("id", -1)
	} else if user.IsTI() {
		// Superadmin TI can access all submitted batches across instansi and divisi.
	} else if user.HasRole(models.RoleAdmin) {
		if user.InstansiID != nil {
			query = query.WhereEq("instansi_id", *user.InstansiID)
		}
	} else if user.HasRole(models.RolePicMaster) {
		if user.InstansiID != nil {
			query = query.WhereEq("instansi_id", *user.InstansiID)
		} else {
			query = query.WhereEq("id", -1)
		}
	} else if user.HasRole(models.RolePicDivisi) {
		if user.DivisiID != nil {
			query = query.WhereEq("divisi_id", *user.DivisiID)
		} else {
			query = query.WhereEq("id", -1)
		}
	} else {
		query = query.WhereEq("id", -1)
	}

	return query.OrderByDesc("id").Get(r)
}

func filterBatchIDs(batches []models.ImportBatch, entityType, batchIDParam, periodMonth string) []int64 {
	var parsedBatchID int64
	if batchIDParam != "" && batchIDParam != "all" {
		id, err := strconv.ParseInt(batchIDParam, 10, 64)
		if err != nil || id <= 0 {
			return nil
		}
		parsedBatchID = id
	}

	ids := make([]int64, 0, len(batches))
	for _, b := range batches {
		if entityType != "" && b.EntityType != entityType {
			continue
		}
		if periodMonth != "" && b.PeriodMonth != periodMonth {
			continue
		}
		if parsedBatchID > 0 && b.ID != parsedBatchID {
			continue
		}
		ids = append(ids, b.ID)
	}
	return ids
}
