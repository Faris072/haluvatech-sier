package factories

import (
	"strings"

	"go.laravel.com/factory"

	"app/models"
)

var Divisi = factory.New(func(fake *factory.Faker) models.Divisi {
	return models.Divisi{
		Code:     "DIV-" + strings.ToUpper(fake.Unique().Alphanumeric(6)),
		Name:     fake.Word(),
		IsActive: true,
	}
})
