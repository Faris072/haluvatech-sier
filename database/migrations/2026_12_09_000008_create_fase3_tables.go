package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createFase3Tables(ctx context.Context) error {
	if err := schema.Alter(ctx, "submission_rows", func(table *schema.Blueprint) {
		table.String("evidence_file_name").Length(255).Nullable()
		table.String("evidence_file_path").Length(500).Nullable()
		table.Text("ocr_extracted_text").Nullable()
		table.Double("ai_confidence").Nullable()
		table.Text("ai_reason").Nullable()
	}); err != nil {
		return err
	}

	return schema.Create(ctx, "period_reminders", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("instansi_id").References("instansis").CascadeOnDelete()
		table.ForeignID("divisi_id").References("divisis").CascadeOnDelete()
		table.String("period_month").Length(7)
		table.String("reminder_type").Length(32)
		table.Text("message")
		table.ForeignID("created_by").Nullable().References("users").NullOnDelete()
		table.Timestamp("read_at").Nullable()
		table.Timestamps()

		table.Index("divisi_id", "period_month", "read_at")
		table.Index("instansi_id", "period_month")
	})
}
