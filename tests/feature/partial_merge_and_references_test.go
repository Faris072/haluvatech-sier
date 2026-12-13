package feature_test

import (
	"context"
	"fmt"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/actions"
	"app/database/factories"
	"app/models"
	"app/tests"
)

func strPtr(s string) *string { return &s }

func seedCrossDivisionTemplate(t *testing.T, ctx context.Context) models.DataDictionaryTemplate {
	t.Helper()
	tpl := models.DataDictionaryTemplate{
		EntityType: "master",
		Version:    1,
		Name:       "Templat Standar SIER",
		IsActive:   true,
	}
	if err := model.Create(ctx, &tpl); err != nil {
		t.Fatalf("create template: %v", err)
	}
	cols := []models.DataDictionaryColumn{
		{TemplateID: tpl.ID, ColumnKey: "kode_tenant", DisplayLabel: "Kode Tenant", DataType: "string", IsUniqueKey: true, RelationTarget: strPtr("tenant"), SortOrder: 1},
		{TemplateID: tpl.ID, ColumnKey: "kode_kavling", DisplayLabel: "Kode Kavling", DataType: "string", IsUniqueKey: true, RelationTarget: strPtr("kavling"), SortOrder: 2},
		{TemplateID: tpl.ID, ColumnKey: "nama_tenant", DisplayLabel: "Nama Tenant", DataType: "string", SortOrder: 3},
		{TemplateID: tpl.ID, ColumnKey: "luas_kavling", DisplayLabel: "Luas Kavling", DataType: "float", SortOrder: 4},
		{TemplateID: tpl.ID, ColumnKey: "nilai_kontrak", DisplayLabel: "Nilai Kontrak", DataType: "float", IsSensitive: true, SortOrder: 5},
		{TemplateID: tpl.ID, ColumnKey: "daya_listrik", DisplayLabel: "Daya Listrik", DataType: "integer", SortOrder: 6},
		{TemplateID: tpl.ID, ColumnKey: "aktif_sewa", DisplayLabel: "Aktif Sewa", DataType: "boolean", SortOrder: 7},
	}
	for i := range cols {
		if err := model.Create(ctx, &cols[i]); err != nil {
			t.Fatalf("create col %s: %v", cols[i].ColumnKey, err)
		}
	}
	return tpl
}

func TestScenarioA_B_D_DataReferensiAndReverifyWithoutReupload(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi, func(d *models.Divisi) { d.InstansiID = instansi.ID })
	picDiv := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RolePicDivisi
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})
	picMaster := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
	})

	tpl := seedCrossDivisionTemplate(t, client.Context())

	// Admin registers official Data Referensi: T001, T002, K001 (NO parent MasterRecord created!)
	t1Code := "T001"
	t2Code := "T002"
	tenant1 := models.Tenant{InstansiID: &instansi.ID, Code: &t1Code, Name: "PT Maju Jaya", IsActive: true}
	tenant2 := models.Tenant{InstansiID: &instansi.ID, Code: &t2Code, Name: "PT Abadi Sejahtera", IsActive: true}
	kav1 := models.Kavling{InstansiID: &instansi.ID, Code: "K001", Name: strPtr("Kavling 1"), IsActive: true}
	if err := model.Create(client.Context(), &tenant1); err != nil {
		t.Fatalf("create tenant1: %v", err)
	}
	if err := model.Create(client.Context(), &tenant2); err != nil {
		t.Fatalf("create tenant2: %v", err)
	}
	if err := model.Create(client.Context(), &kav1); err != nil {
		t.Fatalf("create kav1: %v", err)
	}

	batch := models.ImportBatch{
		InstansiID:  instansi.ID,
		DivisiID:    divisi.ID,
		UploadedBy:  picDiv.ID,
		EntityType:  "master",
		TemplateID:  tpl.ID,
		PeriodMonth: "2026-12",
		SourceType:  "csv",
		Status:      models.BatchSubmitted,
		TotalRows:   3,
		ValidRows:   3,
	}
	if err := model.Create(client.Context(), &batch); err != nil {
		t.Fatalf("create batch: %v", err)
	}

	// Row 1 (Scenario A): T001 — PT Maju Jaya (Valid!)
	n1 := db.NewJSON(map[string]any{"kode_tenant": "T001", "kode_kavling": "K001", "nama_tenant": "PT Maju Jaya"})
	row1 := models.SubmissionRow{BatchID: batch.ID, RowNumber: 1, RawData: n1, NormalizedData: &n1, ValidationStatus: models.RowValid}
	// Row 2 (Scenario D): T002 — PT Abadi Sentosa (Name mismatch vs PT Abadi Sejahtera!)
	n2 := db.NewJSON(map[string]any{"kode_tenant": "T002", "kode_kavling": "K001", "nama_tenant": "PT Abadi Sentosa"})
	row2 := models.SubmissionRow{BatchID: batch.ID, RowNumber: 2, RawData: n2, NormalizedData: &n2, ValidationStatus: models.RowValid}
	// Row 3 (Scenario B): T003 — PT Sumber Makmur (Unregistered!)
	n3 := db.NewJSON(map[string]any{"kode_tenant": "T003", "kode_kavling": "K001", "nama_tenant": "PT Sumber Makmur"})
	row3 := models.SubmissionRow{BatchID: batch.ID, RowNumber: 3, RawData: n3, NormalizedData: &n3, ValidationStatus: models.RowValid}

	for _, r := range []*models.SubmissionRow{&row1, &row2, &row3} {
		if err := model.Create(client.Context(), r); err != nil {
			t.Fatalf("create row %d: %v", r.RowNumber, err)
		}
	}

	if err := actions.ReconcileBatch(client.Context(), &batch); err != nil {
		t.Fatalf("reconcile: %v", err)
	}

	r1, _ := model.Find[models.SubmissionRow](client.Context(), row1.ID)
	r2, _ := model.Find[models.SubmissionRow](client.Context(), row2.ID)
	r3, _ := model.Find[models.SubmissionRow](client.Context(), row3.ID)

	if r1.ReconciliationStatus != models.ReconcileClean {
		t.Fatalf("Scenario A: expected row1 clean, got %s (anomaly=%v, note=%v)", r1.ReconciliationStatus, r1.AnomalyType, r1.ReviewerNote)
	}
	if r2.ReconciliationStatus != models.ReconcileConflict || r2.AnomalyType == nil || *r2.AnomalyType != models.AnomalyUnregisteredRef {
		t.Fatalf("Scenario D: expected row2 conflict/unregistered_ref for name mismatch, got %s/%v", r2.ReconciliationStatus, r2.AnomalyType)
	}
	if r2.DiffSummary == nil || len(r2.DiffSummary.V) == 0 {
		t.Fatalf("Scenario D: expected side-by-side diff_summary for tenant name mismatch")
	}
	if r3.ReconciliationStatus != models.ReconcileConflict || r3.AnomalyType == nil || *r3.AnomalyType != models.AnomalyUnregisteredRef {
		t.Fatalf("Scenario B: expected row3 conflict/unregistered_ref for unregistered T003, got %s/%v", r3.ReconciliationStatus, r3.AnomalyType)
	}

	// PublishCleanBatch publishes ONLY row1 (Scenario A) directly using Data Referensi without needing a MasterRecord parent!
	published, _, err := actions.PublishCleanBatchRows(client.Context(), &picMaster, batch.ID)
	if err != nil {
		t.Fatalf("publish clean: %v", err)
	}
	if published != 1 {
		t.Fatalf("expected 1 row published (T001), got %d", published)
	}

	// Scenario B: Admin adds T003 -> PIC Master clicks "Periksa Ulang Referensi" -> row3 becomes clean & publishes without re-upload!
	t3Code := "T003"
	tenant3 := models.Tenant{InstansiID: &instansi.ID, Code: &t3Code, Name: "PT Sumber Makmur", IsActive: true}
	if err := model.Create(client.Context(), &tenant3); err != nil {
		t.Fatalf("create tenant3: %v", err)
	}
	client.ActingAs(&picMaster).
		From("/reconciliation").
		Post(fmt.Sprintf("/reconciliation/rows/%d/reverify-references", row3.ID), nil).
		AssertRedirectBackWithoutErrors()

	r3After, _ := model.Find[models.SubmissionRow](client.Context(), row3.ID)
	if r3After.ReconciliationStatus != models.ReconcileClean || r3After.AnomalyType != nil {
		t.Fatalf("Scenario B: expected row3 clean after reverify, got %s/%v", r3After.ReconciliationStatus, r3After.AnomalyType)
	}
	if err := actions.PublishSubmissionRow(client.Context(), &picMaster, row3.ID); err != nil {
		t.Fatalf("Scenario B: expected row3 publish to succeed after reverify, got %v", err)
	}

	// Scenario D: Admin updates T002 official name to "PT Abadi Sentosa" -> Reverify -> clean & publish!
	if err := model.Update(client.Context(), &tenant2, db.Values{"name": "PT Abadi Sentosa"}); err != nil {
		t.Fatalf("update tenant2: %v", err)
	}
	client.ActingAs(&picMaster).
		From("/reconciliation").
		Post(fmt.Sprintf("/reconciliation/rows/%d/reverify-references", row2.ID), nil).
		AssertRedirectBackWithoutErrors()

	r2After, _ := model.Find[models.SubmissionRow](client.Context(), row2.ID)
	if r2After.ReconciliationStatus != models.ReconcileClean {
		t.Fatalf("Scenario D: expected row2 clean after Admin updated name & reverify, got %s", r2After.ReconciliationStatus)
	}
	if err := actions.PublishSubmissionRow(client.Context(), &picMaster, row2.ID); err != nil {
		t.Fatalf("Scenario D: expected row2 publish to succeed, got %v", err)
	}
}

func TestScenarioE_F_G_CrossDivisionPartialMergeAndConflict(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divPemasaran := client.Create(factories.Divisi, func(d *models.Divisi) { d.InstansiID = instansi.ID; d.Code = "PMR"; d.Name = "Pemasaran" })
	divKeuangan := client.Create(factories.Divisi, func(d *models.Divisi) { d.InstansiID = instansi.ID; d.Code = "KEU"; d.Name = "Keuangan" })
	divOperasional := client.Create(factories.Divisi, func(d *models.Divisi) { d.InstansiID = instansi.ID; d.Code = "OPR"; d.Name = "Operasional" })
	picMaster := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
	})
	picPmr := client.Create(factories.User, func(u *models.User) { u.InstansiID = &instansi.ID; u.DivisiID = &divPemasaran.ID })
	picKeu := client.Create(factories.User, func(u *models.User) { u.InstansiID = &instansi.ID; u.DivisiID = &divKeuangan.ID })
	picOpr := client.Create(factories.User, func(u *models.User) { u.InstansiID = &instansi.ID; u.DivisiID = &divOperasional.ID })

	tpl := seedCrossDivisionTemplate(t, client.Context())

	t1Code := "T001"
	_ = model.Create(client.Context(), &models.Tenant{InstansiID: &instansi.ID, Code: &t1Code, Name: "PT Maju Jaya", IsActive: true})
	_ = model.Create(client.Context(), &models.Kavling{InstansiID: &instansi.ID, Code: "K001", Name: strPtr("Kavling 1"), IsActive: true})

	// Helper to create a submitted 1-row batch
	makeBatch := func(divID, uploaderID int64, norm, sens map[string]any) (models.ImportBatch, models.SubmissionRow) {
		b := models.ImportBatch{
			InstansiID: instansi.ID, DivisiID: divID, UploadedBy: uploaderID,
			EntityType: "master", TemplateID: tpl.ID, PeriodMonth: "2026-12",
			SourceType: "csv", Status: models.BatchSubmitted, TotalRows: 1, ValidRows: 1,
		}
		if err := model.Create(client.Context(), &b); err != nil {
			t.Fatalf("create batch: %v", err)
		}
		nJSON := db.NewJSON(norm)
		var sJSON *db.JSON[map[string]any]
		if len(sens) > 0 {
			w := db.NewJSON(sens)
			sJSON = &w
		}
		r := models.SubmissionRow{BatchID: b.ID, RowNumber: 1, RawData: nJSON, NormalizedData: &nJSON, SensitiveData: sJSON, ValidationStatus: models.RowValid}
		if err := model.Create(client.Context(), &r); err != nil {
			t.Fatalf("create row: %v", err)
		}
		return b, r
	}

	// All 3 divisions submit partial data BEFORE any is published!
	bPmr, rPmr := makeBatch(divPemasaran.ID, picPmr.ID, map[string]any{
		"kode_tenant": "T001", "kode_kavling": "K001", "nama_tenant": "PT Maju Jaya", "luas_kavling": 2000, "aktif_sewa": false,
	}, nil)
	bKeu, rKeu := makeBatch(divKeuangan.ID, picKeu.ID, map[string]any{
		"kode_tenant": "T001", "kode_kavling": "K001", "nama_tenant": "   ", // whitespace must NOT overwrite PT Maju Jaya!
	}, map[string]any{
		"nilai_kontrak": 40000000,
	})
	bOpr, rOpr := makeBatch(divOperasional.ID, picOpr.ID, map[string]any{
		"kode_tenant": "T001", "kode_kavling": "K001", "daya_listrik": 33000,
	}, nil)

	for _, b := range []*models.ImportBatch{&bPmr, &bKeu, &bOpr} {
		if err := actions.ReconcileBatch(client.Context(), b); err != nil {
			t.Fatalf("reconcile batch %d: %v", b.ID, err)
		}
	}

	// None of the 3 complementary rows should have false conflicts
	for label, rowID := range map[string]int64{"Pemasaran": rPmr.ID, "Keuangan": rKeu.ID, "Operasional": rOpr.ID} {
		reloaded, _ := model.Find[models.SubmissionRow](client.Context(), rowID)
		if reloaded.ReconciliationStatus != models.ReconcileClean {
			t.Fatalf("Scenario E: expected %s row clean, got %s (diffs=%v)", label, reloaded.ReconciliationStatus, reloaded.DiffSummary)
		}
		if err := actions.PublishSubmissionRow(client.Context(), &picMaster, rowID); err != nil {
			t.Fatalf("Scenario E: publish %s failed: %v", label, err)
		}
	}

	// Verify ONLY ONE MasterRecord exists with ALL complementary fields + preserved name + boolean false!
	masters, err := model.Query[models.MasterRecord]().
		WhereEq("instansi_id", instansi.ID).
		WhereEq("master_code", "T001-K001").
		Get(client.Context())
	if err != nil || len(masters) != 1 {
		t.Fatalf("expected exactly 1 merged MasterRecord for T001-K001, got %d (err=%v)", len(masters), err)
	}
	m := masters[0]
	if m.Name != "PT Maju Jaya" {
		t.Fatalf("expected Name 'PT Maju Jaya' to be preserved, got %q", m.Name)
	}
	if fmt.Sprint(m.Attributes.V["luas_kavling"]) != "2000" {
		t.Fatalf("expected luas_kavling=2000 preserved, got %v", m.Attributes.V["luas_kavling"])
	}
	if fmt.Sprint(m.Attributes.V["daya_listrik"]) != "33000" {
		t.Fatalf("expected daya_listrik=33000 merged, got %v", m.Attributes.V["daya_listrik"])
	}
	if m.Attributes.V["aktif_sewa"] != false {
		t.Fatalf("Scenario G: expected boolean false preserved, got %v", m.Attributes.V["aktif_sewa"])
	}
	if m.SensitiveAttributes == nil || fmt.Sprintf("%.0f", m.SensitiveAttributes.V["nilai_kontrak"]) != "40000000" {
		t.Fatalf("expected sensitive nilai_kontrak=40000000 merged, got %v", m.SensitiveAttributes)
	}
	// Verify Scenario F conflict detection
	bConflict, rConflict := makeBatch(divKeuangan.ID, picKeu.ID, map[string]any{
		"kode_tenant": "T001", "kode_kavling": "K001",
	}, map[string]any{
		"nilai_kontrak": 4000000,
	})
	if err := actions.ReconcileBatch(client.Context(), &bConflict); err != nil {
		t.Fatalf("reconcile conflict batch: %v", err)
	}
	reloadedConflict, _ := model.Find[models.SubmissionRow](client.Context(), rConflict.ID)
	if reloadedConflict.ReconciliationStatus != models.ReconcileConflict {
		t.Fatalf("Scenario F: expected conflict for 4000000 vs 40000000, got %s", reloadedConflict.ReconciliationStatus)
	}
	if reloadedConflict.DiffSummary == nil || len(reloadedConflict.DiffSummary.V) != 1 || reloadedConflict.DiffSummary.V[0].ColumnKey != "nilai_kontrak" {
		t.Fatalf("Scenario F: expected 1 diff on nilai_kontrak, got %+v", reloadedConflict.DiffSummary)
	}
	// Old value must still be 40000000!
	mAfter, _ := model.Find[models.MasterRecord](client.Context(), m.ID)
	if fmt.Sprintf("%.0f", mAfter.SensitiveAttributes.V["nilai_kontrak"]) != "40000000" {
		t.Fatalf("Scenario F: old nilai_kontrak must not be overwritten automatically")
	}
}

func TestScenarioH_PartialPublishTenRows(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi, func(d *models.Divisi) { d.InstansiID = instansi.ID })
	picDiv := client.Create(factories.User, func(u *models.User) { u.InstansiID = &instansi.ID; u.DivisiID = &divisi.ID })
	picMaster := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) { u.InstansiID = &instansi.ID })

	tpl := seedCrossDivisionTemplate(t, client.Context())

	companyNames := []string{
		"PT Arunika Logistik",
		"PT Bening Pangan",
		"PT Cakra Kemasan",
		"PT Damar Elektronik",
		"PT Elang Tekstil",
		"PT Fajar Industri",
		"PT Griya Nusantara",
		"PT Harsa Pratama",
		"PT Intan Manufaktur",
		"PT Jaya Baru",
	}

	// Register K001 + T001..T009 in Data Referensi (T010 intentionally unregistered)
	_ = model.Create(client.Context(), &models.Kavling{InstansiID: &instansi.ID, Code: "K001", IsActive: true})
	for i := 1; i <= 9; i++ {
		code := fmt.Sprintf("T%03d", i)
		_ = model.Create(client.Context(), &models.Tenant{InstansiID: &instansi.ID, Code: &code, Name: companyNames[i-1], IsActive: true})
	}

	// Pre-publish T009-K001 with luas_kavling=1000 so row 9 triggers a value conflict (luas_kavling=9999)
	_ = model.Create(client.Context(), &models.MasterRecord{
		InstansiID: instansi.ID, EntityType: "master", MasterCode: "T009-K001", Name: companyNames[8],
		Attributes: db.NewJSON(map[string]any{"kode_tenant": "T009", "kode_kavling": "K001", "luas_kavling": 1000}),
		Status:     models.MasterPublished,
	})

	batch := models.ImportBatch{
		InstansiID: instansi.ID, DivisiID: divisi.ID, UploadedBy: picDiv.ID,
		EntityType: "master", TemplateID: tpl.ID, PeriodMonth: "2026-12",
		SourceType: "csv", Status: models.BatchSubmitted, TotalRows: 10, ValidRows: 10,
	}
	_ = model.Create(client.Context(), &batch)

	for i := 1; i <= 10; i++ {
		luas := 1000 + i
		if i == 9 {
			luas = 9999 // value conflict against existing 1000
		}
		n := db.NewJSON(map[string]any{
			"kode_tenant":  fmt.Sprintf("T%03d", i),
			"kode_kavling": "K001",
			"nama_tenant":  companyNames[i-1],
			"luas_kavling": luas,
		})
		_ = model.Create(client.Context(), &models.SubmissionRow{
			BatchID: batch.ID, RowNumber: i, RawData: n, NormalizedData: &n, ValidationStatus: models.RowValid,
		})
	}

	if err := actions.ReconcileBatch(client.Context(), &batch); err != nil {
		t.Fatalf("reconcile: %v", err)
	}

	published, _, err := actions.PublishCleanBatchRows(client.Context(), &picMaster, batch.ID)
	if err != nil {
		t.Fatalf("publish clean: %v", err)
	}
	if published != 8 {
		t.Fatalf("Scenario H: expected 8 valid rows published and 2 blocked, got %d published", published)
	}
	reloadedBatch, _ := model.Find[models.ImportBatch](client.Context(), batch.ID)
	if reloadedBatch.Status != models.BatchPartiallyPublished || reloadedBatch.PublishedRows != 8 {
		t.Fatalf("Scenario H: expected partially_published with 8 published_rows, got %s/%d", reloadedBatch.Status, reloadedBatch.PublishedRows)
	}
}
