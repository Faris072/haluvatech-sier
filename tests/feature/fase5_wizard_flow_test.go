package feature_test

import (
	"bytes"
	"fmt"
	"net/url"
	"testing"

	"github.com/xuri/excelize/v2"
	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/webtest"

	"app/actions"
	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestFase5WizardFlowValueDictionaryAndUnregisteredRef(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))
	picDivisi := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RolePicDivisi
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})

	tpl := seedTenantTemplate(t, client, &instansi.ID)

	// Add a reference column (kode_lokasi) to the tenant template.
	if err := model.Create(client.Context(), &models.DataDictionaryColumn{
		TemplateID:     tpl.ID,
		ColumnKey:      "kode_lokasi",
		DisplayLabel:   "Kode Lokasi",
		DataType:       models.ColumnTypeString,
		RelationTarget: new(models.EntityLokasi),
		SortOrder:      10,
	}); err != nil {
		t.Fatalf("create relation col: %v", err)
	}

	// Create a value-scope suggestion in dictionary: ["pt maju", "maju jaya"] -> "PT Maju Jaya".
	rawTerms := db.NewJSON([]string{"pt maju", "maju jaya"})
	if err := model.Create(client.Context(), &models.SuggestionDictionary{
		EntityType:      models.EntityTenant,
		SourceTerm:      "PT Maju Jaya",
		RawTerms:        &rawTerms,
		TargetColumnKey: "nama_tenant",
		Scope:           models.SuggestionScopeValue,
		Status:          models.SuggestionApproved,
	}); err != nil {
		t.Fatalf("create value suggestion: %v", err)
	}

	// Step 1: Integration intake creates draft batch at wizard_step=2.
	client.ActingAs(&picDivisi).
		PostJSON("/submissions/integrate", map[string]any{
			"entity_type":  models.EntityTenant,
			"period_month": "2026-12",
			"source_app":   "ERP-SIER",
			"rows": []map[string]any{
				{
					"kode_tenant":        "TNT-WIZ-1",
					"nama_tenant":        "pt maju",
					"kode_lokasi":        "LOK-TIDAK-ADA",
					"luas_m2":            "120",
					"status_operasional": "aktif",
				},
			},
		}).
		AssertRedirectContains("/submissions/")

	batch, err := model.Query[models.ImportBatch]().
		WhereEq("divisi_id", divisi.ID).
		OrderByDesc("id").
		First(client.Context())
	if err != nil {
		t.Fatalf("find integration batch: %v", err)
	}
	if batch.SourceType != models.SourceIntegration || batch.WizardStep != 2 {
		t.Fatalf("expected source_type=integration wizard_step=2, got %s step=%d", batch.SourceType, batch.WizardStep)
	}

	// Step 2: UpdateMapping triggers SuggestRowValues and advances wizard_step=3.
	client.ActingAs(&picDivisi).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		PutJSON(fmt.Sprintf("/submissions/%d/mapping", batch.ID), map[string]any{
			"column_mapping": map[string]string{
				"kode_tenant":        "kode_tenant",
				"nama_tenant":        "nama_tenant",
				"kode_lokasi":        "kode_lokasi",
				"luas_m2":            "luas_m2",
				"status_operasional": "status_operasional",
			},
		}).
		AssertRedirectBackWithoutErrors()

	batch, _ = model.Find[models.ImportBatch](client.Context(), batch.ID)
	if batch.WizardStep != 3 {
		t.Fatalf("expected wizard_step=3 after UpdateMapping, got %d", batch.WizardStep)
	}

	row, err := model.Query[models.SubmissionRow]().WhereEq("batch_id", batch.ID).First(client.Context())
	if err != nil {
		t.Fatalf("find row: %v", err)
	}
	if row.SuggestedData == nil || row.SuggestedData.V["nama_tenant"] != "PT Maju Jaya" {
		t.Fatalf("expected suggested_data.nama_tenant=PT Maju Jaya, got %v", row.SuggestedData)
	}

	// Step 3: ConfirmValues updates raw_data, sets value_confirmed=true, advances wizard_step=4.
	client.ActingAs(&picDivisi).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		PostJSON(fmt.Sprintf("/submissions/%d/confirm-values", batch.ID), map[string]any{
			"rows": []map[string]any{
				{
					"id": row.ID,
					"data": map[string]any{
						"nama_tenant": "PT Maju Jaya",
					},
				},
			},
		}).
		AssertRedirectBackWithoutErrors()

	batch, _ = model.Find[models.ImportBatch](client.Context(), batch.ID)
	row, _ = model.Find[models.SubmissionRow](client.Context(), row.ID)
	if batch.WizardStep != 4 || !row.ValueConfirmed {
		t.Fatalf("expected wizard_step=4 and value_confirmed=true, got step=%d confirmed=%v", batch.WizardStep, row.ValueConfirmed)
	}

	// ReconcileBatch flags unregistered_ref for LOK-TIDAK-ADA.
	if err := actions.ReconcileBatch(client.Context(), &batch); err != nil {
		t.Fatalf("ReconcileBatch: %v", err)
	}
	row, _ = model.Find[models.SubmissionRow](client.Context(), row.ID)
	if row.AnomalyType == nil || *row.AnomalyType != models.AnomalyUnregisteredRef {
		t.Fatalf("expected anomaly_type=%s, got %v", models.AnomalyUnregisteredRef, row.AnomalyType)
	}

	// Hardfile OCR endpoint creates draft batch with source_type=hardfile.
	client.ActingAs(&picDivisi).
		From("/submissions").
		Upload("/submissions/hardfile", url.Values{
			"entity_type":  {models.EntityTenant},
			"period_month": {"2026-12"},
		}, webtest.File{
			Field:   "file",
			Name:    "scan-tenant.txt",
			Content: []byte("TNT-OCR-9,PT Scan OCR,100,aktif"),
		}).
		AssertRedirectContains("/submissions/")
}

func TestFase5AdminDivisionUploadsAndRolesRBAC(t *testing.T) {
	client := tests.New(t)
	admin := client.Create(factories.User.State(factories.AsAdmin))
	picDivisi := client.Create(factories.User)

	client.ActingAs(&picDivisi).Get("/division-uploads").AssertForbidden()
	client.ActingAs(&picDivisi).Get("/roles").AssertForbidden()

	client.ActingAs(&admin).Get("/division-uploads").AssertOK().AssertInertia("Admin/DivisionUploads")
	client.ActingAs(&admin).Get("/roles").AssertOK().AssertInertia("Admin/Roles")
}

func TestFase5ParseXLSXSkipsBannerRows(t *testing.T) {
	f := excelize.NewFile()
	defer f.Close()

	sheet := f.GetSheetName(0)
	_ = f.SetCellValue(sheet, "A1", "LAPORAN DATA TENANT SIER")
	_ = f.SetCellValue(sheet, "A2", "Periode: Desember 2026")
	_ = f.SetCellValue(sheet, "A3", "kode_tenant")
	_ = f.SetCellValue(sheet, "B3", "nama_tenant")
	_ = f.SetCellValue(sheet, "C3", "luas_m2")
	_ = f.SetCellValue(sheet, "A4", "TNT-BNR-1")
	_ = f.SetCellValue(sheet, "B4", "PT Banner Skip")
	_ = f.SetCellValue(sheet, "C4", "500")

	buf, err := f.WriteToBuffer()
	if err != nil {
		t.Fatalf("write xlsx buffer: %v", err)
	}

	headers, rows, err := actions.ParseXLSX(bytes.NewReader(buf.Bytes()))
	if err != nil {
		t.Fatalf("ParseXLSX: %v", err)
	}
	if len(headers) != 3 || headers[0] != "kode_tenant" || headers[1] != "nama_tenant" || headers[2] != "luas_m2" {
		t.Fatalf("expected 3 headers starting at row 3, got %v", headers)
	}
	if len(rows) != 1 || rows[0]["kode_tenant"] != "TNT-BNR-1" {
		t.Fatalf("expected 1 parsed data row, got %v", rows)
	}
}
