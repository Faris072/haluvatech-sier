package feature_test

import (
	"net/url"
	"testing"

	"go.laravel.com/db"

	"app/database/factories"
	"app/tests"
)

func TestGuestIsRedirectedToLoginForProtectedRoutes(t *testing.T) {
	client := tests.New(t)

	routes := []string{
		"/dashboard",
		"/users",
		"/instansis",
		"/divisis",
		"/audit-logs",
		"/profile",
	}

	for _, path := range routes {
		client.Get(path).AssertRedirect("/login")
	}
}

func TestActiveUserCanLoginAndWritesAuditLog(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)

	client.Post("/login", url.Values{
		"email":    {user.Email},
		"password": {"password"},
	}).
		AssertRedirect("/dashboard").
		AssertAuthenticatedAs(&user)

	client.AssertDatabaseHas("audit_logs", db.Values{
		"actor_id":    user.ID,
		"action":      "auth.login",
		"target_type": "user",
		"target_id":   user.ID,
	})
}

func TestInactiveUserCannotLogin(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User.State(factories.Inactive))

	client.From("/login").
		Post("/login", url.Values{
			"email":    {user.Email},
			"password": {"password"},
		}).
		AssertRedirectBackWithErrors("email").
		AssertGuest()
}

func TestUserCanLogoutAndWritesAuditLog(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)

	client.ActingAs(&user).
		Post("/logout", nil).
		AssertRedirect("/login").
		AssertGuest()

	client.AssertDatabaseHas("audit_logs", db.Values{
		"actor_id":    user.ID,
		"action":      "auth.logout",
		"target_type": "user",
		"target_id":   user.ID,
	})
}

func TestUserCanUpdateProfileAndPassword(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)

	client.ActingAs(&user).
		From("/profile").
		Put("/profile", url.Values{
			"name":  {"Nama Baru"},
			"email": {"baru@sier.test"},
		}).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("users", db.Values{
		"id":    user.ID,
		"name":  "Nama Baru",
		"email": "baru@sier.test",
	})
	client.AssertDatabaseHas("audit_logs", db.Values{
		"actor_id":    user.ID,
		"action":      "profile.updated",
		"target_type": "user",
		"target_id":   user.ID,
	})

	client.ActingAs(&user).
		From("/profile").
		Put("/profile/password", url.Values{
			"current_password":      {"wrong-password"},
			"password":              {"newpassword123"},
			"password_confirmation": {"newpassword123"},
		}).
		AssertRedirectBackWithErrors("current_password")

	client.ActingAs(&user).
		From("/profile").
		Put("/profile/password", url.Values{
			"current_password":      {"password"},
			"password":              {"newpassword123"},
			"password_confirmation": {"newpassword123"},
		}).
		AssertRedirectBackWithoutErrors()

	client.AssertDatabaseHas("audit_logs", db.Values{
		"actor_id":    user.ID,
		"action":      "auth.password_updated",
		"target_type": "user",
		"target_id":   user.ID,
	})

	client.ActingAs(&user).Post("/logout", nil).AssertRedirect("/login")

	client.Post("/login", url.Values{
		"email":    {"baru@sier.test"},
		"password": {"newpassword123"},
	}).
		AssertRedirect("/dashboard").
		AssertAuthenticatedAs(&user)
}
