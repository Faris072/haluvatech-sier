package feature_test

import (
	"fmt"
	"net/url"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestFase4TemplateUpdateAndDestroyGuards(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	admin := client.Create(factories.User.State(factories.AsAdmin), func(u *models.User) {
		u.InstansiID = &instansi.ID
	})

	tpl := models.DataDictionaryTemplate{
		EntityType: "kontrak",
		Version:    1,
		Name:       "Template Kontrak v1",
		InstansiID: &instansi.ID,
		IsActive:   false,
	}
	if err := model.Create(client.Context(), &tpl); err != nil {
		t.Fatalf("create template: %v", err)
	}

	client.ActingAs(&admin).
		From("/templates").
		Put(fmt.Sprintf("/templates/%d", tpl.ID), url.Values{
			"entity_type": {"kontrak"},
			"name":        {"Template Kontrak Revisi"},
			"instansi_id": {fmt.Sprintf("%d", instansi.ID)},
		}).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("data_dictionary_templates", db.Values{
		"id":   tpl.ID,
		"name": "Template Kontrak Revisi",
	})

	// Activate -> cannot delete active template (422).
	if err := model.Update(client.Context(), &tpl, db.Values{"is_active": true}); err != nil {
		t.Fatalf("activate template: %v", err)
	}
	client.ActingAs(&admin).
		From("/templates").
		Delete(fmt.Sprintf("/templates/%d", tpl.ID)).
		AssertInvalid("template")

	// Deactivate -> can delete unused inactive template.
	if err := model.Update(client.Context(), &tpl, db.Values{"is_active": false}); err != nil {
		t.Fatalf("deactivate template: %v", err)
	}
	client.ActingAs(&admin).
		From("/templates").
		Delete(fmt.Sprintf("/templates/%d", tpl.ID)).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseMissing("data_dictionary_templates", db.Values{"id": tpl.ID})
}

func TestFase4DictionaryCategoryCreateAndActiveTemplateGuard(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	admin := client.Create(factories.User.State(factories.AsAdmin), func(u *models.User) {
		u.InstansiID = &instansi.ID
	})
	seedTenantTemplate(t, client, &instansi.ID)

	// Create category for active column key 'kode_tenant' -> delete must return 422.
	client.ActingAs(&admin).
		From("/dictionary").
		Post("/dictionary/categories", url.Values{
			"column_key":    {"kode_tenant"},
			"display_label": {"Kode Tenant"},
		}).
		AssertRedirectBackWithoutErrors()

	usedCat, err := model.Query[models.DictionaryCategory]().WhereEq("column_key", "kode_tenant").First(client.Context())
	if err != nil {
		t.Fatalf("find used category: %v", err)
	}
	client.ActingAs(&admin).
		From("/dictionary").
		Delete(fmt.Sprintf("/dictionary/categories/%d", usedCat.ID)).
		AssertInvalid("category")

	// Create unused category -> delete succeeds.
	client.ActingAs(&admin).
		From("/dictionary").
		Post("/dictionary/categories", url.Values{
			"column_key":    {"kolom_bebas"},
			"display_label": {"Kolom Bebas"},
		}).
		AssertRedirectBackWithoutErrors()

	freeCat, err := model.Query[models.DictionaryCategory]().WhereEq("column_key", "kolom_bebas").First(client.Context())
	if err != nil {
		t.Fatalf("find free category: %v", err)
	}
	client.ActingAs(&admin).
		From("/dictionary").
		Delete(fmt.Sprintf("/dictionary/categories/%d", freeCat.ID)).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseMissing("dictionary_categories", db.Values{"id": freeCat.ID})
}

func TestFase4DownloadTemplateManualMultiRowAndStatusView(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))
	picDivisi := client.Create(factories.User, func(u *models.User) {
		u.Role = models.RolePicDivisi
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
	})
	tpl := seedTenantTemplate(t, client, &instansi.ID)

	client.ActingAs(&picDivisi).
		Get(fmt.Sprintf("/submissions/templates/%d/download?format=csv", tpl.ID)).
		AssertOK().
		AssertSee("kode_tenant")

	client.ActingAs(&picDivisi).
		Get(fmt.Sprintf("/submissions/templates/%d/download?format=xlsx", tpl.ID)).
		AssertOK()

	client.ActingAs(&picDivisi).
		Get("/submissions/status").
		AssertOK().
		AssertInertia("Submissions/Index").
		AssertProp("view", "status")

	client.ActingAs(&picDivisi).
		PostJSON("/submissions/manual", map[string]any{
			"entity_type":  models.EntityTenant,
			"period_month": "2026-12",
			"rows": []map[string]any{
				{
					"kode_tenant":        "TNT-M1",
					"nama_tenant":        "PT Manual Satu",
					"luas_m2":            "150",
					"status_operasional": "aktif",
				},
				{
					"kode_tenant":        "TNT-M2",
					"nama_tenant":        "PT Manual Dua",
					"luas_m2":            "250",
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
		t.Fatalf("find created batch: %v", err)
	}
	if batch.TotalRows != 2 {
		t.Fatalf("expected 2 rows in multi-row manual batch, got %d", batch.TotalRows)
	}
}
