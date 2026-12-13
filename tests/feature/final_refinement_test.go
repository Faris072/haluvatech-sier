package feature_test

import (
	"fmt"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/actions"
	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestDictionaryNormalizedDuplicateAndMerge(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	admin := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RoleAdmin
		u.InstansiID = &instansi.ID
	})

	// 1. Create active rule with multiple chips: [Nama PT, Nama Perusahaan] -> nama_tenant
	client.ActingAs(&admin).
		From("/dictionary").
		PostJSON("/dictionary/suggestions", map[string]any{
			"entity_type":       models.EntityTenant,
			"raw_terms":         []string{"Nama PT", "Nama Perusahaan"},
			"target_column_key": "nama_tenant",
			"scope":             models.SuggestionScopeColumn,
			"status":            models.SuggestionApproved,
		}).
		AssertRedirectBackWithoutErrors()

	// 2. Attempting to create a duplicate rule with normalized equivalent ("Nama PT.") must be rejected
	client.ActingAs(&admin).
		From("/dictionary").
		PostJSON("/dictionary/suggestions", map[string]any{
			"entity_type":       models.EntityTenant,
			"raw_terms":         []string{"Nama PT."},
			"target_column_key": "nama_tenant",
			"scope":             models.SuggestionScopeColumn,
			"status":            models.SuggestionApproved,
		}).
		AssertInvalid("raw_terms")

	// 3. Create a pending proposal with a new variation [Nama Penyewa] -> nama_tenant
	rawPending := db.NewJSON([]string{"Nama Penyewa"})
	pendingRule := models.SuggestionDictionary{
		EntityType:      models.EntityTenant,
		SourceTerm:      "nama_penyewa",
		RawTerms:        &rawPending,
		TargetColumnKey: "nama_tenant",
		Scope:           models.SuggestionScopeColumn,
		Status:          models.SuggestionPending,
	}
	if err := model.Create(client.Context(), &pendingRule); err != nil {
		t.Fatalf("create pending rule: %v", err)
	}

	activeRule, err := model.Query[models.SuggestionDictionary]().
		WhereEq("target_column_key", "nama_tenant").
		WhereEq("status", models.SuggestionApproved).
		First(client.Context())
	if err != nil {
		t.Fatalf("find active rule: %v", err)
	}

	// 4. Transactional Merge combines both into 1 active rule with 3 deduplicated chips, disables pendingRule, and audits suggestion.merged
	client.ActingAs(&admin).
		From("/dictionary").
		PostJSON("/dictionary/suggestions/merge", map[string]any{
			"primary_id": activeRule.ID,
			"source_ids": []int64{pendingRule.ID},
		}).
		AssertRedirectBackWithoutErrors()

	mergedPrimary, err := model.Find[models.SuggestionDictionary](client.Context(), activeRule.ID)
	if err != nil {
		t.Fatalf("reload primary: %v", err)
	}
	if mergedPrimary.Status != models.SuggestionApproved {
		t.Fatalf("expected merged primary to stay approved, got %s", mergedPrimary.Status)
	}
	if got := len(mergedPrimary.EffectiveRawTerms()); got != 3 {
		t.Fatalf("expected 3 merged terms without duplicates, got %d: %v", got, mergedPrimary.EffectiveRawTerms())
	}

	mergedSource, err := model.Find[models.SuggestionDictionary](client.Context(), pendingRule.ID)
	if err != nil {
		t.Fatalf("reload source: %v", err)
	}
	if mergedSource.Status != models.SuggestionDisabled {
		t.Fatalf("expected merged source rule to be disabled for history, got %s", mergedSource.Status)
	}

	auditCount, err := model.Query[models.AuditLog]().
		WhereEq("action", "suggestion.merged").
		WhereEq("target_id", activeRule.ID).
		Count(client.Context())
	if err != nil || auditCount == 0 {
		t.Fatalf("expected suggestion.merged audit log entry, count=%d err=%v", auditCount, err)
	}
}

func TestDictionaryCrossVersionReuse(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)

	// Approve rule for "nilai_kontrak" even when active template does not have that column
	raw := db.NewJSON([]string{"Nilai Sewa"})
	rule := models.SuggestionDictionary{
		EntityType:      models.EntityTenant,
		SourceTerm:      "nilai_sewa",
		RawTerms:        &raw,
		TargetColumnKey: "nilai_kontrak",
		Scope:           models.SuggestionScopeColumn,
		Status:          models.SuggestionApproved,
	}
	if err := model.Create(client.Context(), &rule); err != nil {
		t.Fatalf("create rule: %v", err)
	}

	// Template v2 without nilai_kontrak -> rule is safely ignored (not deleted/disabled)
	colsV2 := []models.DataDictionaryColumn{
		{ColumnKey: "kode_tenant", DisplayLabel: "Kode Tenant"},
		{ColumnKey: "nama_tenant", DisplayLabel: "Nama Tenant"},
	}
	detV2 := actions.DetectColumns(client.Context(), models.EntityTenant, &instansi.ID, []string{"Kode Tenant", "Nilai Sewa"}, colsV2)
	for _, d := range detV2 {
		if d.Header == "Nilai Sewa" && d.ColumnKey == "nilai_kontrak" {
			t.Fatalf("expected rule for missing column to be ignored on template v2, got %+v", d)
		}
	}

	// Template v3 re-introduces nilai_kontrak -> rule is automatically reused!
	colsV3 := append(colsV2, models.DataDictionaryColumn{ColumnKey: "nilai_kontrak", DisplayLabel: "Nilai Kontrak"})
	detV3 := actions.DetectColumns(client.Context(), models.EntityTenant, &instansi.ID, []string{"Kode Tenant", "Nilai Sewa"}, colsV3)
	matched := false
	for _, d := range detV3 {
		if d.Header == "Nilai Sewa" && d.ColumnKey == "nilai_kontrak" && d.Method == actions.DetectDictionary && d.AutoApply {
			matched = true
		}
	}
	if !matched {
		t.Fatalf("expected Nilai Sewa to automatically reuse approved Kamus rule on template v3, got %+v", detV3)
	}
}

func TestSubmissionDuplicateTargetMappingBlocked(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi, func(d *models.Divisi) {
		d.InstansiID = instansi.ID
	})
	pic := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RolePicDivisi
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})

	tpl := models.DataDictionaryTemplate{
		EntityType: models.EntityTenant,
		Version:    1,
		Name:       "Templat Standar",
		IsActive:   true,
	}
	if err := model.Create(client.Context(), &tpl); err != nil {
		t.Fatalf("create template: %v", err)
	}
	col := models.DataDictionaryColumn{
		TemplateID:   tpl.ID,
		ColumnKey:    "nama_tenant",
		DisplayLabel: "Nama Tenant",
		DataType:     "string",
		SortOrder:    1,
	}
	if err := model.Create(client.Context(), &col); err != nil {
		t.Fatalf("create column: %v", err)
	}

	headers := db.NewJSON([]string{"Nama PT", "Nama Perusahaan"})
	batch := models.ImportBatch{
		InstansiID:    instansi.ID,
		DivisiID:      divisi.ID,
		UploadedBy:    pic.ID,
		EntityType:    models.EntityTenant,
		TemplateID:    tpl.ID,
		PeriodMonth:   "2026-12",
		SourceType:    "csv",
		SourceHeaders: &headers,
		Status:        models.BatchDraft,
		TotalRows:     1,
	}
	if err := model.Create(client.Context(), &batch); err != nil {
		t.Fatalf("create batch: %v", err)
	}
	row := models.SubmissionRow{
		BatchID:          batch.ID,
		RowNumber:        1,
		RawData:          db.NewJSON(map[string]any{"Nama PT": "PT A", "Nama Perusahaan": "PT B"}),
		ValidationStatus: models.RowValid,
	}
	if err := model.Create(client.Context(), &row); err != nil {
		t.Fatalf("create row: %v", err)
	}

	// Two source columns pointing to the same standard column must be blocked with validation error
	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		PutJSON(fmt.Sprintf("/submissions/%d/mapping", batch.ID), map[string]any{
			"column_mapping": map[string]string{
				"Nama PT":         "nama_tenant",
				"Nama Perusahaan": "nama_tenant",
			},
		}).
		AssertInvalid("column_mapping")

	// Choosing one column and ignoring the other must succeed
	client.ActingAs(&pic).
		From(fmt.Sprintf("/submissions/%d", batch.ID)).
		PutJSON(fmt.Sprintf("/submissions/%d/mapping", batch.ID), map[string]any{
			"column_mapping": map[string]string{
				"Nama PT": "nama_tenant",
			},
		}).
		AssertRedirectBackWithoutErrors()
}
