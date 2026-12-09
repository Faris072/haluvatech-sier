package feature_test

import (
	"fmt"
	"net/url"
	"strconv"
	"testing"

	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestNonAdminCannotAccessDivisi(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)

	picDivisi := client.Create(factories.User)
	picMaster := client.Create(factories.User.State(factories.AsPicMaster))

	for _, user := range []models.User{picDivisi, picMaster} {
		client.ActingAs(&user).Get("/divisis").AssertForbidden()
		client.ActingAs(&user).Post("/divisis", url.Values{
			"instansi_id": {strconv.FormatInt(instansi.ID, 10)},
			"code":        {"TI"},
			"name":        {"Teknologi Informasi"},
			"is_active":   {"true"},
		}).AssertForbidden()
	}
}

func TestAdminAndTICanManageDivisiWithUniqueCodePerInstansi(t *testing.T) {
	client := tests.New(t)
	instansiA := client.Create(factories.Instansi)
	instansiB := client.Create(factories.Instansi)

	admin := client.Create(factories.User.State(factories.AsAdmin))
	ti := client.Create(factories.User.State(factories.AsTI))

	for i, actor := range []models.User{admin, ti} {
		code := fmt.Sprintf("DIV-%d", i+1)
		updatedCode := fmt.Sprintf("DIV-UPD-%d", i+1)

		client.ActingAs(&actor).
			Get("/divisis").
			AssertOK().
			AssertInertia("Divisi/Index")

		client.ActingAs(&actor).
			From("/divisis").
			Post("/divisis", url.Values{
				"instansi_id": {strconv.FormatInt(instansiA.ID, 10)},
				"code":        {code},
				"name":        {"Divisi Uji"},
				"is_active":   {"true"},
			}).
			AssertRedirectBackWithoutErrors()

		created, err := model.Query[models.Divisi]().
			WhereEq("instansi_id", instansiA.ID).
			WhereEq("code", code).
			First(client.Context())
		if err != nil {
			t.Fatalf("expected created divisi %s: %v", code, err)
		}

		client.AssertDatabaseHas("audit_logs", db.Values{
			"actor_id":    actor.ID,
			"action":      "divisi.created",
			"target_type": "divisi",
			"target_id":   created.ID,
		})

		client.ActingAs(&actor).
			From("/divisis").
			Post("/divisis", url.Values{
				"instansi_id": {strconv.FormatInt(instansiA.ID, 10)},
				"code":        {code},
				"name":        {"Duplicate Divisi"},
				"is_active":   {"true"},
			}).
			AssertRedirectBackWithErrors("code")

		client.ActingAs(&actor).
			From("/divisis").
			Post("/divisis", url.Values{
				"instansi_id": {strconv.FormatInt(instansiB.ID, 10)},
				"code":        {code},
				"name":        {"Divisi Instansi B"},
				"is_active":   {"true"},
			}).
			AssertRedirectBackWithoutErrors()

		client.ActingAs(&actor).
			From("/divisis").
			Put(fmt.Sprintf("/divisis/%d", created.ID), url.Values{
				"instansi_id": {strconv.FormatInt(instansiA.ID, 10)},
				"code":        {updatedCode},
				"name":        {"Divisi Diperbarui"},
				"is_active":   {"false"},
			}).
			AssertRedirectBackWithoutErrors()

		client.AssertDatabaseHas("divisis", db.Values{
			"id":        created.ID,
			"code":      updatedCode,
			"name":      "Divisi Diperbarui",
			"is_active": false,
		})
		client.AssertDatabaseHas("audit_logs", db.Values{
			"actor_id":    actor.ID,
			"action":      "divisi.updated",
			"target_type": "divisi",
			"target_id":   created.ID,
		})

		client.ActingAs(&actor).
			From("/divisis").
			Delete(fmt.Sprintf("/divisis/%d", created.ID)).
			AssertRedirectBackWithoutErrors()

		client.AssertDatabaseMissing("divisis", db.Values{"id": created.ID})
		client.AssertDatabaseHas("audit_logs", db.Values{
			"actor_id":    actor.ID,
			"action":      "divisi.deleted",
			"target_type": "divisi",
			"target_id":   created.ID,
		})
	}
}
