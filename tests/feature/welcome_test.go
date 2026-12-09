package feature_test

import (
	"testing"

	"app/database/factories"
	"app/tests"
)

func TestGuestSeesWelcomeAtHome(t *testing.T) {
	client := tests.New(t)

	client.Get("/").
		AssertOK().
		AssertInertia("Welcome")
}

func TestAuthenticatedUserSeesWelcomeAtHome(t *testing.T) {
	client := tests.New(t)
	user := client.Create(factories.User)

	client.ActingAs(&user).
		Get("/").
		AssertOK().
		AssertInertia("Welcome")
}
