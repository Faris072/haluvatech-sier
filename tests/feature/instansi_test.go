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

func TestNonAdminCannotAccessInstansi(t *testing.T) {
	client := tests.New(t)

	picDivisi := client.Create(factories.User)
	picMaster := client.Create(factories.User.State(factories.AsPicMaster))

	for _, user := range []models.User{picDivisi, picMaster} {
		client.ActingAs(&user).Get("/instansis").AssertForbidden()
		client.ActingAs(&user).Post("/instansis", url.Values{
			"code":      {"TEST"},
			"name":      {"Test Instansi"},
			"is_active": {"true"},
		}).AssertForbidden()
	}
}

func TestAdminAndTICanManageInstansiAndRecordAuditLog(t *testing.T) {
	client := tests.New(t)

	admin := client.Create(factories.User.State(factories.AsAdmin))
	ti := client.Create(factories.User.State(factories.AsTI))

	for i, actor := range []models.User{admin, ti} {
		code := fmt.Sprintf("INS-%d", i+1)
		updatedCode := fmt.Sprintf("INS-UPD-%d", i+1)

		client.ActingAs(&actor).
			Get("/instansis").
			AssertOK().
			AssertInertia("Instansi/Index")

		client.ActingAs(&actor).
			From("/instansis").
			Post("/instansis", url.Values{
				"code":      {code},
				"name":      {"Instansi Uji"},
				"is_active": {"true"},
			}).
			AssertRedirectBackWithoutErrors()

		created, err := model.Query[models.Instansi]().WhereEq("code", code).First(client.Context())
		if err != nil {
			t.Fatalf("expected created instansi %s: %v", code, err)
		}

		client.AssertDatabaseHas("audit_logs", db.Values{
			"actor_id":    actor.ID,
			"action":      "instansi.created",
			"target_type": "instansi",
			"target_id":   created.ID,
		})

		client.ActingAs(&actor).
			From("/instansis").
			Post("/instansis", url.Values{
				"code":      {code},
				"name":      {"Duplicate Code"},
				"is_active": {"true"},
			}).
			AssertRedirectBackWithErrors("code")

		client.ActingAs(&actor).
			From("/instansis").
			Put(fmt.Sprintf("/instansis/%d", created.ID), url.Values{
				"code":      {updatedCode},
				"name":      {"Instansi Diperbarui"},
				"is_active": {"false"},
			}).
			AssertRedirectBackWithoutErrors()

		client.AssertDatabaseHas("instansis", db.Values{
			"id":        created.ID,
			"code":      updatedCode,
			"name":      "Instansi Diperbarui",
			"is_active": false,
		})
		client.AssertDatabaseHas("audit_logs", db.Values{
			"actor_id":    actor.ID,
			"action":      "instansi.updated",
			"target_type": "instansi",
			"target_id":   created.ID,
		})

		client.ActingAs(&actor).
			From("/instansis").
			Delete(fmt.Sprintf("/instansis/%d", created.ID)).
			AssertRedirectBackWithoutErrors()

		client.AssertDatabaseMissing("instansis", db.Values{"id": created.ID})
		client.AssertDatabaseHas("audit_logs", db.Values{
			"actor_id":    actor.ID,
			"action":      "instansi.deleted",
			"target_type": "instansi",
			"target_id":   created.ID,
		})
	}
}
