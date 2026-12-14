package feature_test

import (
	"fmt"
	"net/url"
	"strconv"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/laraveltest"
	"go.laravel.com/model"
	"go.laravel.com/webtest"

	"app/database/factories"
	"app/models"
	"app/tests"
)

func seedTenantTemplate(t *testing.T, client *laraveltest.Client, instansiID *int64) models.DataDictionaryTemplate {
	t.Helper()

	tpl := models.DataDictionaryTemplate{
		EntityType: models.EntityTenant,
		Version:    1,
		Name:       "Template Tenant v1",
		InstansiID: instansiID,
		IsActive:   true,
	}
	if err := model.Create(client.Context(), &tpl); err != nil {
		t.Fatalf("create tenant template: %v", err)
	}

	enumRules := db.NewJSON(map[string]any{
		"enum_values": []string{"aktif", "nonaktif"},
	})
	cols := []models.DataDictionaryColumn{
		{
			TemplateID:   tpl.ID,
			ColumnKey:    "kode_tenant",
			DisplayLabel: "Kode Tenant",
			DataType:     models.ColumnTypeString,
			IsRequired:   true,
			IsUniqueKey:  true,
			SortOrder:    1,
		},
		{
			TemplateID:   tpl.ID,
			ColumnKey:    "nama_tenant",
			DisplayLabel: "Nama Tenant",
			DataType:     models.ColumnTypeString,
			IsRequired:   true,
			SortOrder:    2,
		},
		{
			TemplateID:   tpl.ID,
			ColumnKey:    "npwp",
			DisplayLabel: "NPWP",
			DataType:     models.ColumnTypeString,
			IsSensitive:  true,
			SortOrder:    3,
		},
		{
			TemplateID:   tpl.ID,
			ColumnKey:    "luas_m2",
			DisplayLabel: "Luas M2",
			DataType:     models.ColumnTypeNumber,
			IsRequired:   true,
			SortOrder:    4,
		},
		{
			TemplateID:      tpl.ID,
			ColumnKey:       "status_operasional",
			DisplayLabel:    "Status Operasional",
			DataType:        models.ColumnTypeEnum,
			IsRequired:      true,
			ValidationRules: &enumRules,
			SortOrder:       5,
		},
	}
	for i := range cols {
		if err := model.Create(client.Context(), &cols[i]); err != nil {
			t.Fatalf("create tenant column %s: %v", cols[i].ColumnKey, err)
		}
	}

	return tpl
}

func seedAsetTemplate(t *testing.T, client *laraveltest.Client, instansiID *int64) models.DataDictionaryTemplate {
	t.Helper()

	tpl := models.DataDictionaryTemplate{
		EntityType: models.EntityAset,
		Version:    1,
		Name:       "Template Aset v1",
		InstansiID: instansiID,
		IsActive:   true,
	}
	if err := model.Create(client.Context(), &tpl); err != nil {
		t.Fatalf("create aset template: %v", err)
	}

	relTenant := models.EntityTenant
	cols := []models.DataDictionaryColumn{
		{
			TemplateID:   tpl.ID,
			ColumnKey:    "kode_aset",
			DisplayLabel: "Kode Aset",
			DataType:     models.ColumnTypeString,
			IsRequired:   true,
			IsUniqueKey:  true,
			SortOrder:    1,
		},
		{
			TemplateID:   tpl.ID,
			ColumnKey:    "nama_aset",
			DisplayLabel: "Nama Aset",
			DataType:     models.ColumnTypeString,
			IsRequired:   true,
			SortOrder:    2,
		},
		{
			TemplateID:     tpl.ID,
			ColumnKey:      "kode_tenant",
			DisplayLabel:   "Kode Tenant",
			DataType:       models.ColumnTypeString,
			RelationTarget: &relTenant,
			SortOrder:      3,
		},
	}
	for i := range cols {
		if err := model.Create(client.Context(), &cols[i]); err != nil {
			t.Fatalf("create aset column %s: %v", cols[i].ColumnKey, err)
		}
	}

	return tpl
}

func TestDictionaryRBACAndTemplateSuggestionManagement(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))

	picDivisi := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})
	picMaster := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
	})
	admin := client.Create(factories.User.State(factories.AsAdmin))
	ti := client.Create(factories.User.State(factories.AsTI))

	for _, denied := range []models.User{picDivisi, picMaster} {
		client.ActingAs(&denied).Get("/dictionary").AssertForbidden()
		client.ActingAs(&denied).Post("/templates", url.Values{
			"entity_type": {models.EntityTenant},
			"name":        {"Ditolak"},
		}).AssertForbidden()
		client.ActingAs(&denied).Post("/dictionary/suggestions", url.Values{
			"entity_type":       {models.EntityTenant},
			"source_term":       {"kode_penyewa"},
			"target_column_key": {"kode_tenant"},
		}).AssertForbidden()
	}

	client.ActingAs(&admin).
		Get("/dictionary").
		AssertOK().
		AssertInertia("Dictionary/Index")

	client.ActingAs(&ti).
		From("/templates").
		Post("/templates", url.Values{
			"entity_type": {models.EntityTenant},
			"name":        {"Kamus Tenant Resmi"},
			"instansi_id": {strconv.FormatInt(instansi.ID, 10)},
		}).
		AssertRedirectBackWithoutErrors()

	tpl, err := model.Query[models.DataDictionaryTemplate]().
		WhereEq("name", "Kamus Tenant Resmi").
		First(client.Context())
	if err != nil {
		t.Fatalf("expected created template: %v", err)
	}

	client.ActingAs(&ti).
		From("/templates").
		Post(fmt.Sprintf("/templates/%d/activate", tpl.ID), nil).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("data_dictionary_templates", db.Values{
		"id":        tpl.ID,
		"is_active": true,
	})

	client.ActingAs(&admin).
		From("/templates").
		Post(fmt.Sprintf("/templates/%d/columns", tpl.ID), url.Values{
			"column_key":    {"kode_tenant"},
			"display_label": {"Kode Tenant"},
			"data_type":     {models.ColumnTypeString},
			"is_required":   {"true"},
			"is_unique_key": {"true"},
			"sort_order":    {"1"},
		}).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("data_dictionary_columns", db.Values{
		"template_id":   tpl.ID,
		"column_key":    "kode_tenant",
		"is_unique_key": true,
	})

	pending := models.SuggestionDictionary{
		EntityType:      models.EntityTenant,
		SourceTerm:      "id_penyewa",
		TargetColumnKey: "kode_tenant",
		InstansiID:      &instansi.ID,
		Status:          models.SuggestionPending,
	}
	if err := model.Create(client.Context(), &pending); err != nil {
		t.Fatalf("create pending suggestion: %v", err)
	}

	client.ActingAs(&ti).
		From("/dictionary").
		Post(fmt.Sprintf("/dictionary/suggestions/%d/approve", pending.ID), nil).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("suggestion_dictionary", db.Values{
		"id":          pending.ID,
		"status":      models.SuggestionApproved,
		"approved_by": ti.ID,
	})
	client.AssertDatabaseHas("audit_logs", db.Values{
		"actor_id":    ti.ID,
		"action":      "suggestion.approved",
		"target_type": "suggestion_dictionary",
		"target_id":   pending.ID,
	})
}

func TestCSVImportSuggestionMappingValidationEditAndSubmit(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))
	picDivisi := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})

	seedTenantTemplate(t, client, &instansi.ID)

	if err := model.Create(client.Context(), &models.SuggestionDictionary{
		EntityType:      models.EntityTenant,
		SourceTerm:      "id_penyewa",
		TargetColumnKey: "kode_tenant",
		InstansiID:      &instansi.ID,
		Status:          models.SuggestionApproved,
	}); err != nil {
		t.Fatalf("create suggestion: %v", err)
	}

	csvContent := "\xEF\xBB\xBFid_penyewa;Nama Tenant;npwp;luas_m2;status_operasional\n" +
		"TNT-001;PT Maju Jaya;01.234.567.8-901.000;500;aktif\n" +
		"TNT-002;PT Berkembang;01.999.000.1-222.000;bukan_angka;pending\n"

	client.ActingAs(&picDivisi).
		From("/submissions").
		Upload("/submissions/import", url.Values{
			"entity_type":  {models.EntityTenant},
			"period_month": {"2026-12"},
		}, webtest.File{
			Field:   "file",
			Name:    "tenants.csv",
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

	if batch.TotalRows != 2 || batch.ValidRows != 1 || batch.FlaggedRows != 1 {
		t.Fatalf("expected total=2 valid=1 flagged=1, got total=%d valid=%d flagged=%d", batch.TotalRows, batch.ValidRows, batch.FlaggedRows)
	}
	if batch.ColumnMapping == nil || batch.ColumnMapping.V["id_penyewa"] != "kode_tenant" {
		t.Fatalf("expected Kamus Saran auto-mapping id_penyewa -> kode_tenant, got %#v", batch.ColumnMapping)
	}

	client.ActingAs(&picDivisi).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Post(fmt.Sprintf("/submissions/%d/submit", batch.ID), nil).
		AssertRedirectBackWithErrors("status")

	flaggedRow, err := model.Query[models.SubmissionRow]().
		WhereEq("batch_id", batch.ID).
		WhereEq("row_number", 2).
		First(client.Context())
	if err != nil {
		t.Fatalf("expected row 2: %v", err)
	}
	if flaggedRow.ValidationStatus != models.RowFlagged {
		t.Fatalf("expected row 2 to be flagged, got %s", flaggedRow.ValidationStatus)
	}

	client.ActingAs(&picDivisi).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		PutJSON(fmt.Sprintf("/submissions/%d/rows/%d", batch.ID, flaggedRow.ID), map[string]any{
			"raw_data": map[string]any{
				"id_penyewa":         "TNT-002",
				"Nama Tenant":        "PT Berkembang",
				"npwp":               "01.999.000.1-222.000",
				"luas_m2":            "750",
				"status_operasional": "aktif",
			},
		}).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("import_batches", db.Values{
		"id":           batch.ID,
		"valid_rows":   2,
		"flagged_rows": 0,
	})

	client.ActingAs(&picDivisi).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Post(fmt.Sprintf("/submissions/%d/submit", batch.ID), nil).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("import_batches", db.Values{
		"id":     batch.ID,
		"status": models.BatchSubmitted,
	})
	client.AssertDatabaseHas("submission_rows", db.Values{
		"batch_id":              batch.ID,
		"row_number":            2,
		"validation_status":     models.RowValid,
		"reconciliation_status": models.ReconcileClean,
	})
	client.AssertDatabaseHas("audit_logs", db.Values{
		"actor_id":    picDivisi.ID,
		"action":      "import_batch.submitted",
		"target_type": "import_batch",
		"target_id":   batch.ID,
	})
}

func TestReconciliationExactKeyAndLevenshteinConflictDetection(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))
	picDivisi := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})

	seedTenantTemplate(t, client, &instansi.ID)

	sens := db.NewJSON(map[string]any{"npwp": "11.222.333.4-555.000"})
	existingMaster := models.MasterRecord{
		InstansiID: instansi.ID,
		EntityType: models.EntityTenant,
		MasterCode: "TNT-100",
		Name:       "PT Nusantara Abadi",
		Attributes: db.NewJSON(map[string]any{
			"kode_tenant":        "TNT-100",
			"nama_tenant":        "PT Nusantara Abadi",
			"luas_m2":            float64(300),
			"status_operasional": "aktif",
		}),
		SensitiveAttributes: &sens,
		Status:              models.MasterPublished,
	}
	if err := model.Create(client.Context(), &existingMaster); err != nil {
		t.Fatalf("create existing master: %v", err)
	}

	csvContent := "kode_tenant,nama_tenant,npwp,luas_m2,status_operasional\n" +
		"TNT-100,PT Nusantara Abadi Tbk,11.222.333.4-555.000,350,aktif\n" +
		"TNT-101,PT Nusantara Abadii,22.333.444.5-666.000,200,aktif\n" +
		"TNT-200,CV Karya Mandiri,33.444.555.6-777.000,150,aktif\n"

	client.ActingAs(&picDivisi).
		From("/submissions").
		Upload("/submissions/import", url.Values{
			"entity_type":  {models.EntityTenant},
			"period_month": {"2026-12"},
		}, webtest.File{
			Field:   "file",
			Name:    "reconcile.csv",
			Content: []byte(csvContent),
		}).
		AssertRedirectContains("/submissions/")

	batch, err := model.Query[models.ImportBatch]().
		WhereEq("uploaded_by", picDivisi.ID).
		OrderByDesc("id").
		First(client.Context())
	if err != nil {
		t.Fatalf("expected batch: %v", err)
	}

	client.ActingAs(&picDivisi).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Post(fmt.Sprintf("/submissions/%d/submit", batch.ID), nil).
		AssertRedirectBackWithoutErrors()

	rows, err := model.Query[models.SubmissionRow]().
		WhereEq("batch_id", batch.ID).
		OrderBy("row_number").
		Get(client.Context())
	if err != nil || len(rows) != 3 {
		t.Fatalf("expected 3 rows, got %d (err=%v)", len(rows), err)
	}

	// Row 1: exact master_code match with attribute diffs -> update conflict
	if rows[0].OperationType != "update" || rows[0].ReconciliationStatus != models.ReconcileConflict {
		t.Fatalf("row 1 expected update+conflict, got op=%s status=%s", rows[0].OperationType, rows[0].ReconciliationStatus)
	}
	if rows[0].ConflictMasterID == nil || *rows[0].ConflictMasterID != existingMaster.ID {
		t.Fatalf("row 1 expected conflict_master_id=%d, got %v", existingMaster.ID, rows[0].ConflictMasterID)
	}

	// Row 2: fuzzy name match >= 0.80 -> new conflict
	if rows[1].OperationType != "new" || rows[1].ReconciliationStatus != models.ReconcileConflict {
		t.Fatalf("row 2 expected new+conflict, got op=%s status=%s", rows[1].OperationType, rows[1].ReconciliationStatus)
	}
	if rows[1].SimilarityScore == nil || *rows[1].SimilarityScore < 0.80 {
		t.Fatalf("row 2 expected similarity_score >= 0.80, got %v", rows[1].SimilarityScore)
	}

	// Row 3: distinct code & name -> clean
	if rows[2].OperationType != "new" || rows[2].ReconciliationStatus != models.ReconcileClean {
		t.Fatalf("row 3 expected new+clean, got op=%s status=%s", rows[2].OperationType, rows[2].ReconciliationStatus)
	}
}

func TestSensitiveDataMaskedForUnauthorizedUsers(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))

	picMasterMasked := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.CanViewSensitive = false
	})
	picMasterAllowed := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.CanViewSensitive = true
	})
	picDivisi := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})

	tpl := seedTenantTemplate(t, client, &instansi.ID)

	oldNPWP := "99.888.777.6-555.000"
	newNPWP := "12.345.678.9-000.000"

	sens := db.NewJSON(map[string]any{"npwp": oldNPWP})
	master := models.MasterRecord{
		InstansiID: instansi.ID,
		EntityType: models.EntityTenant,
		MasterCode: "TNT-SENS-1",
		Name:       "PT Rahasia Negara",
		Attributes: db.NewJSON(map[string]any{
			"kode_tenant":        "TNT-SENS-1",
			"nama_tenant":        "PT Rahasia Negara",
			"luas_m2":            float64(100),
			"status_operasional": "aktif",
		}),
		SensitiveAttributes: &sens,
		Status:              models.MasterPublished,
	}
	if err := model.Create(client.Context(), &master); err != nil {
		t.Fatalf("create sensitive master: %v", err)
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
		"kode_tenant":        "TNT-SENS-1",
		"nama_tenant":        "PT Rahasia Negara",
		"luas_m2":            float64(100),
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
	if err := model.Create(client.Context(), &models.SubmissionRow{
		BatchID:              batch.ID,
		RowNumber:            1,
		RawData:              norm,
		NormalizedData:       &norm,
		SensitiveData:        &rowSens,
		OperationType:        "update",
		MatchedMasterID:      &master.ID,
		ValidationStatus:     models.RowValid,
		ReconciliationStatus: models.ReconcileConflict,
		ConflictMasterID:     &master.ID,
		DiffSummary:          &diffs,
	}); err != nil {
		t.Fatalf("create conflict row: %v", err)
	}

	client.ActingAs(&picMasterMasked).
		Get("/master-data?entity_type=tenant").
		AssertOK().
		AssertInertia("MasterData/Index").
		AssertProp("records.data.0.has_sensitive", true).
		AssertDontSee(oldNPWP)

	client.ActingAs(&picMasterMasked).
		Get("/reconciliation").
		AssertOK().
		AssertInertia("Reconciliation/Index").
		AssertSee("[Sensitif - perlu pemeriksaan]").
		AssertDontSee(oldNPWP).
		AssertDontSee(newNPWP)

	client.ActingAs(&picMasterAllowed).
		Get("/reconciliation").
		AssertOK().
		AssertSee(oldNPWP).
		AssertSee(newNPWP)
}

func TestDependencySafePartialPublish(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))
	picDivisi := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})
	picMaster := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
	})

	tplLokasi := models.DataDictionaryTemplate{
		EntityType: models.EntityLokasi,
		Version:    1,
		Name:       "Template Lokasi v1",
		InstansiID: &instansi.ID,
		IsActive:   true,
	}
	if err := model.Create(client.Context(), &tplLokasi); err != nil {
		t.Fatalf("create lokasi template: %v", err)
	}

	tplAset := models.DataDictionaryTemplate{
		EntityType: models.EntityAset,
		Version:    1,
		Name:       "Template Aset Lokasi v1",
		InstansiID: &instansi.ID,
		IsActive:   true,
	}
	if err := model.Create(client.Context(), &tplAset); err != nil {
		t.Fatalf("create aset template: %v", err)
	}
	relLokasi := models.EntityLokasi
	asetCols := []models.DataDictionaryColumn{
		{
			TemplateID:   tplAset.ID,
			ColumnKey:    "kode_aset",
			DisplayLabel: "Kode Aset",
			DataType:     models.ColumnTypeString,
			IsRequired:   true,
			IsUniqueKey:  true,
			SortOrder:    1,
		},
		{
			TemplateID:   tplAset.ID,
			ColumnKey:    "nama_aset",
			DisplayLabel: "Nama Aset",
			DataType:     models.ColumnTypeString,
			IsRequired:   true,
			SortOrder:    2,
		},
		{
			TemplateID:     tplAset.ID,
			ColumnKey:      "kode_lokasi",
			DisplayLabel:   "Kode Lokasi",
			DataType:       models.ColumnTypeString,
			RelationTarget: &relLokasi,
			SortOrder:      3,
		},
	}
	for i := range asetCols {
		if err := model.Create(client.Context(), &asetCols[i]); err != nil {
			t.Fatalf("create aset column %s: %v", asetCols[i].ColumnKey, err)
		}
	}

	csvContent := "kode_aset,nama_aset,kode_lokasi\n" +
		"AST-001,Gedung Utama,LOK-UNPUB\n" +
		"AST-002,Lapangan Parkir,\n"

	client.ActingAs(&picDivisi).
		From("/submissions").
		Upload("/submissions/import", url.Values{
			"entity_type":  {models.EntityAset},
			"period_month": {"2026-12"},
		}, webtest.File{
			Field:   "file",
			Name:    "asets.csv",
			Content: []byte(csvContent),
		}).
		AssertRedirectContains("/submissions/")

	batch, err := model.Query[models.ImportBatch]().
		WhereEq("uploaded_by", picDivisi.ID).
		OrderByDesc("id").
		First(client.Context())
	if err != nil {
		t.Fatalf("expected aset batch: %v", err)
	}

	client.ActingAs(&picDivisi).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		Post(fmt.Sprintf("/submissions/%d/submit", batch.ID), nil).
		AssertRedirectBackWithoutErrors()

	// Partial publish: AST-002 publishes, AST-001 blocked on unpublished lokasi LOK-UNPUB
	client.ActingAs(&picMaster).
		From("/reconciliation").
		Post(fmt.Sprintf("/reconciliation/batches/%d/publish-clean", batch.ID), nil).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("master_records", db.Values{
		"instansi_id": instansi.ID,
		"entity_type": models.EntityAset,
		"master_code": "AST-002",
		"status":      models.MasterPublished,
	})
	client.AssertDatabaseMissing("master_records", db.Values{
		"instansi_id": instansi.ID,
		"entity_type": models.EntityAset,
		"master_code": "AST-001",
	})
	client.AssertDatabaseHas("import_batches", db.Values{
		"id":             batch.ID,
		"status":         models.BatchPartiallyPublished,
		"published_rows": 1,
	})

	blockedRow, err := model.Query[models.SubmissionRow]().
		WhereEq("batch_id", batch.ID).
		WhereEq("row_number", 1).
		First(client.Context())
	if err != nil {
		t.Fatalf("expected blocked row 1: %v", err)
	}
	client.AssertDatabaseHas("audit_logs", db.Values{
		"actor_id":    picMaster.ID,
		"action":      "submission_row.published",
		"target_type": "submission_row",
	})

	// Direct single-row publish of AST-001 also fails while LOK-UNPUB is unpublished
	client.ActingAs(&picMaster).
		From("/reconciliation").
		Post(fmt.Sprintf("/reconciliation/rows/%d/publish", blockedRow.ID), nil).
		AssertRedirectBackWithErrors("publish")

	// Now publish parent lokasi LOK-UNPUB
	parentLokasi := models.MasterRecord{
		InstansiID: instansi.ID,
		EntityType: models.EntityLokasi,
		MasterCode: "LOK-UNPUB",
		Name:       "Lokasi Induk Terbit",
		Attributes: db.NewJSON(map[string]any{
			"kode_lokasi": "LOK-UNPUB",
			"nama_lokasi": "Lokasi Induk Terbit",
		}),
		Status: models.MasterPublished,
	}
	if err := model.Create(client.Context(), &parentLokasi); err != nil {
		t.Fatalf("create parent lokasi: %v", err)
	}

	// Re-run batch publish: AST-001 now publishes and links to parentLokasi
	client.ActingAs(&picMaster).
		From("/reconciliation").
		Post(fmt.Sprintf("/reconciliation/batches/%d/publish-clean", batch.ID), nil).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("master_records", db.Values{
		"instansi_id":      instansi.ID,
		"entity_type":      models.EntityAset,
		"master_code":      "AST-001",
		"parent_master_id": parentLokasi.ID,
		"status":           models.MasterPublished,
	})
	client.AssertDatabaseHas("import_batches", db.Values{
		"id":             batch.ID,
		"status":         models.BatchPublished,
		"published_rows": 2,
	})
}

func TestMonthlyRecapCanonicalCountsAndCSVExport(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	div1 := client.Create(factories.Divisi.For("instansi", instansi))
	_ = client.Create(factories.Divisi.For("instansi", instansi)) // div2 has no submissions -> "Belum lengkap"

	picMaster := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
	})

	tplTenant := seedTenantTemplate(t, client, &instansi.ID)

	for _, rec := range []models.MasterRecord{
		{
			InstansiID:    instansi.ID,
			OwnerDivisiID: &div1.ID,
			EntityType:    models.EntityTenant,
			MasterCode:    "TNT-R1",
			Name:          "PT Rekap Satu",
			Attributes:    db.NewJSON(map[string]any{"kode_tenant": "TNT-R1"}),
			Status:        models.MasterPublished,
		},
		{
			InstansiID:    instansi.ID,
			OwnerDivisiID: &div1.ID,
			EntityType:    models.EntityAset,
			MasterCode:    "AST-R1",
			Name:          "Aset Rekap Satu",
			Attributes:    db.NewJSON(map[string]any{"kode_aset": "AST-R1"}),
			Status:        models.MasterPublished,
		},
	} {
		r := rec
		if err := model.Create(client.Context(), &r); err != nil {
			t.Fatalf("create master record %s: %v", r.MasterCode, err)
		}
	}

	// Two submitted batches in div1 referencing the same period should not double-count master_records
	for i := 0; i < 2; i++ {
		if err := model.Create(client.Context(), &models.ImportBatch{
			InstansiID:    instansi.ID,
			DivisiID:      div1.ID,
			UploadedBy:    picMaster.ID,
			EntityType:    models.EntityTenant,
			TemplateID:    tplTenant.ID,
			PeriodMonth:   "2026-12",
			SourceType:    "form",
			Status:        models.BatchPublished,
			TotalRows:     1,
			ValidRows:     1,
			PublishedRows: 1,
		}); err != nil {
			t.Fatalf("create batch %d: %v", i, err)
		}
	}

	recapURL := fmt.Sprintf("/recap?period_month=2026-12&instansi_id=%d", instansi.ID)
	client.ActingAs(&picMaster).
		Get(recapURL).
		AssertOK().
		AssertInertia("Recap/Index").
		AssertProp("summary.status_label", "Belum lengkap").
		AssertProp("summary.is_complete", false).
		AssertProp("summary.counts.tenant", 1).
		AssertProp("summary.counts.aset", 1)

	exportURL := fmt.Sprintf("/recap/export?period_month=2026-12&instansi_id=%d", instansi.ID)
	client.ActingAs(&picMaster).
		Get(exportURL).
		AssertOK().
		AssertHeaderContains("Content-Type", "text/csv").
		AssertSee("TNT-R1").
		AssertSee("AST-R1").
		AssertSee("Belum lengkap")
}
