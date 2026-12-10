package migrations

import (
	"context"

	"go.laravel.com/db"
	"go.laravel.com/schema"
)

func updateFase4IssuesTables(ctx context.Context) error {
	if err := schema.Alter(ctx, "suggestion_dictionary", func(table *schema.Blueprint) {
		table.JSONB("raw_terms").Nullable()
	}); err != nil {
		return err
	}

	if _, err := db.Exec(ctx, "UPDATE suggestion_dictionary SET status = ? WHERE status = ?", "ai_suggested", "pending"); err != nil {
		return err
	}

	return schema.Alter(ctx, "submission_rows", func(table *schema.Blueprint) {
		table.String("master_code").Length(128).Nullable()
		table.String("display_name").Length(255).Nullable()
		table.ForeignID("conflict_row_id").Nullable().References("submission_rows").NullOnDelete()
		table.String("anomaly_type").Length(64).Nullable()

		table.Index("master_code")
		table.Index("conflict_row_id")
	})
}
