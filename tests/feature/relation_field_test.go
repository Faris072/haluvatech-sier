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
