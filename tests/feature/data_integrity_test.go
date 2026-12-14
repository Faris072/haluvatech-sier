package feature_test

import (
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/actions"
	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestDivisiDeletionArchiveReactivationAndCascadeProtection(t *testing.T) {
	client := tests.New(t)
	instansi := models.Instansi{Code: "SIER", Name: "PT SIER", Category: "kawasan", IsActive: true}
	if err := model.Create(client.Context(), &instansi); err != nil {
		t.Fatalf("create SIER instansi: %v", err)
	}
	admin := client.Create(factories.User.State(factories.AsAdmin))

	// 1. Delete unused divisi (requires confirm_code when X-Inertia header is sent).
	unused := models.Divisi{
		InstansiID: instansi.ID,
		Code:       "UNUSED-DIV",
		Name:       "Divisi Tanpa Relasi",
		IsActive:   true,
	}
	if err := model.Create(client.Context(), &unused); err != nil {
		t.Fatalf("create unused divisi: %v", err)
	}

	client.ActingAs(&admin).
		WithHeader("X-Inertia", "true").
		From("/divisis").
		Delete(fmt.Sprintf("/divisis/%d?confirm_code=SALAH", unused.ID)).
		AssertInvalid("confirm_code")

	client.ActingAs(&admin).
		WithHeader("X-Inertia", "true").
		From("/divisis").
		Delete(fmt.Sprintf("/divisis/%d?confirm_code=UNUSED-DIV", unused.ID)).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseMissing("divisis", db.Values{"id": unused.ID})
	client.AssertDatabaseHas("audit_logs", db.Values{
		"action":      "divisi.deleted",
		"target_type": "divisi",
		"target_id":   unused.ID,
	})

	// 2. Divisi with submission history & master record cannot be deleted (backend + DB RESTRICT).
	usedDivisi := models.Divisi{
		InstansiID: instansi.ID,
		Code:       "KEU-HIST",
		Name:       "Divisi Keuangan Historis",
		IsActive:   true,
	}
	if err := model.Create(client.Context(), &usedDivisi); err != nil {
		t.Fatalf("create used divisi: %v", err)
	}
	pic := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &usedDivisi.ID
		u.Role = models.RolePicDivisi
		u.IsActive = true
	})
	tpl := models.DataDictionaryTemplate{
		InstansiID: &instansi.ID,
		EntityType: "tenant",
		Version:    1,
		Name:       "Template Historis",
		IsActive:   true,
	}
	if err := model.Create(client.Context(), &tpl); err != nil {
		t.Fatalf("create template: %v", err)
	}
	batch := models.ImportBatch{
		InstansiID:  instansi.ID,
		DivisiID:    usedDivisi.ID,
		UploadedBy:  pic.ID,
		EntityType:  "tenant",
		TemplateID:  tpl.ID,
		PeriodMonth: "2026-12",
		SourceType:  "csv",
		Status:      models.BatchPublished,
		TotalRows:   1,
		ValidRows:   1,
	}
	if err := model.Create(client.Context(), &batch); err != nil {
		t.Fatalf("create batch: %v", err)
	}
	master := models.MasterRecord{
		InstansiID:    instansi.ID,
		EntityType:    "tenant",
		TemplateID:    &tpl.ID,
		MasterCode:    "M-HIST-001",
		Name:          "PT Historis",
		OwnerDivisiID: &usedDivisi.ID,
		Status:        "active",
		Attributes:    db.NewJSON(map[string]any{"nama": "PT Historis"}),
	}
	if err := model.Create(client.Context(), &master); err != nil {
		t.Fatalf("create master record: %v", err)
	}

	// Backend blocks permanent delete even with exact confirm_code.
	client.ActingAs(&admin).
		WithHeader("X-Inertia", "true").
		From("/divisis").
		Delete(fmt.Sprintf("/divisis/%d?confirm_code=KEU-HIST", usedDivisi.ID)).
		AssertInvalid("delete")

	// Database ON DELETE RESTRICT blocks direct delete.
	if err := model.Delete(client.Context(), &usedDivisi); err == nil {
		t.Fatalf("expected PostgreSQL ON DELETE RESTRICT error when deleting divisi with relations")
	}

	// 3. Archive requires confirm_understood when linked data exists.
	client.ActingAs(&admin).
		From("/divisis").
		Post(fmt.Sprintf("/divisis/%d/archive", usedDivisi.ID), url.Values{}).
		AssertInvalid("confirm_understood")

	client.ActingAs(&admin).
		From("/divisis").
		Post(fmt.Sprintf("/divisis/%d/archive", usedDivisi.ID), url.Values{
			"confirm_understood": {"true"},
		}).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("divisis", db.Values{
		"id":        usedDivisi.ID,
		"is_active": false,
	})
	// Historical batch and master_record remain intact with source traceability.
	client.AssertDatabaseHas("import_batches", db.Values{
		"id":        batch.ID,
		"divisi_id": usedDivisi.ID,
	})
	client.AssertDatabaseHas("master_records", db.Values{
		"id":              master.ID,
		"owner_divisi_id": usedDivisi.ID,
	})
	client.AssertDatabaseHas("audit_logs", db.Values{
		"action":      "divisi.archived",
		"target_type": "divisi",
		"target_id":   usedDivisi.ID,
	})

	// Archived divisi cannot be assigned to new users.
	client.ActingAs(&admin).
		From("/users").
		Post("/users", url.Values{
			"name":        {"User Baru"},
			"email":       {"user.baru.archived@sier.id"},
			"password":    {"password123"},
			"role":        {string(models.RolePicDivisi)},
			"instansi_id": {strconv.FormatInt(instansi.ID, 10)},
			"divisi_id":   {strconv.FormatInt(usedDivisi.ID, 10)},
			"is_active":   {"true"},
		}).
		AssertInvalid("divisi_id")

	// Archived divisi is excluded from /lookups/divisis.
	lookupBody := client.ActingAs(&admin).
		Get("/lookups/divisis?q=KEU-HIST").
		AssertOK().
		Body
	if strings.Contains(lookupBody, "KEU-HIST") {
		t.Fatalf("expected archived divisi to be excluded from /lookups/divisis, got %s", lookupBody)
	}

	// 4. Reactivate divisi and verify it reappears in lookups.
	client.ActingAs(&admin).
		From("/divisis").
		Post(fmt.Sprintf("/divisis/%d/activate", usedDivisi.ID), url.Values{}).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("divisis", db.Values{
		"id":        usedDivisi.ID,
		"is_active": true,
	})
	client.AssertDatabaseHas("audit_logs", db.Values{
		"action":      "divisi.activated",
		"target_type": "divisi",
		"target_id":   usedDivisi.ID,
	})

	lookupAfter := client.ActingAs(&admin).
		Get("/lookups/divisis?q=KEU-HIST").
		AssertOK().
		Body
	if !strings.Contains(lookupAfter, "KEU-HIST") {
		t.Fatalf("expected reactivated divisi in /lookups/divisis, got %s", lookupAfter)
	}
}

func TestTenantKavlingProtectionDuplicateCodesAndMasterRecordFKLinking(t *testing.T) {
	client := tests.New(t)
	instansi := models.Instansi{Code: "SIER", Name: "PT SIER", Category: "kawasan", IsActive: true}
	if err := model.Create(client.Context(), &instansi); err != nil {
		t.Fatalf("create SIER instansi: %v", err)
	}
	admin := client.Create(factories.User.State(factories.AsAdmin))
	divisi := models.Divisi{
		InstansiID: instansi.ID,
		Code:       "OPS-1",
		Name:       "Operasional",
		IsActive:   true,
	}
	if err := model.Create(client.Context(), &divisi); err != nil {
		t.Fatalf("create divisi: %v", err)
	}
	picMaster := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
	})

	// Create Tenant & Kavling
	tCode := "TEN-001"
	tenant := models.Tenant{Code: &tCode, Name: "PT Karya Industri", IsActive: true}
	if err := model.Create(client.Context(), &tenant); err != nil {
		t.Fatalf("create tenant: %v", err)
	}
	kName := "Kavling K-01"
	kavling := models.Kavling{Code: "K-01", Name: &kName, IsActive: true}
	if err := model.Create(client.Context(), &kavling); err != nil {
		t.Fatalf("create kavling: %v", err)
	}

	// Duplicate codes differing only by casing / spaces must be rejected.
	client.ActingAs(&admin).
		From("/tenants").
		Post("/tenants", url.Values{
			"code":      {"  ten-001  "},
			"name":      {"PT Duplikat"},
			"is_active": {"true"},
		}).
		AssertInvalid("code")

	client.ActingAs(&admin).
		From("/kavlings").
		Post("/kavlings", url.Values{
			"code":      {" k-01 "},
			"name":      {"Kavling Duplikat"},
			"is_active": {"true"},
		}).
		AssertInvalid("code")

	// Setup template + batch + row and publish via reconciliation to verify FK linking.
	tpl := models.DataDictionaryTemplate{
		InstansiID: &instansi.ID,
		EntityType: "tenant",
		Version:    1,
		Name:       "Template FK Test",
		IsActive:   true,
	}
	if err := model.Create(client.Context(), &tpl); err != nil {
		t.Fatalf("create template: %v", err)
	}
	for idx, c := range []struct {
		key       string
		label     string
		unique    bool
		relTarget *string
	}{
		{key: "kode_tenant", label: "Kode Tenant", unique: true, relTarget: ptrStr("tenant")},
		{key: "kavling", label: "Kavling", unique: false, relTarget: ptrStr("kavling")},
	} {
		col := models.DataDictionaryColumn{
			TemplateID:     tpl.ID,
			ColumnKey:      c.key,
			DisplayLabel:   c.label,
			DataType:       models.ColumnTypeString,
			IsUniqueKey:    c.unique,
			RelationTarget: c.relTarget,
			SortOrder:      idx + 1,
		}
		if err := model.Create(client.Context(), &col); err != nil {
			t.Fatalf("create template column %s: %v", c.key, err)
		}
	}

	batch := models.ImportBatch{
		InstansiID:  instansi.ID,
		DivisiID:    divisi.ID,
		UploadedBy:  picMaster.ID,
		EntityType:  "tenant",
		TemplateID:  tpl.ID,
		PeriodMonth: "2026-12",
		SourceType:  "csv",
		Status:      models.BatchSubmitted,
		TotalRows:   1,
		ValidRows:   1,
	}
	if err := model.Create(client.Context(), &batch); err != nil {
		t.Fatalf("create batch: %v", err)
	}
	norm1 := db.NewJSON(map[string]any{
		"kode_tenant": "TEN-001",
		"kavling":     "K-01",
	})
	row := models.SubmissionRow{
		BatchID:   batch.ID,
		RowNumber: 1,
		RawData: db.NewJSON(map[string]any{
			"kode_tenant": "TEN-001",
			"kavling":     "K-01",
		}),
		NormalizedData:       &norm1,
		OperationType:        "new",
		ValidationStatus:     models.RowValid,
		ReconciliationStatus: models.ReconcileClean,
		TenantID:             &tenant.ID,
		KavlingID:            &kavling.ID,
	}
	if err := model.Create(client.Context(), &row); err != nil {
		t.Fatalf("create submission row: %v", err)
	}

	client.ActingAs(&picMaster).
		From("/reconciliation").
		Post(fmt.Sprintf("/reconciliation/rows/%d/publish", row.ID), url.Values{}).
		AssertRedirectBackWithoutErrors()

	// Verify master_records has tenant_id, kavling_id, and template_id populated!
	client.AssertDatabaseHas("master_records", db.Values{
		"instansi_id": instansi.ID,
		"tenant_id":   tenant.ID,
		"kavling_id":  kavling.ID,
		"template_id": tpl.ID,
	})

	// Tenant & Kavling linked to master_records cannot be deleted, only archived with confirm_understood.
	client.ActingAs(&admin).
		WithHeader("X-Inertia", "true").
		From("/tenants").
		Delete(fmt.Sprintf("/tenants/%d?confirm_code=TEN-001", tenant.ID)).
		AssertInvalid("delete")

	client.ActingAs(&admin).
		From("/tenants").
		Post(fmt.Sprintf("/tenants/%d/archive", tenant.ID), url.Values{}).
		AssertInvalid("confirm_understood")

	client.ActingAs(&admin).
		From("/tenants").
		Post(fmt.Sprintf("/tenants/%d/archive", tenant.ID), url.Values{"confirm_understood": {"true"}}).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("tenants", db.Values{"id": tenant.ID, "is_active": false})

	// Creating duplicate code against archived tenant returns hint to reactivate.
	client.ActingAs(&admin).
		From("/tenants").
		Post("/tenants", url.Values{
			"code":      {"TEN-001"},
			"name":      {"PT Baru"},
			"is_active": {"true"},
		}).
		AssertInvalid("code")

	// Reactivate Tenant
	client.ActingAs(&admin).
		From("/tenants").
		Post(fmt.Sprintf("/tenants/%d/activate", tenant.ID), url.Values{}).
		AssertRedirectBackWithoutErrors()
	client.AssertDatabaseHas("tenants", db.Values{"id": tenant.ID, "is_active": true})

	// Archive Kavling
	client.ActingAs(&admin).
		WithHeader("X-Inertia", "true").
		From("/kavlings").
		Delete(fmt.Sprintf("/kavlings/%d?confirm_code=K-01", kavling.ID)).
		AssertInvalid("delete")

	client.ActingAs(&admin).
		From("/kavlings").
		Post(fmt.Sprintf("/kavlings/%d/archive", kavling.ID), url.Values{"confirm_understood": {"true"}}).
		AssertRedirectBackWithoutErrors()
	client.AssertDatabaseHas("kavlings", db.Values{"id": kavling.ID, "is_active": false})

	// Ambiguous reference candidate (>1 active kavling with same code) must NOT link arbitrarily.
	dupKavling := models.Kavling{Code: "K-AMB", Name: ptrStr("Kavling A"), IsActive: true}
	dupKavling2 := models.Kavling{Code: "k-amb", Name: ptrStr("Kavling B"), IsActive: true}
	_ = model.Create(client.Context(), &dupKavling)
	_ = model.Create(client.Context(), &dupKavling2)

	normAmb := db.NewJSON(map[string]any{
		"kode_tenant": "TEN-001",
		"kavling":     "K-AMB",
	})
	ambRow := models.SubmissionRow{
		BatchID:              batch.ID,
		RowNumber:            2,
		NormalizedData:       &normAmb,
		OperationType:        "new",
		ValidationStatus:     models.RowValid,
		ReconciliationStatus: models.ReconcilePending,
	}
	if err := model.Create(client.Context(), &ambRow); err != nil {
		t.Fatalf("create amb row: %v", err)
	}
	if err := actions.ReconcileBatch(client.Context(), &batch); err != nil {
		t.Fatalf("reconcile batch: %v", err)
	}
	refreshedAmb, err := model.Query[models.SubmissionRow]().WhereEq("id", ambRow.ID).First(client.Context())
	if err != nil {
		t.Fatalf("reload amb row: %v", err)
	}
	if refreshedAmb.ReconciliationStatus != models.ReconcileConflict || refreshedAmb.KavlingID != nil {
		t.Fatalf("expected ambiguous row to be flagged conflict without arbitrary kavling_id, got status=%s kavling_id=%v", refreshedAmb.ReconciliationStatus, refreshedAmb.KavlingID)
	}
}

func TestTemplateLockingViabilityVersioningAndDirectRequestProtection(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	admin := client.Create(factories.User.State(factories.AsAdmin))
	divisi := models.Divisi{
		InstansiID: instansi.ID,
		Code:       "FIN",
		Name:       "Finance",
		IsActive:   true,
	}
	if err := model.Create(client.Context(), &divisi); err != nil {
		t.Fatalf("create divisi: %v", err)
	}
	pic := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
		u.Role = models.RolePicDivisi
		u.IsActive = true
	})

	// 1. Empty template cannot be activated.
	emptyTpl := models.DataDictionaryTemplate{
		InstansiID: &instansi.ID,
		EntityType: "aset",
		Version:    1,
		Name:       "Empty Template",
		IsActive:   false,
	}
	if err := model.Create(client.Context(), &emptyTpl); err != nil {
		t.Fatalf("create empty template: %v", err)
	}
	client.ActingAs(&admin).
		From("/templates").
		Post(fmt.Sprintf("/templates/%d/activate", emptyTpl.ID), url.Values{}).
		AssertInvalid("template")

	// 2. Create new template via handler (gets 3 system-default columns) and add a unique column.
	client.ActingAs(&admin).
		From("/templates").
		Post("/templates", url.Values{
			"entity_type": {"tenant"},
			"name":        {"Templat Standar SIER"},
			"instansi_id": {strconv.FormatInt(instansi.ID, 10)},
		}).
		AssertRedirectBackWithoutErrors()

	tplV1, err := model.Query[models.DataDictionaryTemplate]().
		WhereEq("name", "Templat Standar SIER").
		First(client.Context())
	if err != nil {
		t.Fatalf("find created template: %v", err)
	}

	// Add unique custom column.
	client.ActingAs(&admin).
		From(fmt.Sprintf("/templates/%d", tplV1.ID)).
		Post(fmt.Sprintf("/templates/%d/columns", tplV1.ID), url.Values{
			"column_key":    {"kode_aset"},
			"display_label": {"Kode Aset"},
			"data_type":     {models.ColumnTypeString},
			"is_required":   {"true"},
			"is_unique_key": {"true"},
			"sort_order":    {"4"},
		}).
		AssertRedirectBackWithoutErrors()

	// Duplicate column_key must be rejected.
	client.ActingAs(&admin).
		From(fmt.Sprintf("/templates/%d", tplV1.ID)).
		Post(fmt.Sprintf("/templates/%d/columns", tplV1.ID), url.Values{
			"column_key":    {"kode_aset"},
			"display_label": {"Kode Aset Lagi"},
			"data_type":     {models.ColumnTypeString},
			"sort_order":    {"5"},
		}).
		AssertInvalid("column_key")

	// Activate v1.
	client.ActingAs(&admin).
		From("/templates").
		Post(fmt.Sprintf("/templates/%d/activate", tplV1.ID), url.Values{}).
		AssertRedirectBackWithoutErrors()

	// System-default columns cannot be deleted even before locking!
	sysCol, err := model.Query[models.DataDictionaryColumn]().
		WhereEq("template_id", tplV1.ID).
		WhereEq("is_system_default", true).
		First(client.Context())
	if err != nil {
		t.Fatalf("find system default column: %v", err)
	}
	client.ActingAs(&admin).
		From(fmt.Sprintf("/templates/%d", tplV1.ID)).
		Delete(fmt.Sprintf("/templates/columns/%d", sysCol.ID)).
		AssertInvalid("column")

	// Last unique key column on active template cannot be deleted!
	uniqueCol, err := model.Query[models.DataDictionaryColumn]().
		WhereEq("template_id", tplV1.ID).
		WhereEq("column_key", "kode_aset").
		First(client.Context())
	if err != nil {
		t.Fatalf("find unique column: %v", err)
	}
	client.ActingAs(&admin).
		From(fmt.Sprintf("/templates/%d", tplV1.ID)).
		Delete(fmt.Sprintf("/templates/columns/%d", uniqueCol.ID)).
		AssertInvalid("column")

	// 3. Create an import batch on tplV1 -> tplV1 becomes LOCKED (even if cancelled).
	batch := models.ImportBatch{
		InstansiID:  instansi.ID,
		DivisiID:    divisi.ID,
		UploadedBy:  pic.ID,
		EntityType:  "tenant",
		TemplateID:  tplV1.ID,
		PeriodMonth: "2026-12",
		SourceType:  "csv",
		Status:      models.BatchDraft,
		TotalRows:   1,
		ValidRows:   1,
	}
	if err := model.Create(client.Context(), &batch); err != nil {
		t.Fatalf("create batch: %v", err)
	}
	_ = model.Create(client.Context(), &models.SubmissionRow{
		BatchID:              batch.ID,
		RowNumber:            1,
		RawData:              db.NewJSON(map[string]any{"kode_aset": "A-01"}),
		OperationType:        "new",
		ValidationStatus:     models.RowValid,
		ReconciliationStatus: models.ReconcilePending,
	})

	// Empty mapping (all __ignore__) must be rejected on UpdateMapping!
	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Put(fmt.Sprintf("/submissions/%d/mapping", batch.ID), url.Values{
			"column_mapping[kode_aset]": {"__ignore__"},
		}).
		AssertInvalid("column_mapping")

	// Direct Submit without mapped columns must be rejected!
	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Post(fmt.Sprintf("/submissions/%d/submit", batch.ID), url.Values{}).
		AssertInvalid("status")

	// Locked template cannot be edited, nor can columns be added/edited/deleted.
	client.ActingAs(&admin).
		From(fmt.Sprintf("/templates/%d", tplV1.ID)).
		Put(fmt.Sprintf("/templates/%d", tplV1.ID), url.Values{
			"entity_type": {"tenant"},
			"name":        {"Diubah Paksa"},
		}).
		AssertInvalid("template")

	client.ActingAs(&admin).
		From(fmt.Sprintf("/templates/%d", tplV1.ID)).
		Post(fmt.Sprintf("/templates/%d/columns", tplV1.ID), url.Values{
			"column_key":    {"kolom_baru"},
			"display_label": {"Kolom Baru"},
			"data_type":     {models.ColumnTypeString},
		}).
		AssertInvalid("template")

	client.ActingAs(&admin).
		From(fmt.Sprintf("/templates/%d", tplV1.ID)).
		Put(fmt.Sprintf("/templates/columns/%d", uniqueCol.ID), url.Values{
			"column_key":    {"kode_aset"},
			"display_label": {"Kode Aset Diubah"},
			"data_type":     {models.ColumnTypeString},
		}).
		AssertInvalid("template")

	client.ActingAs(&admin).
		From(fmt.Sprintf("/templates/%d", tplV1.ID)).
		Delete(fmt.Sprintf("/templates/columns/%d", uniqueCol.ID)).
		AssertInvalid("template")

	// 4. Create new version copying all columns from locked tplV1.
	client.ActingAs(&admin).
		From("/templates").
		Post("/templates", url.Values{
			"entity_type":        {"tenant"},
			"name":               {"Templat Standar SIER v2"},
			"instansi_id":        {strconv.FormatInt(instansi.ID, 10)},
			"source_template_id": {strconv.FormatInt(tplV1.ID, 10)},
		}).
		AssertRedirectBackWithoutErrors()

	tplV2, err := model.Query[models.DataDictionaryTemplate]().
		WhereEq("name", "Templat Standar SIER v2").
		First(client.Context())
	if err != nil {
		t.Fatalf("find v2 template: %v", err)
	}

	v2Cols, err := model.Query[models.DataDictionaryColumn]().WhereEq("template_id", tplV2.ID).Get(client.Context())
	if err != nil {
		t.Fatalf("load v2 columns: %v", err)
	}
	if len(v2Cols) != 4 {
		t.Fatalf("expected 4 copied columns in v2, got %d", len(v2Cols))
	}

	// Activate v2 and verify master record from v1 remains accessible in /master-data!
	masterV1 := models.MasterRecord{
		InstansiID:    instansi.ID,
		EntityType:    "tenant",
		TemplateID:    &tplV1.ID,
		MasterCode:    "M-V1-001",
		Name:          "Data Terbit V1",
		OwnerDivisiID: &divisi.ID,
		Status:        "active",
		Attributes:    db.NewJSON(map[string]any{"kode_aset": "A-01"}),
	}
	if err := model.Create(client.Context(), &masterV1); err != nil {
		t.Fatalf("create v1 master record: %v", err)
	}

	client.ActingAs(&admin).
		From("/templates").
		Post(fmt.Sprintf("/templates/%d/activate", tplV2.ID), url.Values{}).
		AssertRedirectBackWithoutErrors()

	masterPage := client.ActingAs(&admin).
		Get(fmt.Sprintf("/master-data?template_id=%d", tplV1.ID)).
		AssertOK().
		Body
	if !strings.Contains(masterPage, "Data Terbit V1") {
		t.Fatalf("expected historical published record from v1 template to remain accessible")
	}
}

func ptrStr(s string) *string {
	return &s
}
