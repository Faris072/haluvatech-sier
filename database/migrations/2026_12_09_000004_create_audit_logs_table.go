package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createAuditLogsTable(ctx context.Context) error {
	return schema.Create(ctx, "audit_logs", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("actor_id").Nullable().References("users").NullOnDelete()
		table.String("action").Length(64)
		table.String("target_type").Length(64)
		table.BigInteger("target_id").Nullable()
		table.JSONB("old_values").Nullable()
		table.JSONB("new_values").Nullable()
		table.Text("reason").Nullable()
		table.Timestamp("created_at").UseCurrent()
		table.Index("actor_id")
		table.Index("action")
		table.Index("target_type", "target_id")
		table.Index("created_at")
	})
}
