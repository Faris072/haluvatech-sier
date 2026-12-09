package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func addRbacColumnsToUsersTable(ctx context.Context) error {
	return schema.Alter(ctx, "users", func(table *schema.Blueprint) {
		table.String("role").Length(32).Default("pic_divisi")
		table.ForeignID("instansi_id").Nullable().Constrained().NullOnDelete()
		table.ForeignID("divisi_id").Nullable().Constrained().NullOnDelete()
		table.Boolean("can_view_sensitive").Default(false)
		table.Boolean("is_active").Default(true)
		table.Index("role")
		table.Index("instansi_id")
		table.Index("divisi_id")
	})
}
