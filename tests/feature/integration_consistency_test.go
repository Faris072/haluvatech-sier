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

func TestSuggestRowValuesOnlyUsesApprovedAndColumnScoped(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi, func(d *models.Divisi) {
		d.InstansiID = instansi.ID
	})
	uploader := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RolePicDivisi
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})

	tpl := models.DataDictionaryTemplate{
		EntityType: models.EntityTenant,
		Version:    1,
		Name:       "Templat Tenant",
		IsActive:   true,
	}
	if err := model.Create(client.Context(), &tpl); err != nil {
		t.Fatalf("create template: %v", err)
	}

	// Unapproved (ai_suggested & pending) value rules must NOT be applied.
	unapprovedTerms := db.NewJSON([]string{"Kab. Sidoarjo"})
	unapprovedRule := models.SuggestionDictionary{
		EntityType:      models.EntityTenant,
		Scope:           models.SuggestionScopeValue,
		SourceTerm:      "Kabupaten Sidoarjo",
		RawTerms:        &unapprovedTerms,
		TargetColumnKey: "kabupaten_kota",
		InstansiID:      nil,
		Status:          models.SuggestionAISuggested,
	}
	if err := model.Create(client.Context(), &unapprovedRule); err != nil {
		t.Fatalf("create unapproved rule: %v", err)
	}

	// Global approved value rule: Kab. Malang -> Kabupaten Malang on kabupaten_kota
	globalTerms := db.NewJSON([]string{"Kab. Malang", "Kab Malang"})
	globalRule := models.SuggestionDictionary{
		EntityType:      models.EntityTenant,
		Scope:           models.SuggestionScopeValue,
		SourceTerm:      "Kabupaten Malang",
		RawTerms:        &globalTerms,
		TargetColumnKey: "kabupaten_kota",
		InstansiID:      nil,
		Status:          models.SuggestionApproved,
	}
	if err := model.Create(client.Context(), &globalRule); err != nil {
		t.Fatalf("create global rule: %v", err)
	}

	// Instansi-specific approved rule overrides global deterministically for "Jatim"
	globalProvTerms := db.NewJSON([]string{"Jatim"})
	globalProvRule := models.SuggestionDictionary{
		EntityType:      models.EntityTenant,
		Scope:           models.SuggestionScopeValue,
		SourceTerm:      "Jawa Timur (Global)",
		RawTerms:        &globalProvTerms,
		TargetColumnKey: "provinsi",
		InstansiID:      nil,
		Status:          models.SuggestionApproved,
	}
	if err := model.Create(client.Context(), &globalProvRule); err != nil {
		t.Fatalf("create global prov rule: %v", err)
	}
	instProvTerms := db.NewJSON([]string{"Jatim"})
	instProvRule := models.SuggestionDictionary{
		EntityType:      models.EntityTenant,
		Scope:           models.SuggestionScopeValue,
		SourceTerm:      "Jawa Timur",
		RawTerms:        &instProvTerms,
		TargetColumnKey: "provinsi",
		InstansiID:      &instansi.ID,
		Status:          models.SuggestionApproved,
	}
	if err := model.Create(client.Context(), &instProvRule); err != nil {
		t.Fatalf("create inst prov rule: %v", err)
	}

	batch := models.ImportBatch{
		InstansiID:  instansi.ID,
		DivisiID:    divisi.ID,
		UploadedBy:  uploader.ID,
		EntityType:  models.EntityTenant,
		TemplateID:  tpl.ID,
		PeriodMonth: "2026-12",
		SourceType:  "csv",
		Status:      models.BatchDraft,
		TotalRows:   1,
	}
	if err := model.Create(client.Context(), &batch); err != nil {
		t.Fatalf("create batch: %v", err)
	}

	norm := db.NewJSON(map[string]any{
		"kabupaten_kota": "Kab. Malang",
		"catatan":        "Kab. Malang", // different column — must NOT be affected
		"kota_lain":      "Kab. Sidoarjo",
		"provinsi":       "Jatim",
	})
	row := models.SubmissionRow{
		BatchID:              batch.ID,
		RowNumber:            1,
		RawData:              norm,
		NormalizedData:       &norm,
		ValidationStatus:     models.RowValid,
		ReconciliationStatus: models.ReconcilePending,
	}
	if err := model.Create(client.Context(), &row); err != nil {
		t.Fatalf("create row: %v", err)
	}

	if err := actions.SuggestRowValues(client.Context(), &batch); err != nil {
		t.Fatalf("SuggestRowValues: %v", err)
	}

	updated, err := model.Query[models.SubmissionRow]().WhereEq("id", row.ID).First(client.Context())
	if err != nil {
		t.Fatalf("reload row: %v", err)
	}
	if updated.SuggestedData == nil {
		t.Fatalf("expected SuggestedData to be populated")
	}
	sug := updated.SuggestedData.V
	if sug["kabupaten_kota"] != "Kabupaten Malang" {
		t.Fatalf("expected kabupaten_kota -> Kabupaten Malang, got %q", sug["kabupaten_kota"])
	}
	if _, leaked := sug["catatan"]; leaked {
		t.Fatalf("expected catatan NOT to be affected by kabupaten_kota value rule, got %+v", sug)
	}
	if _, leaked := sug["kota_lain"]; leaked {
		t.Fatalf("expected unapproved ai_suggested rule NOT to be applied, got %+v", sug)
	}
	if sug["provinsi"] != "Jawa Timur" {
		t.Fatalf("expected instansi-specific rule to override global (Jawa Timur), got %q", sug["provinsi"])
	}

	// Ensure value-scope rule does NOT leak into column-header detection.
	cols := []models.DataDictionaryColumn{
		{ColumnKey: "kabupaten_kota", DisplayLabel: "Kabupaten/Kota"},
	}
	detections := actions.DetectColumns(client.Context(), models.EntityTenant, &instansi.ID, []string{"Kab. Malang"}, cols)
	if len(detections) == 1 && detections[0].Method == actions.DetectDictionary {
		t.Fatalf("value-scope rule must never match column headers via DetectColumns")
	}
}

func TestDictionaryBackendConflictGuardAndAtomicReplace(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	admin := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RoleAdmin
		u.InstansiID = &instansi.ID
	})

	existingTerms := db.NewJSON([]string{"Kab. Malang"})
	existing := models.SuggestionDictionary{
		EntityType:      models.EntityTenant,
		Scope:           models.SuggestionScopeValue,
		SourceTerm:      "Kabupaten Malang",
		RawTerms:        &existingTerms,
		TargetColumnKey: "kabupaten_kota",
		InstansiID:      &instansi.ID,
		Status:          models.SuggestionApproved,
	}
	if err := model.Create(client.Context(), &existing); err != nil {
		t.Fatalf("create existing rule: %v", err)
	}

	// Creating a conflicting approved rule without replace_conflicts must fail with validation error "conflict".
	client.ActingAs(&admin).
		From("/dictionary").
		PostJSON("/dictionary/suggestions", map[string]any{
			"entity_type":       models.EntityTenant,
			"scope":             models.SuggestionScopeValue,
			"source_term":       "Kota Malang",
			"raw_terms":         []string{"Kab. Malang"},
			"target_column_key": "kabupaten_kota",
			"instansi_id":       instansi.ID,
			"status":            models.SuggestionApproved,
		}).
		AssertInvalid("conflict")

	// Create as pending, then approve with replace_conflicts: true -> old rule disabled & audited, new rule approved.
	pendingTerms := db.NewJSON([]string{"Kab. Malang"})
	pendingRule := models.SuggestionDictionary{
		EntityType:      models.EntityTenant,
		Scope:           models.SuggestionScopeValue,
		SourceTerm:      "Kota Malang",
		RawTerms:        &pendingTerms,
		TargetColumnKey: "kabupaten_kota",
		InstansiID:      &instansi.ID,
		Status:          models.SuggestionPending,
	}
	if err := model.Create(client.Context(), &pendingRule); err != nil {
		t.Fatalf("create pending rule: %v", err)
	}

	// Approving without replace_conflicts is rejected.
	client.ActingAs(&admin).
		From("/dictionary").
		PostJSON(fmt.Sprintf("/dictionary/suggestions/%d/approve", pendingRule.ID), map[string]any{
			"status": models.SuggestionApproved,
		}).
		AssertInvalid("conflict")

	// Approving WITH replace_conflicts: true atomically disables old rule and activates new rule.
	client.ActingAs(&admin).
		From("/dictionary").
		PostJSON(fmt.Sprintf("/dictionary/suggestions/%d/approve", pendingRule.ID), map[string]any{
			"status":            models.SuggestionApproved,
			"replace_conflicts": true,
		}).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("suggestion_dictionary", db.Values{
		"id":     existing.ID,
		"status": models.SuggestionDisabled,
	})
	client.AssertDatabaseHas("suggestion_dictionary", db.Values{
		"id":     pendingRule.ID,
		"status": models.SuggestionApproved,
	})
	client.AssertDatabaseHas("audit_logs", db.Values{
		"action":    "suggestion.disabled",
		"target_id": existing.ID,
	})
}

func TestAdminInstansiScopingOnReminders(t *testing.T) {
	client := tests.New(t)
	instansiA := client.Create(factories.Instansi)
	instansiB := client.Create(factories.Instansi)
	divB := client.Create(factories.Divisi, func(d *models.Divisi) {
		d.InstansiID = instansiB.ID
		d.Code = "DIVB"
		d.Name = "Divisi Instansi B"
	})
	adminA := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RoleAdmin
		u.InstansiID = &instansiA.ID
	})
	tiUser := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RoleTI
		u.InstansiID = &instansiA.ID
	})

	// Admin scoped to instansiA MUST be forbidden from sending reminder to divB (instansiB).
	client.ActingAs(&adminA).
		PostJSON("/recap/remind", map[string]any{
			"period_month": "2026-12",
			"divisi_id":    divB.ID,
		}).
		AssertForbidden()

	// Superadmin TI CAN send reminder to divB across instansi.
	client.ActingAs(&tiUser).
		From("/recap").
		PostJSON("/recap/remind", map[string]any{
			"period_month": "2026-12",
			"divisi_id":    divB.ID,
		}).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("period_reminders", db.Values{
		"divisi_id":    divB.ID,
		"period_month": "2026-12",
	})
}

func TestEndToEndColumnCorrectionProposalToAdminApprovalFlow(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	admin := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RoleAdmin
		u.InstansiID = &instansi.ID
	})

	cols := []models.DataDictionaryColumn{
		{ColumnKey: "nama_tenant", DisplayLabel: "Nama Tenant"},
	}

	// Step 1: Pending proposal created (as done by PR #22 when PIC Divisi confirms mapping).
	raw := db.NewJSON([]string{"Nama Penyewa Utama"})
	proposal := models.SuggestionDictionary{
		EntityType:      models.EntityTenant,
		Scope:           models.SuggestionScopeColumn,
		SourceTerm:      "nama penyewa utama",
		RawTerms:        &raw,
		TargetColumnKey: "nama_tenant",
		InstansiID:      &instansi.ID,
		Status:          models.SuggestionPending,
	}
	if err := model.Create(client.Context(), &proposal); err != nil {
		t.Fatalf("create pending proposal: %v", err)
	}

	// Step 2: Before Admin approval, DetectColumns must NOT auto-apply from Kamus.
	before := actions.DetectColumns(client.Context(), models.EntityTenant, &instansi.ID, []string{"Nama Penyewa Utama"}, cols)
	if len(before) != 1 || before[0].Method == actions.DetectDictionary || before[0].AutoApply {
		t.Fatalf("expected pending rule NOT to auto-apply before approval, got %+v", before)
	}

	// Step 3: Admin approves proposal.
	client.ActingAs(&admin).
		From("/dictionary").
		PostJSON(fmt.Sprintf("/dictionary/suggestions/%d/approve", proposal.ID), map[string]any{
			"status": models.SuggestionApproved,
		}).
		AssertRedirectBackWithoutErrors()

	// Step 4: After Admin approval, DetectColumns immediately resolves from Kamus with AutoApply=true.
	after := actions.DetectColumns(client.Context(), models.EntityTenant, &instansi.ID, []string{"Nama Penyewa Utama"}, cols)
	if len(after) != 1 || after[0].Method != actions.DetectDictionary || !after[0].AutoApply || after[0].ColumnKey != "nama_tenant" {
		t.Fatalf("expected approved rule to auto-apply via DetectDictionary -> nama_tenant, got %+v", after)
	}
}
