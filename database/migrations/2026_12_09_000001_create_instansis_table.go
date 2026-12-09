package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createInstansisTable(ctx context.Context) error {
	return schema.Create(ctx, "instansis", func(table *schema.Blueprint) {
		table.ID()
		table.String("code").Length(32).Unique()
		table.String("name").Length(255)
		table.Boolean("is_active").Default(true)
		table.Timestamps()
	})
}
