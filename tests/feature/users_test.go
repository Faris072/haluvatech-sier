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

func TestNonAdminCannotAccessUsers(t *testing.T) {
	client := tests.New(t)

	picDivisi := client.Create(factories.User)
	picMaster := client.Create(factories.User.State(factories.AsPicMaster))

	for _, user := range []models.User{picDivisi, picMaster} {
		client.ActingAs(&user).Get("/users").AssertForbidden()
		client.ActingAs(&user).Post("/users", url.Values{
			"name":      {"Test"},
			"email":     {"test@sier.test"},
			"password":  {"password123"},
			"role":      {"pic_divisi"},
			"is_active": {"true"},
		}).AssertForbidden()
	}
}

func TestUsersIndexNeverExposesPasswordInInertiaProps(t *testing.T) {
	client := tests.New(t)
	ti := client.Create(factories.User.State(factories.AsTI))
	_ = client.Create(factories.User)

	client.ActingAs(&ti).
		Get("/users").
		AssertOK().
		AssertInertia("Users/Index").
		AssertPropMissing("users.data.0.password").
		AssertPropMissing("auth.user.password")
}

func TestAdminAndTICanCreateUpdateAndDeactivateUsers(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi, func(i *models.Instansi) {
		i.Code = "SIER"
		i.IsActive = true
	})
	divisi := client.Create(factories.Divisi.For("instansi", instansi))

	admin := client.Create(factories.User.State(factories.AsAdmin))
	ti := client.Create(factories.User.State(factories.AsTI))

	for i, actor := range []models.User{admin, ti} {
		email := fmt.Sprintf("managed-%d@sier.test", i+1)

		client.ActingAs(&actor).
			From("/users").
			Post("/users", url.Values{
				"name":               {"Pengguna Baru"},
				"email":              {email},
				"password":           {"password123"},
				"role":               {string(models.RolePicDivisi)},
				"instansi_id":        {strconv.FormatInt(instansi.ID, 10)},
				"divisi_id":          {strconv.FormatInt(divisi.ID, 10)},
				"can_view_sensitive": {"false"},
				"is_active":          {"true"},
			}).
			AssertRedirectBackWithoutErrors()

		created, err := model.Query[models.User]().WhereEq("email", email).First(client.Context())
		if err != nil {
			t.Fatalf("expected created user %s: %v", email, err)
		}

		client.AssertDatabaseHas("audit_logs", db.Values{
			"actor_id":    actor.ID,
			"action":      "user.created",
			"target_type": "user",
			"target_id":   created.ID,
		})

		client.ActingAs(&actor).
			From("/users").
			Put(fmt.Sprintf("/users/%d", created.ID), url.Values{
				"name":               {"Pengguna Diperbarui"},
				"email":              {email},
				"role":               {string(models.RolePicMaster)},
				"instansi_id":        {strconv.FormatInt(instansi.ID, 10)},
				"divisi_id":          {strconv.FormatInt(divisi.ID, 10)},
				"can_view_sensitive": {"true"},
				"is_active":          {"true"},
			}).
			AssertRedirectBackWithoutErrors()

		client.AssertDatabaseHas("users", db.Values{
			"id":                 created.ID,
			"name":               "Pengguna Diperbarui",
			"role":               string(models.RolePicMaster),
			"can_view_sensitive": true,
		})
		client.AssertDatabaseHas("audit_logs", db.Values{
			"actor_id":    actor.ID,
			"action":      "user.updated",
			"target_type": "user",
			"target_id":   created.ID,
		})

		client.ActingAs(&actor).
			From("/users").
			Delete(fmt.Sprintf("/users/%d", created.ID)).
			AssertRedirectBackWithoutErrors()

		client.AssertDatabaseHas("users", db.Values{
			"id":        created.ID,
			"is_active": false,
		})
		client.AssertDatabaseHas("audit_logs", db.Values{
			"actor_id":    actor.ID,
			"action":      "user.deactivated",
			"target_type": "user",
			"target_id":   created.ID,
		})
	}
}

func TestAdminCannotCreateOrModifyTIUser(t *testing.T) {
	client := tests.New(t)
	admin := client.Create(factories.User.State(factories.AsAdmin))
	tiUser := client.Create(factories.User.State(factories.AsTI))
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))

	client.ActingAs(&admin).
		Post("/users", url.Values{
			"name":      {"TI Baru"},
			"email":     {"ti-baru@sier.test"},
			"password":  {"password123"},
			"role":      {string(models.RoleTI)},
			"divisi_id": {strconv.FormatInt(divisi.ID, 10)},
			"is_active": {"true"},
		}).
		AssertForbidden()

	client.ActingAs(&admin).
		Put(fmt.Sprintf("/users/%d", tiUser.ID), url.Values{
			"name":      {"Ubah TI"},
			"email":     {tiUser.Email},
			"role":      {string(models.RoleTI)},
			"divisi_id": {strconv.FormatInt(divisi.ID, 10)},
			"is_active": {"true"},
		}).
		AssertForbidden()

	client.ActingAs(&admin).
		Delete(fmt.Sprintf("/users/%d", tiUser.ID)).
		AssertForbidden()
}

func TestUserCannotDeactivateSelf(t *testing.T) {
	client := tests.New(t)
	ti := client.Create(factories.User.State(factories.AsTI))
	instansi := client.Create(factories.Instansi)
	divisi := client.Create(factories.Divisi.For("instansi", instansi))

	client.ActingAs(&ti).
		Delete(fmt.Sprintf("/users/%d", ti.ID)).
		AssertForbidden()

	client.ActingAs(&ti).
		From("/users").
		Put(fmt.Sprintf("/users/%d", ti.ID), url.Values{
			"name":      {ti.Name},
			"email":     {ti.Email},
			"role":      {string(ti.Role)},
			"divisi_id": {strconv.FormatInt(divisi.ID, 10)},
			"is_active": {"false"},
		}).
		AssertRedirectBackWithErrors("is_active")

	client.AssertDatabaseHas("users", db.Values{
		"id":        ti.ID,
		"is_active": true,
	})
}

func TestPicMasterCanBeCreatedWithoutDivisiWhilePicDivisiRequiresDivisi(t *testing.T) {
	client := tests.New(t)
	admin := client.Create(factories.User.State(factories.AsAdmin))
	instansi := client.Create(factories.Instansi, func(i *models.Instansi) {
		i.Code = "SIER"
		i.IsActive = true
	})

	client.ActingAs(&admin).
		From("/users").
		Post("/users", url.Values{
			"name":        {"PIC Master Tanpa Divisi"},
			"email":       {"picmaster.nodiv@sier.id"},
			"password":    {"password123"},
			"role":        {string(models.RolePicMaster)},
			"instansi_id": {strconv.FormatInt(instansi.ID, 10)},
			"is_active":   {"true"},
		}).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("users", db.Values{
		"email": "picmaster.nodiv@sier.id",
		"role":  string(models.RolePicMaster),
	})

	created, err := model.Query[models.User]().WhereEq("email", "picmaster.nodiv@sier.id").First(client.Context())
	if err != nil {
		t.Fatalf("find created user: %v", err)
	}

	client.ActingAs(&admin).
		From("/users").
		Put(fmt.Sprintf("/users/%d", created.ID), url.Values{
			"name":        {"PIC Master Updated"},
			"email":       {created.Email},
			"role":        {string(models.RolePicMaster)},
			"instansi_id": {strconv.FormatInt(instansi.ID, 10)},
			"is_active":   {"true"},
		}).
		AssertRedirectBackWithoutErrors()

	client.ActingAs(&admin).
		From("/users").
		Post("/users", url.Values{
			"name":        {"PIC Divisi Tanpa Divisi"},
			"email":       {"picdivisi.nodiv@sier.id"},
			"password":    {"password123"},
			"role":        {string(models.RolePicDivisi)},
			"instansi_id": {strconv.FormatInt(instansi.ID, 10)},
			"is_active":   {"true"},
		}).
		AssertRedirectBackWithErrors("divisi_id")
}
