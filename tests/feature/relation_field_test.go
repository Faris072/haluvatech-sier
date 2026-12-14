package feature_test

import (
	"fmt"
	"strings"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/actions"
	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestValidateBatchRowsRelationFieldTenantCode(t *testing.T) {
	client := tests.New(t)
	ctx := client.Context()

	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))
	user := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RolePicDivisi
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})

	tenantCode := "TEN-VALID"
	if err := model.Create(ctx, &models.Tenant{
		InstansiID: &instansi.ID,
		Code:       &tenantCode,
		Name:       "PT Tenant Valid",
		IsActive:   true,
	}); err != nil {
		t.Fatalf("create tenant: %v", err)
	}

	tpl := models.DataDictionaryTemplate{
		EntityType: "utilitas",
		Version:    1,
		Name:       "Template Utilitas Test",
		InstansiID: &instansi.ID,
		IsActive:   true,
	}
	if err := model.Create(ctx, &tpl); err != nil {
		t.Fatalf("create template: %v", err)
	}

	relTarget := "tenant"
	rules := db.NewJSON(map[string]any{"relation_field": "code"})
	cols := []models.DataDictionaryColumn{
		{
			TemplateID:      tpl.ID,
			ColumnKey:       "kode_tenant",
			DisplayLabel:    "Kode Tenant",
			DataType:        models.ColumnTypeString,
			IsRequired:      true,
			RelationTarget:  &relTarget,
			ValidationRules: &rules,
		},
	}

	batch := models.ImportBatch{
		EntityType:  "utilitas",
		TemplateID:  tpl.ID,
		InstansiID:  instansi.ID,
		DivisiID:    divisi.ID,
		UploadedBy:  user.ID,
		PeriodMonth: "2026-12",
		SourceType:  models.SourceIntegration,
		Status:      models.BatchDraft,
	}
	if err := model.Create(ctx, &batch); err != nil {
		t.Fatalf("create batch: %v", err)
	}

	invalidRaw := db.NewJSON(map[string]any{"kode_tenant": "TEN-1"})
	validRaw := db.NewJSON(map[string]any{"kode_tenant": "TEN-VALID"})
	if err := model.Create(ctx, &models.SubmissionRow{
		BatchID:   batch.ID,
		RowNumber: 1,
		RawData:   invalidRaw,
	}); err != nil {
		t.Fatalf("create invalid row: %v", err)
	}
	if err := model.Create(ctx, &models.SubmissionRow{
		BatchID:   batch.ID,
		RowNumber: 2,
		RawData:   validRaw,
	}); err != nil {
		t.Fatalf("create valid row: %v", err)
	}

	if err := actions.ValidateBatchRows(ctx, &batch, cols); err != nil {
		t.Fatalf("ValidateBatchRows: %v", err)
	}

	rows, err := model.Query[models.SubmissionRow]().
		WhereEq("batch_id", batch.ID).
		OrderBy("row_number").
		Get(ctx)
	if err != nil {
		t.Fatalf("load rows: %v", err)
	}
	if len(rows) != 2 {
		t.Fatalf("expected 2 rows, got %d", len(rows))
	}

	if rows[0].ValidationStatus != models.RowFlagged {
		t.Fatalf("expected row 1 status %q, got %q", models.RowFlagged, rows[0].ValidationStatus)
	}
	if rows[0].ValidationErrors == nil || len(rows[0].ValidationErrors.V) == 0 {
		t.Fatalf("expected row 1 validation_errors to be populated")
	}
	if !strings.Contains(rows[0].ValidationErrors.V[0], `Nilai "TEN-1" tidak ditemukan di referensi Tenant (code).`) {
		t.Fatalf("unexpected row 1 error: %v", rows[0].ValidationErrors.V)
	}

	if rows[1].ValidationStatus != models.RowValid {
		t.Fatalf("expected row 2 status %q, got %q (errors=%v)", models.RowValid, rows[1].ValidationStatus, rows[1].ValidationErrors)
	}
	if batch.ValidRows != 1 || batch.FlaggedRows != 1 {
		t.Fatalf("expected valid=1 flagged=1, got valid=%d flagged=%d", batch.ValidRows, batch.FlaggedRows)
	}
}

func TestTemplatesShowDynamicRelationFieldOptions(t *testing.T) {
	client := tests.New(t)
	ctx := client.Context()

	admin := client.Create(factories.User.State(factories.AsAdmin))
	tpl := models.DataDictionaryTemplate{
		EntityType: "utilitas",
		Version:    1,
		Name:       "Template Dynamic Ref",
		IsActive:   true,
	}
	if err := model.Create(ctx, &tpl); err != nil {
		t.Fatalf("create template: %v", err)
	}

	resp := client.ActingAs(&admin).
		Get(fmt.Sprintf("/templates/%d", tpl.ID)).
		AssertOK().
		AssertInertia("Templates/Show")

	for _, col := range []string{"code", "name", "id", "instansi_id", "is_active", "created_at", "updated_at"} {
		resp.AssertSee(col)
	}
}

func TestValidateBatchRowsDynamicRelationField(t *testing.T) {
	client := tests.New(t)
	ctx := client.Context()

	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))
	user := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RolePicDivisi
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})

	tenantCode := "TEN-DYN"
	if err := model.Create(ctx, &models.Tenant{
		InstansiID: &instansi.ID,
		Code:       &tenantCode,
		Name:       "PT Tenant Dynamic",
		IsActive:   true,
	}); err != nil {
		t.Fatalf("create tenant: %v", err)
	}

	tpl := models.DataDictionaryTemplate{
		EntityType: "utilitas",
		Version:    1,
		Name:       "Template Dynamic Col",
		InstansiID: &instansi.ID,
		IsActive:   true,
	}
	if err := model.Create(ctx, &tpl); err != nil {
		t.Fatalf("create template: %v", err)
	}

	relTarget := "tenant"
	rules := db.NewJSON(map[string]any{"relation_field": "instansi_id"})
	cols := []models.DataDictionaryColumn{
		{
			TemplateID:      tpl.ID,
			ColumnKey:       "instansi_tenant",
			DisplayLabel:    "Instansi Tenant",
			DataType:        models.ColumnTypeString,
			IsRequired:      true,
			RelationTarget:  &relTarget,
			ValidationRules: &rules,
		},
	}

	batch := models.ImportBatch{
		EntityType:  "utilitas",
		TemplateID:  tpl.ID,
		InstansiID:  instansi.ID,
		DivisiID:    divisi.ID,
		UploadedBy:  user.ID,
		PeriodMonth: "2026-12",
		SourceType:  models.SourceIntegration,
		Status:      models.BatchDraft,
	}
	if err := model.Create(ctx, &batch); err != nil {
		t.Fatalf("create batch: %v", err)
	}

	if err := model.Create(ctx, &models.SubmissionRow{
		BatchID:   batch.ID,
		RowNumber: 1,
		RawData:   db.NewJSON(map[string]any{"instansi_tenant": "999999"}),
	}); err != nil {
		t.Fatalf("create invalid row: %v", err)
	}
	if err := model.Create(ctx, &models.SubmissionRow{
		BatchID:   batch.ID,
		RowNumber: 2,
		RawData:   db.NewJSON(map[string]any{"instansi_tenant": fmt.Sprintf("%d", instansi.ID)}),
	}); err != nil {
		t.Fatalf("create valid row: %v", err)
	}

	if err := actions.ValidateBatchRows(ctx, &batch, cols); err != nil {
		t.Fatalf("ValidateBatchRows: %v", err)
	}

	rows, err := model.Query[models.SubmissionRow]().
		WhereEq("batch_id", batch.ID).
		OrderBy("row_number").
		Get(ctx)
	if err != nil {
		t.Fatalf("load rows: %v", err)
	}
	if rows[0].ValidationStatus != models.RowFlagged {
		t.Fatalf("expected row 1 flagged, got %q", rows[0].ValidationStatus)
	}
	if rows[1].ValidationStatus != models.RowValid {
		t.Fatalf("expected row 2 valid, got %q (errors=%v)", rows[1].ValidationStatus, rows[1].ValidationErrors)
	}
}

func TestPublishRowAllowsDataReferensiWithoutMasterRecords(t *testing.T) {
	client := tests.New(t)
	ctx := client.Context()

	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi), func(d *models.Divisi) {
		d.Code = "KEU"
		d.Name = "Keuangan & Akuntansi"
	})
	picMaster := client.Create(factories.User.State(factories.AsPicMaster), func(u *models.User) {
		u.InstansiID = &instansi.ID
	})

	tenantCode := "TNT-REF-1"
	if err := model.Create(ctx, &models.Tenant{
		InstansiID: &instansi.ID,
		Code:       &tenantCode,
		Name:       "PT Tenant Ref",
		IsActive:   true,
	}); err != nil {
		t.Fatalf("create tenant: %v", err)
	}
	kavlingName := "Kavling Blok A"
	if err := model.Create(ctx, &models.Kavling{
		InstansiID: &instansi.ID,
		Code:       "KAV-A1",
		Name:       &kavlingName,
		IsActive:   true,
	}); err != nil {
		t.Fatalf("create kavling: %v", err)
	}

	tpl := models.DataDictionaryTemplate{
		EntityType: models.EntityAset,
		Version:    1,
		Name:       "Template Aset Data Referensi",
		InstansiID: &instansi.ID,
		IsActive:   true,
	}
	if err := model.Create(ctx, &tpl); err != nil {
		t.Fatalf("create template: %v", err)
	}

	relDivisi := "divisi"
	relTenant := "tenant"
	relKavling := "kavling"
	divisiRules := db.NewJSON(map[string]any{"relation_field": "name"})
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
			TemplateID:      tpl.ID,
			ColumnKey:       "divisi",
			DisplayLabel:    "Divisi",
			DataType:        models.ColumnTypeString,
			RelationTarget:  &relDivisi,
			ValidationRules: &divisiRules,
			SortOrder:       3,
		},
		{
			TemplateID:     tpl.ID,
			ColumnKey:      "kode_tenant",
			DisplayLabel:   "Kode Tenant",
			DataType:       models.ColumnTypeString,
			RelationTarget: &relTenant,
			SortOrder:      4,
		},
		{
			TemplateID:     tpl.ID,
			ColumnKey:      "kode_kavling",
			DisplayLabel:   "Kode Kavling",
			DataType:       models.ColumnTypeString,
			RelationTarget: &relKavling,
			SortOrder:      5,
		},
	}
	for i := range cols {
		if err := model.Create(ctx, &cols[i]); err != nil {
			t.Fatalf("create column %s: %v", cols[i].ColumnKey, err)
		}
	}

	batch := models.ImportBatch{
		EntityType:  models.EntityAset,
		TemplateID:  tpl.ID,
		InstansiID:  instansi.ID,
		DivisiID:    divisi.ID,
		UploadedBy:  picMaster.ID,
		PeriodMonth: "2026-12",
		SourceType:  models.SourceIntegration,
		Status:      models.BatchSubmitted,
		TotalRows:   1,
		ValidRows:   1,
	}
	if err := model.Create(ctx, &batch); err != nil {
		t.Fatalf("create batch: %v", err)
	}

	norm := db.NewJSON(map[string]any{
		"kode_aset":    "AST-REF-001",
		"nama_aset":    "Gedung Keuangan",
		"divisi":       "Keuangan & Akuntansi",
		"kode_tenant":  "TNT-REF-1",
		"kode_kavling": "KAV-A1",
	})
	row := models.SubmissionRow{
		BatchID:              batch.ID,
		RowNumber:            1,
		RawData:              norm,
		NormalizedData:       &norm,
		ValidationStatus:     models.RowValid,
		ReconciliationStatus: models.ReconcileClean,
		OperationType:        "new",
	}
	if err := model.Create(ctx, &row); err != nil {
		t.Fatalf("create row: %v", err)
	}

	client.ActingAs(&picMaster).
		From("/reconciliation").
		Post(fmt.Sprintf("/reconciliation/rows/%d/publish", row.ID), nil).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("master_records", db.Values{
		"instansi_id": instansi.ID,
		"entity_type": models.EntityAset,
		"master_code": "AST-REF-001",
		"status":      models.MasterPublished,
	})
}

func TestValidateBatchRowsFuzzyReferenceSuggestionAndShowRefOptions(t *testing.T) {
	client := tests.New(t)
	ctx := client.Context()

	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi), func(d *models.Divisi) {
		d.Code = "TI"
		d.Name = "Teknologi Informasi"
		d.IsActive = true
	})
	user := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RolePicDivisi
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})

	tpl := models.DataDictionaryTemplate{
		EntityType: models.EntityAset,
		Version:    1,
		Name:       "Template Fuzzy Ref Test",
		InstansiID: &instansi.ID,
		IsActive:   true,
	}
	if err := model.Create(ctx, &tpl); err != nil {
		t.Fatalf("create template: %v", err)
	}

	relTarget := "divisi"
	rules := db.NewJSON(map[string]any{"relation_field": "name"})
	col := models.DataDictionaryColumn{
		TemplateID:      tpl.ID,
		ColumnKey:       "divisi",
		DisplayLabel:    "Divisi",
		DataType:        models.ColumnTypeString,
		IsRequired:      true,
		RelationTarget:  &relTarget,
		ValidationRules: &rules,
	}
	if err := model.Create(ctx, &col); err != nil {
		t.Fatalf("create column: %v", err)
	}
	cols := []models.DataDictionaryColumn{col}

	batch := models.ImportBatch{
		EntityType:  models.EntityAset,
		TemplateID:  tpl.ID,
		InstansiID:  instansi.ID,
		DivisiID:    divisi.ID,
		UploadedBy:  user.ID,
		PeriodMonth: "2026-12",
		SourceType:  models.SourceIntegration,
		Status:      models.BatchDraft,
	}
	if err := model.Create(ctx, &batch); err != nil {
		t.Fatalf("create batch: %v", err)
	}

	typoRaw := db.NewJSON(map[string]any{"divisi": "Teknology Informasi"})
	validRaw := db.NewJSON(map[string]any{"divisi": "Teknologi Informasi"})
	preSuggested := db.NewJSON(map[string]string{"divisi": "Old Suggestion", "other": "keep"})
	if err := model.Create(ctx, &models.SubmissionRow{
		BatchID:   batch.ID,
		RowNumber: 1,
		RawData:   typoRaw,
	}); err != nil {
		t.Fatalf("create row 1: %v", err)
	}
	if err := model.Create(ctx, &models.SubmissionRow{
		BatchID:       batch.ID,
		RowNumber:     2,
		RawData:       validRaw,
		SuggestedData: &preSuggested,
	}); err != nil {
		t.Fatalf("create row 2: %v", err)
	}

	if err := actions.ValidateBatchRows(ctx, &batch, cols); err != nil {
		t.Fatalf("ValidateBatchRows: %v", err)
	}

	rows, err := model.Query[models.SubmissionRow]().
		WhereEq("batch_id", batch.ID).
		OrderBy("row_number").
		Get(ctx)
	if err != nil {
		t.Fatalf("load rows: %v", err)
	}
	if len(rows) != 2 {
		t.Fatalf("expected 2 rows, got %d", len(rows))
	}

	if rows[0].ValidationStatus != models.RowFlagged {
		t.Fatalf("expected row 1 status %q, got %q", models.RowFlagged, rows[0].ValidationStatus)
	}
	if rows[0].SuggestedData == nil || rows[0].SuggestedData.V["divisi"] != "Teknologi Informasi" {
		t.Fatalf("expected row 1 suggested_data[divisi] = %q, got %+v", "Teknologi Informasi", rows[0].SuggestedData)
	}

	if rows[1].ValidationStatus != models.RowValid {
		t.Fatalf("expected row 2 status %q, got %q", models.RowValid, rows[1].ValidationStatus)
	}
	if rows[1].SuggestedData == nil {
		t.Fatalf("expected row 2 suggested_data to preserve non-conflicting entry")
	}
	if _, exists := rows[1].SuggestedData.V["divisi"]; exists {
		t.Fatalf("expected row 2 suggested_data[divisi] to be removed when valid, got %+v", rows[1].SuggestedData.V)
	}
	if rows[1].SuggestedData.V["other"] != "keep" {
		t.Fatalf("expected row 2 suggested_data[other] = %q, got %+v", "keep", rows[1].SuggestedData.V)
	}

	resp := client.ActingAs(&user).
		Get(fmt.Sprintf("/submissions/%d", batch.ID)).
		AssertOK().
		AssertInertia("Submissions/Show")
	resp.AssertSee("refOptions")
	resp.AssertSee("Teknologi Informasi")
}

func TestValidateBatchRowsKamusValueLookupAndLearning(t *testing.T) {
	client := tests.New(t)
	ctx := client.Context()

	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi), func(d *models.Divisi) {
		d.Code = "TI"
		d.Name = "Teknologi Informasi"
		d.IsActive = true
	})
	user := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RolePicDivisi
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})

	tpl := models.DataDictionaryTemplate{
		EntityType: models.EntityAset,
		Version:    1,
		Name:       "Template Kamus Value Test",
		InstansiID: &instansi.ID,
		IsActive:   true,
	}
	if err := model.Create(ctx, &tpl); err != nil {
		t.Fatalf("create template: %v", err)
	}

	colUnit := models.DataDictionaryColumn{
		TemplateID:   tpl.ID,
		ColumnKey:    "unit_kerja",
		DisplayLabel: "Unit Kerja",
		DataType:     models.ColumnTypeString,
		IsRequired:   true,
	}
	colBidang := models.DataDictionaryColumn{
		TemplateID:   tpl.ID,
		ColumnKey:    "bidang",
		DisplayLabel: "Bidang",
		DataType:     models.ColumnTypeString,
		IsRequired:   false,
	}
	if err := model.Create(ctx, &colUnit); err != nil {
		t.Fatalf("create colUnit: %v", err)
	}
	if err := model.Create(ctx, &colBidang); err != nil {
		t.Fatalf("create colBidang: %v", err)
	}
	cols := []models.DataDictionaryColumn{colUnit, colBidang}

	// Part 1: Approved scope='value' Kamus entry is picked up by ValidateBatchRows
	// even without fuzzy/AI.
	rawTerms := db.NewJSON([]string{"Teknology Informasi"})
	if err := model.Create(ctx, &models.SuggestionDictionary{
		EntityType:      models.EntityAset,
		Scope:           models.SuggestionScopeValue,
		TargetColumnKey: "unit_kerja",
		SourceTerm:      "Teknologi Informasi",
		RawTerms:        &rawTerms,
		InstansiID:      &instansi.ID,
		Status:          models.SuggestionApproved,
	}); err != nil {
		t.Fatalf("create approved kamus value entry: %v", err)
	}

	batch := models.ImportBatch{
		EntityType:  models.EntityAset,
		TemplateID:  tpl.ID,
		InstansiID:  instansi.ID,
		DivisiID:    divisi.ID,
		UploadedBy:  user.ID,
		PeriodMonth: "2026-12",
		SourceType:  models.SourceIntegration,
		Status:      models.BatchDraft,
	}
	if err := model.Create(ctx, &batch); err != nil {
		t.Fatalf("create batch: %v", err)
	}

	row := models.SubmissionRow{
		BatchID:   batch.ID,
		RowNumber: 1,
		RawData: db.NewJSON(map[string]any{
			"unit_kerja": "Teknology Informasi",
			"bidang":     "Infra Jaringan",
		}),
	}
	if err := model.Create(ctx, &row); err != nil {
		t.Fatalf("create row: %v", err)
	}

	if err := actions.ValidateBatchRows(ctx, &batch, cols); err != nil {
		t.Fatalf("ValidateBatchRows: %v", err)
	}

	reloaded, err := model.Find[models.SubmissionRow](ctx, row.ID)
	if err != nil {
		t.Fatalf("reload row: %v", err)
	}
	if reloaded.SuggestedData == nil || reloaded.SuggestedData.V["unit_kerja"] != "Teknologi Informasi" {
		t.Fatalf("expected suggested_data[unit_kerja] = %q, got %+v", "Teknologi Informasi", reloaded.SuggestedData)
	}

	// Part 2: Saving a corrected row via UpdateRow creates an ai_suggested scope='value'
	// Kamus entry for the newly corrected column, while skipping already-approved Kamus mappings.
	client.ActingAs(&user).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		PutJSON(fmt.Sprintf("/submissions/%d/rows/%d", batch.ID, row.ID), map[string]any{
			"raw_data": map[string]any{
				"unit_kerja": "Teknologi Informasi",
				"bidang":     "Infrastruktur Jaringan",
			},
		}).
		AssertRedirectBackWithoutErrors()

	learned, err := model.Query[models.SuggestionDictionary]().
		WhereEq("entity_type", models.EntityAset).
		WhereEq("scope", models.SuggestionScopeValue).
		WhereEq("target_column_key", "bidang").
		WhereEq("source_term", "Infrastruktur Jaringan").
		First(ctx)
	if err != nil {
		t.Fatalf("expected learned scope='value' entry for bidang: %v", err)
	}
	if learned.Status != models.SuggestionAISuggested {
		t.Fatalf("expected learned status %q, got %q", models.SuggestionAISuggested, learned.Status)
	}
	if learned.RawTerms == nil || len(learned.RawTerms.V) != 1 || learned.RawTerms.V[0] != "Infra Jaringan" {
		t.Fatalf("expected raw_terms [Infra Jaringan], got %+v", learned.RawTerms)
	}
}

func TestReconcileBatchNoFalsePositiveDuplicateWithoutUniqueKey(t *testing.T) {
	client := tests.New(t)
	ctx := client.Context()

	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))
	user := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RolePicDivisi
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})

	tpl := models.DataDictionaryTemplate{
		EntityType: models.EntityAset,
		Version:    6,
		Name:       "Template Master V6",
		InstansiID: &instansi.ID,
		IsActive:   true,
	}
	if err := model.Create(ctx, &tpl); err != nil {
		t.Fatalf("create template: %v", err)
	}

	cols := []models.DataDictionaryColumn{
		{
			TemplateID:   tpl.ID,
			ColumnKey:    "kategori",
			DisplayLabel: "Kategori",
			DataType:     models.ColumnTypeString,
			IsRequired:   true,
			SortOrder:    1,
		},
		{
			TemplateID:   tpl.ID,
			ColumnKey:    "blok",
			DisplayLabel: "Blok",
			DataType:     models.ColumnTypeString,
			IsRequired:   true,
			SortOrder:    2,
		},
		{
			TemplateID:   tpl.ID,
			ColumnKey:    "luas_kavling",
			DisplayLabel: "Luas Kavling",
			DataType:     models.ColumnTypeString,
			IsRequired:   true,
			SortOrder:    3,
		},
	}
	for i := range cols {
		if err := model.Create(ctx, &cols[i]); err != nil {
			t.Fatalf("create col %d: %v", i, err)
		}
	}

	batch := models.ImportBatch{
		InstansiID:  instansi.ID,
		DivisiID:    divisi.ID,
		UploadedBy:  user.ID,
		TemplateID:  tpl.ID,
		EntityType:  models.EntityAset,
		PeriodMonth: "2026-12",
		SourceType:  models.SourceIntegration,
		Status:      models.BatchSubmitted,
		TotalRows:   15,
	}
	if err := model.Create(ctx, &batch); err != nil {
		t.Fatalf("create batch: %v", err)
	}

	var row1ID int64
	for rowNum := 1; rowNum <= 15; rowNum++ {
		idx := rowNum
		if rowNum == 4 {
			idx = 1 // exact duplicate of row #1
		}
		payload := map[string]any{
			"kategori":     fmt.Sprintf("Kategori-%02d", idx),
			"blok":         fmt.Sprintf("B-%02d", idx),
			"luas_kavling": fmt.Sprintf("%d", 100+idx*10),
		}
		normJSON := db.NewJSON(payload)
		row := models.SubmissionRow{
			BatchID:          batch.ID,
			RowNumber:        rowNum,
			RawData:          normJSON,
			NormalizedData:   &normJSON,
			ValidationStatus: models.RowValid,
		}
		if err := model.Create(ctx, &row); err != nil {
			t.Fatalf("create row %d: %v", rowNum, err)
		}
		if rowNum == 1 {
			row1ID = row.ID
		}
	}

	if err := actions.ReconcileBatch(ctx, &batch); err != nil {
		t.Fatalf("ReconcileBatch: %v", err)
	}

	reconciled, err := model.Query[models.SubmissionRow]().
		WhereEq("batch_id", batch.ID).
		OrderBy("row_number").
		Get(ctx)
	if err != nil {
		t.Fatalf("query reconciled rows: %v", err)
	}
	if len(reconciled) != 15 {
		t.Fatalf("expected 15 rows, got %d", len(reconciled))
	}

	for _, r := range reconciled {
		if r.RowNumber == 4 {
			if r.ReconciliationStatus != models.ReconcileConflict {
				t.Fatalf("row 4: expected status %q, got %q", models.ReconcileConflict, r.ReconciliationStatus)
			}
			if r.AnomalyType == nil || *r.AnomalyType != models.AnomalyIntraDuplicate {
				t.Fatalf("row 4: expected anomaly %q, got %+v", models.AnomalyIntraDuplicate, r.AnomalyType)
			}
			if r.ConflictRowID == nil || *r.ConflictRowID != row1ID {
				t.Fatalf("row 4: expected conflict_row_id %d, got %+v", row1ID, r.ConflictRowID)
			}
			continue
		}
		if r.ReconciliationStatus != models.ReconcileClean {
			t.Fatalf("row %d: expected %q, got %q (anomaly=%+v, sim=%+v, display=%+v)",
				r.RowNumber, models.ReconcileClean, r.ReconciliationStatus, r.AnomalyType, r.SimilarityScore, r.DisplayName)
		}
		if r.AnomalyType != nil {
			t.Fatalf("row %d: expected nil anomaly_type, got %q", r.RowNumber, *r.AnomalyType)
		}
	}
}

func TestCorrectRowValuesPersistsNormalizedData(t *testing.T) {
	client := tests.New(t)
	ctx := client.Context()

	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))
	picMaster := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RolePicMaster
		u.InstansiID = &instansi.ID
	})

	tpl := models.DataDictionaryTemplate{
		EntityType: models.EntityAset,
		Version:    1,
		Name:       "Template Correct Row Test",
		InstansiID: &instansi.ID,
		IsActive:   true,
	}
	if err := model.Create(ctx, &tpl); err != nil {
		t.Fatalf("create template: %v", err)
	}

	tenantCode := "TEN-002"
	if err := model.Create(ctx, &models.Tenant{
		InstansiID: &instansi.ID,
		Code:       &tenantCode,
		Name:       "PT Tenant Dua",
		IsActive:   true,
	}); err != nil {
		t.Fatalf("create tenant: %v", err)
	}

	relTarget := "tenant"
	rules := db.NewJSON(map[string]any{"relation_field": "code"})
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
			TemplateID:      tpl.ID,
			ColumnKey:       "tenant",
			DisplayLabel:    "Tenant",
			DataType:        models.ColumnTypeString,
			RelationTarget:  &relTarget,
			ValidationRules: &rules,
			SortOrder:       2,
		},
	}
	for i := range cols {
		if err := model.Create(ctx, &cols[i]); err != nil {
			t.Fatalf("create column %s: %v", cols[i].ColumnKey, err)
		}
	}

	batch := models.ImportBatch{
		EntityType:  models.EntityAset,
		TemplateID:  tpl.ID,
		InstansiID:  instansi.ID,
		DivisiID:    divisi.ID,
		UploadedBy:  picMaster.ID,
		PeriodMonth: "2026-12",
		SourceType:  models.SourceIntegration,
		Status:      models.BatchSubmitted,
		TotalRows:   1,
		ValidRows:   1,
	}
	if err := model.Create(ctx, &batch); err != nil {
		t.Fatalf("create batch: %v", err)
	}

	norm := db.NewJSON(map[string]any{
		"kode_aset": "AST-001",
		"tenant":    "TEN-OLD-001",
	})
	row := models.SubmissionRow{
		BatchID:              batch.ID,
		RowNumber:            1,
		RawData:              norm,
		NormalizedData:       &norm,
		ValidationStatus:     models.RowValid,
		ReconciliationStatus: models.ReconcileClean,
		OperationType:        "new",
	}
	if err := model.Create(ctx, &row); err != nil {
		t.Fatalf("create row: %v", err)
	}

	client.ActingAs(&picMaster).
		From("/reconciliation").
		PostJSON(fmt.Sprintf("/reconciliation/rows/%d/correct", row.ID), map[string]any{
			"values": map[string]any{
				"tenant": "TEN-0021",
			},
			"reason": "Koreksi kode tenant",
		}).
		AssertRedirectBackWithoutErrors()

	reloaded, err := model.Find[models.SubmissionRow](ctx, row.ID)
	if err != nil {
		t.Fatalf("reload row: %v", err)
	}
	if reloaded.NormalizedData == nil {
		t.Fatal("expected non-nil normalized_data after correction")
	}
	if got := reloaded.NormalizedData.V["tenant"]; got != "TEN-0021" {
		t.Fatalf("expected tenant %q, got %#v", "TEN-0021", got)
	}
	if reloaded.ReconciliationStatus != models.ReconcileConflict {
		t.Fatalf("expected status %q after invalid ref correction, got %q", models.ReconcileConflict, reloaded.ReconciliationStatus)
	}
	if reloaded.AnomalyType == nil || *reloaded.AnomalyType != models.AnomalyUnregisteredRef {
		t.Fatalf("expected anomaly %q, got %v", models.AnomalyUnregisteredRef, reloaded.AnomalyType)
	}
	if reloaded.ReviewerNote == nil || !strings.Contains(*reloaded.ReviewerNote, "TEN-0021") {
		t.Fatalf("expected reviewer_note mentioning TEN-0021, got %v", reloaded.ReviewerNote)
	}

	client.ActingAs(&picMaster).
		From("/reconciliation").
		PostJSON(fmt.Sprintf("/reconciliation/rows/%d/correct", row.ID), map[string]any{
			"values": map[string]any{
				"tenant": "TEN-002",
			},
			"reason": "Koreksi kembali ke kode tenant valid",
		}).
		AssertRedirectBackWithoutErrors()

	reloaded, err = model.Find[models.SubmissionRow](ctx, row.ID)
	if err != nil {
		t.Fatalf("reload row after valid correction: %v", err)
	}
	if reloaded.NormalizedData == nil || reloaded.NormalizedData.V["tenant"] != "TEN-002" {
		t.Fatalf("expected tenant TEN-002, got %+v", reloaded.NormalizedData)
	}
	if reloaded.ReconciliationStatus != models.ReconcileClean {
		t.Fatalf("expected status %q after valid ref correction, got %q", models.ReconcileClean, reloaded.ReconciliationStatus)
	}
	if reloaded.AnomalyType != nil {
		t.Fatalf("expected nil anomaly_type after valid ref correction, got %q", *reloaded.AnomalyType)
	}
	if reloaded.ReviewerNote != nil {
		t.Fatalf("expected nil reviewer_note after valid ref correction, got %q", *reloaded.ReviewerNote)
	}
}
