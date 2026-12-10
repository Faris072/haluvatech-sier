package feature_test

import (
	"fmt"
	"net/url"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/actions"
	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestTemplatesSplitAndDynamicEntityTypes(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	admin := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RoleAdmin
		u.InstansiID = &instansi.ID
	})

	client.ActingAs(&admin).
		Get("/templates").
		AssertOK().
		AssertInertia("Templates/Index")

	client.ActingAs(&admin).
		From("/templates").
		Post("/templates", url.Values{
			"entity_type": {"kontrak"},
			"name":        {"Standar Kontrak v1"},
			"instansi_id": {fmt.Sprintf("%d", instansi.ID)},
		}).
		AssertRedirectBackWithoutErrors()

	tpl, err := model.Query[models.DataDictionaryTemplate]().
		WhereEq("entity_type", "kontrak").
		WhereEq("instansi_id", instansi.ID).
		First(client.Context())
	if err != nil {
		t.Fatalf("find created template: %v", err)
	}

	client.ActingAs(&admin).
		From("/templates").
		Post(fmt.Sprintf("/templates/%d/columns", tpl.ID), url.Values{
			"column_key":    {"nomor_kontrak"},
			"display_label": {"Nomor Kontrak"},
			"data_type":     {models.ColumnTypeString},
			"is_required":   {"true"},
			"is_unique_key": {"true"},
			"sort_order":    {"1"},
		}).
		AssertRedirectBackWithoutErrors()

	client.ActingAs(&admin).
		From("/templates").
		Post(fmt.Sprintf("/templates/%d/activate", tpl.ID), nil).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("data_dictionary_templates", db.Values{
		"id":        tpl.ID,
		"is_active": true,
	})

	client.ActingAs(&admin).
		Get("/master-data").
		AssertOK().
		AssertInertia("MasterData/Index")
}

func TestDictionaryMultiRawTermsCaseInsensitiveAndAdminEdit(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	admin := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RoleAdmin
		u.InstansiID = &instansi.ID
	})

	client.ActingAs(&admin).
		From("/dictionary").
		PostJSON("/dictionary/suggestions", map[string]any{
			"entity_type":       models.EntityTenant,
			"raw_terms":         []string{"Nama Perusahaan", "PT / CV", "tenant_name"},
			"target_column_key": "nama_tenant",
			"instansi_id":       instansi.ID,
			"status":            models.SuggestionApproved,
		}).
		AssertRedirectBackWithoutErrors()

	sug, err := model.Query[models.SuggestionDictionary]().
		WhereEq("entity_type", models.EntityTenant).
		WhereEq("target_column_key", "nama_tenant").
		First(client.Context())
	if err != nil {
		t.Fatalf("find suggestion: %v", err)
	}

	cols := []models.DataDictionaryColumn{
		{ColumnKey: "nama_tenant", DisplayLabel: "Nama Tenant"},
		{ColumnKey: "kode_tenant", DisplayLabel: "Kode Tenant"},
	}

	mapping := actions.SuggestColumnMapping(
		client.Context(),
		models.EntityTenant,
		&instansi.ID,
		[]string{"NAMA PERUSAHAAN", "pt / cv", "TENANT_NAME"},
		cols,
	)
	for _, header := range []string{"NAMA PERUSAHAAN", "pt / cv", "TENANT_NAME"} {
		if mapping[header] != "nama_tenant" {
			t.Fatalf("expected %q -> nama_tenant, got %q", header, mapping[header])
		}
	}

	// Admin Edit updates raw_terms, target_column_key, and status.
	client.ActingAs(&admin).
		From("/dictionary").
		PutJSON(fmt.Sprintf("/dictionary/suggestions/%d", sug.ID), map[string]any{
			"entity_type":       models.EntityTenant,
			"raw_terms":         []string{"Kode Penyewa", "ID_TENANT"},
			"target_column_key": "kode_tenant",
			"instansi_id":       instansi.ID,
			"status":            models.SuggestionApproved,
		}).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("suggestion_dictionary", db.Values{
		"id":                sug.ID,
		"target_column_key": "kode_tenant",
		"status":            models.SuggestionApproved,
	})

	updatedMapping := actions.SuggestColumnMapping(
		client.Context(),
		models.EntityTenant,
		&instansi.ID,
		[]string{"KODE PENYEWA", "id_tenant"},
		cols,
	)
	if updatedMapping["KODE PENYEWA"] != "kode_tenant" || updatedMapping["id_tenant"] != "kode_tenant" {
		t.Fatalf("expected updated raw_terms to map to kode_tenant, got %+v", updatedMapping)
	}

	// Verify all 4 statuses can be set and non-approved statuses do not auto-map.
	for _, st := range []string{
		models.SuggestionAISuggested,
		models.SuggestionAmbiguous,
		models.SuggestionDisabled,
		models.SuggestionApproved,
	} {
		client.ActingAs(&admin).
			From("/dictionary").
			Post(fmt.Sprintf("/dictionary/suggestions/%d/approve", sug.ID), url.Values{
				"status": {st},
			}).
			AssertRedirectBackWithoutErrors()

		client.AssertDatabaseHas("suggestion_dictionary", db.Values{
			"id":     sug.ID,
			"status": st,
		})

		checkMap := actions.SuggestColumnMapping(
			client.Context(),
			models.EntityTenant,
			&instansi.ID,
			[]string{"KODE PENYEWA"},
			cols,
		)
		if st == models.SuggestionApproved && checkMap["KODE PENYEWA"] != "kode_tenant" {
			t.Fatalf("expected approved suggestion to map, got %+v", checkMap)
		}
		if st != models.SuggestionApproved && checkMap["KODE PENYEWA"] != "" {
			t.Fatalf("expected status %q not to auto-map, got %+v", st, checkMap)
		}
	}
}
