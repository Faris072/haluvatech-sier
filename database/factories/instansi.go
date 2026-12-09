package factories

import (
	"strings"

	"go.laravel.com/factory"

	"app/models"
)

var Instansi = factory.New(func(fake *factory.Faker) models.Instansi {
	return models.Instansi{
		Code:     "INS-" + strings.ToUpper(fake.Unique().Alphanumeric(6)),
		Name:     fake.Company(),
		IsActive: true,
	}
})
