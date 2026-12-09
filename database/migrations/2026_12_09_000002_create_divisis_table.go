package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createDivisisTable(ctx context.Context) error {
	return schema.Create(ctx, "divisis", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("instansi_id").Constrained().CascadeOnDelete()
		table.String("code").Length(32)
		table.String("name").Length(255)
		table.Boolean("is_active").Default(true)
		table.Timestamps()
		table.Unique("instansi_id", "code")
	})
}
