package feature_test

import (
	"fmt"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestAdminReadOnlyMonitoringNo403(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi, func(d *models.Divisi) {
		d.InstansiID = instansi.ID
	})
	admin := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RoleAdmin
		u.InstansiID = &instansi.ID
	})
	picDiv := client.Create(factories.User, func(u *models.User) {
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

	batch := models.ImportBatch{
		InstansiID:  instansi.ID,
		DivisiID:    divisi.ID,
		UploadedBy:  picDiv.ID,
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

	// Admin has read-only access to monitoring routes without 403.
	client.ActingAs(&admin).
		Get("/submissions/status").
		AssertOK().
		AssertInertia("Submissions/Index")

	client.ActingAs(&admin).
		Get(fmt.Sprintf("/submissions/%d", batch.ID)).
		AssertOK().
		AssertInertia("Submissions/Show")

	client.ActingAs(&admin).
		Get("/reconciliation").
		AssertOK().
		AssertInertia("Reconciliation/Index")

	// Admin MUST remain blocked from mutating submissions or publishing reconciliation.
	row := models.SubmissionRow{
		BatchID:              batch.ID,
		RowNumber:            1,
		RawData:              db.NewJSON(map[string]any{"kode_tenant": "TNT-1"}),
		ValidationStatus:     models.RowValid,
		ReconciliationStatus: models.ReconcileApproved,
	}
	if err := model.Create(client.Context(), &row); err != nil {
		t.Fatalf("create row: %v", err)
	}

	client.ActingAs(&admin).
		Post(fmt.Sprintf("/submissions/%d/submit", batch.ID), nil).
		AssertForbidden()

	client.ActingAs(&admin).
		Post(fmt.Sprintf("/reconciliation/rows/%d/publish", row.ID), nil).
		AssertForbidden()
}

func TestDraftBatchesExcludedFromReconciliation(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi, func(d *models.Divisi) {
		d.InstansiID = instansi.ID
	})
	tiUser := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RoleTI
		u.InstansiID = &instansi.ID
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

	draftBatch := models.ImportBatch{
		InstansiID:  instansi.ID,
		DivisiID:    divisi.ID,
		UploadedBy:  tiUser.ID,
		EntityType:  models.EntityTenant,
		TemplateID:  tpl.ID,
		PeriodMonth: "2026-12",
		SourceType:  "csv",
		Status:      models.BatchDraft,
		TotalRows:   2,
	}
	if err := model.Create(client.Context(), &draftBatch); err != nil {
		t.Fatalf("create draft batch: %v", err)
	}

	submittedBatch := models.ImportBatch{
		InstansiID:  instansi.ID,
		DivisiID:    divisi.ID,
		UploadedBy:  tiUser.ID,
		EntityType:  models.EntityTenant,
		TemplateID:  tpl.ID,
		PeriodMonth: "2026-12",
		SourceType:  "csv",
		Status:      models.BatchSubmitted,
		TotalRows:   3,
	}
	if err := model.Create(client.Context(), &submittedBatch); err != nil {
		t.Fatalf("create submitted batch: %v", err)
	}

	// Verify reconciliation response renders cleanly and does not include draft batch in props.
	resp := client.ActingAs(&tiUser).
		Get("/reconciliation").
		AssertOK().
		AssertInertia("Reconciliation/Index")

	body := resp.Body
	if contains := fmt.Sprintf(`"id":%d`, draftBatch.ID); body != "" {
		// Ensure submittedBatch is present and draftBatch status "draft" is not listed as a reconciliation batch.
		if !containsSubstring(body, fmt.Sprintf(`"id":%d`, submittedBatch.ID)) {
			t.Fatalf("expected submitted batch #%d to appear in reconciliation response", submittedBatch.ID)
		}
		if containsSubstring(body, contains) && containsSubstring(body, `"status":"draft"`) {
			t.Fatalf("expected draft batch #%d to be excluded from reconciliation batches", draftBatch.ID)
		}
	}
}

func TestKamusDataApprovalAuthorizationAndAudit(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi, func(d *models.Divisi) {
		d.InstansiID = instansi.ID
	})
	admin := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RoleAdmin
		u.InstansiID = &instansi.ID
	})
	picDiv := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RolePicDivisi
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})
	picMaster := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RolePicMaster
		u.InstansiID = &instansi.ID
	})

	sug := models.SuggestionDictionary{
		EntityType:      models.EntityTenant,
		Scope:           "column",
		SourceTerm:      "Nama PT",
		TargetColumnKey: "nama_tenant",
		InstansiID:      &instansi.ID,
		Status:          models.SuggestionPending,
	}
	if err := model.Create(client.Context(), &sug); err != nil {
		t.Fatalf("create suggestion: %v", err)
	}

	// PIC Divisi & PIC Master are forbidden from approving suggestions.
	client.ActingAs(&picDiv).
		PostJSON(fmt.Sprintf("/dictionary/suggestions/%d/approve", sug.ID), map[string]any{
			"status": models.SuggestionApproved,
		}).
		AssertForbidden()

	client.ActingAs(&picMaster).
		PostJSON(fmt.Sprintf("/dictionary/suggestions/%d/approve", sug.ID), map[string]any{
			"status": models.SuggestionApproved,
		}).
		AssertForbidden()

	// Admin can approve, reject, and disable with distinct audit actions.
	for _, tc := range []struct {
		status string
		action string
	}{
		{models.SuggestionApproved, "suggestion.approved"},
		{models.SuggestionRejected, "suggestion.rejected"},
		{models.SuggestionDisabled, "suggestion.disabled"},
	} {
		client.ActingAs(&admin).
			From("/dictionary").
			PostJSON(fmt.Sprintf("/dictionary/suggestions/%d/approve", sug.ID), map[string]any{
				"status": tc.status,
			}).
			AssertRedirectBackWithoutErrors()

		client.AssertDatabaseHas("suggestion_dictionary", db.Values{
			"id":     sug.ID,
			"status": tc.status,
		})
		client.AssertDatabaseHas("audit_logs", db.Values{
			"action":    tc.action,
			"target_id": sug.ID,
		})
	}
}

func TestIndividualAndBulkRemindersWithDedup(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divA := client.Create(factories.Divisi, func(d *models.Divisi) {
		d.InstansiID = instansi.ID
		d.Code = "KEU"
		d.Name = "Keuangan"
	})
	divB := client.Create(factories.Divisi, func(d *models.Divisi) {
		d.InstansiID = instansi.ID
		d.Code = "OPR"
		d.Name = "Operasional"
	})
	admin := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RoleAdmin
		u.InstansiID = &instansi.ID
	})

	// Individual reminder for divA.
	client.ActingAs(&admin).
		From("/dashboard").
		PostJSON("/recap/remind", map[string]any{
			"period_month": "2026-12",
			"divisi_id":    divA.ID,
			"reason":       "Mohon kirim sebelum penutupan laporan.",
		}).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("period_reminders", db.Values{
		"divisi_id":    divA.ID,
		"period_month": "2026-12",
	})
	client.AssertDatabaseHas("audit_logs", db.Values{
		"action": "recap.send_reminders",
	})

	// Bulk reminder for [divA, divB]: divA should deduplicate, divB should be created.
	client.ActingAs(&admin).
		From("/recap").
		PostJSON("/recap/remind", map[string]any{
			"period_month": "2026-12",
			"divisi_ids":   []int64{divA.ID, divB.ID},
		}).
		AssertRedirectBackWithoutErrors()

	countA, err := model.Query[models.PeriodReminder]().
		WhereEq("divisi_id", divA.ID).
		WhereEq("period_month", "2026-12").
		Count(client.Context())
	if err != nil {
		t.Fatalf("count reminders divA: %v", err)
	}
	if countA != 1 {
		t.Fatalf("expected deduplicated 1 reminder for divA, got %d", countA)
	}

	countB, err := model.Query[models.PeriodReminder]().
		WhereEq("divisi_id", divB.ID).
		WhereEq("period_month", "2026-12").
		Count(client.Context())
	if err != nil {
		t.Fatalf("count reminders divB: %v", err)
	}
	if countB != 1 {
		t.Fatalf("expected 1 reminder for divB, got %d", countB)
	}
}

func TestCannotActivateEmptyTemplate(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	admin := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RoleAdmin
		u.InstansiID = &instansi.ID
	})

	emptyTpl := models.DataDictionaryTemplate{
		EntityType: models.EntityTenant,
		Version:    1,
		Name:       "Templat Kosong",
		IsActive:   false,
	}
	if err := model.Create(client.Context(), &emptyTpl); err != nil {
		t.Fatalf("create empty template: %v", err)
	}

	client.ActingAs(&admin).
		From("/templates").
		Post(fmt.Sprintf("/templates/%d/activate", emptyTpl.ID), nil).
		AssertInvalid("template")

	client.AssertDatabaseHas("data_dictionary_templates", db.Values{
		"id":        emptyTpl.ID,
		"is_active": false,
	})
}

func containsSubstring(haystack, needle string) bool {
	if len(needle) == 0 {
		return true
	}
	for i := 0; i+len(needle) <= len(haystack); i++ {
		if haystack[i:i+len(needle)] == needle {
			return true
		}
	}
	return false
}
