package feature_test

import (
	"fmt"
	"testing"

	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestLookupsAuthAndFiltering(t *testing.T) {
	client := tests.New(t)

	// Unauthenticated requests are redirected to login.
	client.Get("/lookups/instansis").AssertRedirect("/login")
	client.Get("/lookups/divisis").AssertRedirect("/login")
	client.Get("/lookups/batches").AssertRedirect("/login")
	client.Get("/lookups/audit-targets").AssertRedirect("/login")

	instA := client.Create(factories.Instansi, func(i *models.Instansi) {
		i.Code = "LKP-A"
		i.Name = "Kawasan Alpha"
	})
	instB := client.Create(factories.Instansi, func(i *models.Instansi) {
		i.Code = "LKP-B"
		i.Name = "Kawasan Beta"
	})
	client.Create(factories.Divisi.For("instansi", instA), func(d *models.Divisi) {
		d.Code = "DIV-A1"
		d.Name = "Divisi Alpha Satu"
	})
	client.Create(factories.Divisi.For("instansi", instB), func(d *models.Divisi) {
		d.Code = "DIV-B1"
		d.Name = "Divisi Beta Satu"
	})

	admin := client.Create(factories.User.State(factories.AsAdmin))

	client.ActingAs(&admin).
		Get("/lookups/instansis?q=alpha&limit=1").
		AssertOK().
		AssertSee("LKP-A").
		AssertDontSee("LKP-B")

	client.ActingAs(&admin).
		Get(fmt.Sprintf("/lookups/divisis?instansi_id=%d", instB.ID)).
		AssertOK().
		AssertSee("DIV-B1").
		AssertDontSee("DIV-A1")

	client.ActingAs(&admin).
		Get("/lookups/audit-targets?limit=5").
		AssertOK()
}
