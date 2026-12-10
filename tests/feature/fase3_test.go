package feature_test

import (
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/webtest"

	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestAISuggestionMappingAndPendingDictionary(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))
	picDivisi := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})

	seedTenantTemplate(t, client, &instansi.ID)

	csvContent := "kode_tenant,nama_tenant,nomor_pajak,luas_m2,status_operasional\n" +
		"TNT-AI-1,PT AI Nusantara,01.234.567.8-901.000,450,aktif\n"

	client.ActingAs(&picDivisi).
		From("/submissions").
		Upload("/submissions/import", url.Values{
			"entity_type":  {models.EntityTenant},
			"period_month": {"2026-12"},
		}, webtest.File{
			Field:   "file",
			Name:    "ai-tenants.csv",
			Content: []byte(csvContent),
		}).
		AssertRedirectContains("/submissions/")

	batch, err := model.Query[models.ImportBatch]().
		WhereEq("uploaded_by", picDivisi.ID).
		OrderByDesc("id").
		First(client.Context())
	if err != nil {
		t.Fatalf("expected import batch: %v", err)
	}

	if batch.ColumnMapping != nil && batch.ColumnMapping.V["nomor_pajak"] != "" {
		t.Fatalf("expected nomor_pajak to be unmapped initially, got %q", batch.ColumnMapping.V["nomor_pajak"])
	}

	client.ActingAs(&picDivisi).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Post(fmt.Sprintf("/submissions/%d/ai-suggest", batch.ID), nil).
		AssertRedirectBackWithoutErrors()

	updatedBatch, err := model.Find[models.ImportBatch](client.Context(), batch.ID)
	if err != nil {
		t.Fatalf("reload batch: %v", err)
	}
	if updatedBatch.ColumnMapping == nil || updatedBatch.ColumnMapping.V["nomor_pajak"] != "npwp" {
		t.Fatalf("expected AI to map nomor_pajak -> npwp, got %#v", updatedBatch.ColumnMapping)
	}

	client.AssertDatabaseHas("suggestion_dictionary", db.Values{
		"entity_type":       models.EntityTenant,
		"source_term":       "nomor_pajak",
		"target_column_key": "npwp",
		"status":            models.SuggestionPending,
	})

	row, err := model.Query[models.SubmissionRow]().
		WhereEq("batch_id", batch.ID).
		First(client.Context())
	if err != nil {
		t.Fatalf("expected submission row: %v", err)
	}
	if row.AIConfidence == nil || *row.AIConfidence <= 0 {
		t.Fatalf("expected populated ai_confidence > 0, got %v", row.AIConfidence)
	}
	if row.AIReason == nil || strings.TrimSpace(*row.AIReason) == "" {
		t.Fatalf("expected populated ai_reason, got %v", row.AIReason)
	}
}

func TestMockOCREvidenceUploadAndSensitiveMasking(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))

	picDivisi := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})
	picMasterMasked := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.CanViewSensitive = false
	})
	picMasterAllowed := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.CanViewSensitive = true
	})

	tpl := seedTenantTemplate(t, client, &instansi.ID)

	oldNPWP := "99.888.777.6-555.000"
	newNPWP := "12.345.678.9-000.000"
	ocrSecretLine := "Klarifikasi NPWP resmi: 12.345.678.9-000.000"

	sens := db.NewJSON(map[string]any{"npwp": oldNPWP})
	master := models.MasterRecord{
		InstansiID: instansi.ID,
		EntityType: models.EntityTenant,
		MasterCode: "TNT-OCR-1",
		Name:       "PT Bukti OCR",
		Attributes: db.NewJSON(map[string]any{
			"kode_tenant":        "TNT-OCR-1",
			"nama_tenant":        "PT Bukti OCR",
			"luas_m2":            float64(200),
			"status_operasional": "aktif",
		}),
		SensitiveAttributes: &sens,
		Status:              models.MasterPublished,
	}
	if err := model.Create(client.Context(), &master); err != nil {
		t.Fatalf("create master: %v", err)
	}

	batch := models.ImportBatch{
		InstansiID:  instansi.ID,
		DivisiID:    divisi.ID,
		UploadedBy:  picDivisi.ID,
		EntityType:  models.EntityTenant,
		TemplateID:  tpl.ID,
		PeriodMonth: "2026-12",
		SourceType:  "form",
		Status:      models.BatchSubmitted,
		TotalRows:   1,
		ValidRows:   1,
	}
	if err := model.Create(client.Context(), &batch); err != nil {
		t.Fatalf("create batch: %v", err)
	}

	norm := db.NewJSON(map[string]any{
		"kode_tenant":        "TNT-OCR-1",
		"nama_tenant":        "PT Bukti OCR",
		"luas_m2":            float64(200),
		"status_operasional": "aktif",
	})
	rowSens := db.NewJSON(map[string]any{"npwp": newNPWP})
	diffs := db.NewJSON([]models.FieldDiff{
		{
			ColumnKey:   "npwp",
			Label:       "NPWP",
			OldValue:    oldNPWP,
			NewValue:    newNPWP,
			IsSensitive: true,
		},
	})
	row := models.SubmissionRow{
		BatchID:              batch.ID,
		RowNumber:            1,
		RawData:              norm,
		NormalizedData:       &norm,
		SensitiveData:        &rowSens,
		OperationType:        "update",
		MatchedMasterID:      &master.ID,
		ValidationStatus:     models.RowValid,
		ReconciliationStatus: models.ReconcileNeedsEvidence,
		ConflictMasterID:     &master.ID,
		DiffSummary:          &diffs,
	}
	if err := model.Create(client.Context(), &row); err != nil {
		t.Fatalf("create row: %v", err)
	}

	client.ActingAs(&picDivisi).
		From("/reconciliation").
		Upload(fmt.Sprintf("/reconciliation/rows/%d/evidence", row.ID), url.Values{
			"evidence_note": {"Terlampir bukti klarifikasi NPWP"},
		}, webtest.File{
			Field:   "evidence_file",
			Name:    "bukti-npwp.txt",
			Content: []byte(ocrSecretLine),
		}).
		AssertRedirectBackWithoutErrors()

	updatedRow, err := model.Find[models.SubmissionRow](client.Context(), row.ID)
	if err != nil {
		t.Fatalf("reload row: %v", err)
	}
	if updatedRow.EvidenceFileName == nil || *updatedRow.EvidenceFileName != "bukti-npwp.txt" {
		t.Fatalf("expected evidence_file_name=bukti-npwp.txt, got %v", updatedRow.EvidenceFileName)
	}
	if updatedRow.OCRExtractedText == nil || !strings.Contains(*updatedRow.OCRExtractedText, ocrSecretLine) {
		t.Fatalf("expected ocr_extracted_text to contain %q, got %v", ocrSecretLine, updatedRow.OCRExtractedText)
	}

	client.ActingAs(&picMasterMasked).
		Get("/reconciliation").
		AssertOK().
		AssertInertia("Reconciliation/Index").
		AssertSee("[Sensitif - perlu pemeriksaan]").
		AssertDontSee(ocrSecretLine)

	client.ActingAs(&picMasterAllowed).
		Get("/reconciliation").
		AssertOK().
		AssertInertia("Reconciliation/Index").
		AssertSee(ocrSecretLine)
}

func TestRecapXLSXExport(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))
	picMaster := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
	})

	if err := model.Create(client.Context(), &models.MasterRecord{
		InstansiID:    instansi.ID,
		OwnerDivisiID: &divisi.ID,
		EntityType:    models.EntityTenant,
		MasterCode:    "TNT-XLSX-1",
		Name:          "PT Export Excel",
		Attributes:    db.NewJSON(map[string]any{"kode_tenant": "TNT-XLSX-1"}),
		Status:        models.MasterPublished,
	}); err != nil {
		t.Fatalf("create master record: %v", err)
	}

	exportURL := fmt.Sprintf("/recap/export?period_month=2026-12&instansi_id=%d&format=xlsx", instansi.ID)
	client.ActingAs(&picMaster).
		Get(exportURL).
		AssertOK().
		AssertHeaderContains("Content-Disposition", ".xlsx").
		AssertSee("PK")
}

func TestPeriodRemindersAndDashboardStats(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))

	picMaster := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
	})
	picDivisi := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})

	if err := model.Create(client.Context(), &models.MasterRecord{
		InstansiID:    instansi.ID,
		OwnerDivisiID: &divisi.ID,
		EntityType:    models.EntityTenant,
		MasterCode:    "TNT-DASH-1",
		Name:          "PT Dashboard",
		Attributes:    db.NewJSON(map[string]any{"kode_tenant": "TNT-DASH-1"}),
		Status:        models.MasterPublished,
	}); err != nil {
		t.Fatalf("create master record: %v", err)
	}

	client.ActingAs(&picMaster).
		From("/recap").
		Post("/recap/remind", url.Values{
			"period_month": {"2026-12"},
			"instansi_id":  {strconv.FormatInt(instansi.ID, 10)},
		}).
		AssertRedirectBackWithoutErrors()

	reminder, err := model.Query[models.PeriodReminder]().
		WhereEq("instansi_id", instansi.ID).
		WhereEq("divisi_id", divisi.ID).
		WhereEq("period_month", "2026-12").
		First(client.Context())
	if err != nil {
		t.Fatalf("expected period_reminder created: %v", err)
	}
	if reminder.ReadAt != nil {
		t.Fatalf("expected unread period_reminder (read_at=nil), got %v", reminder.ReadAt)
	}

	client.ActingAs(&picDivisi).
		Get("/dashboard").
		AssertOK().
		AssertInertia("Dashboard").
		AssertSee("master_counts").
		AssertSee("reconciliation_counts").
		AssertSee("period_status").
		AssertSee("reminders").
		AssertProp("reminders.0.id", reminder.ID)

	client.ActingAs(&picDivisi).
		From("/dashboard").
		Post(fmt.Sprintf("/reminders/%d/read", reminder.ID), nil).
		AssertRedirectBackWithoutErrors()

	readReminder, err := model.Find[models.PeriodReminder](client.Context(), reminder.ID)
	if err != nil {
		t.Fatalf("reload reminder: %v", err)
	}
	if readReminder.ReadAt == nil {
		t.Fatalf("expected read_at to be set after marking reminder read")
	}
}
