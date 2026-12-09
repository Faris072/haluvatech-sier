package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createSubmissionTables(ctx context.Context) error {
	if err := schema.Create(ctx, "import_batches", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("instansi_id").References("instansis").CascadeOnDelete()
		table.ForeignID("divisi_id").References("divisis").CascadeOnDelete()
		table.ForeignID("uploaded_by").References("users").CascadeOnDelete()
		table.String("entity_type").Length(32)
		table.ForeignID("template_id").References("data_dictionary_templates").RestrictOnDelete()
		table.String("period_month").Length(7)
		table.String("file_name").Length(255).Nullable()
		table.String("source_type").Length(16)
		table.JSONB("source_headers").Nullable()
		table.JSONB("column_mapping").Nullable()
		table.String("status").Length(32).Default("draft")
		table.Integer("total_rows").Default(0)
		table.Integer("valid_rows").Default(0)
		table.Integer("flagged_rows").Default(0)
		table.Integer("published_rows").Default(0)
		table.Timestamp("submitted_at").Nullable()
		table.Timestamps()

		table.Index("instansi_id", "period_month", "entity_type")
		table.Index("divisi_id", "status")
	}); err != nil {
		return err
	}

	return schema.Create(ctx, "submission_rows", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("batch_id").References("import_batches").CascadeOnDelete()
		table.Integer("row_number")
		table.JSONB("raw_data")
		table.JSONB("normalized_data").Nullable()
		table.JSONB("sensitive_data").Nullable()
		table.String("operation_type").Length(16).Default("new")
		table.ForeignID("matched_master_id").Nullable().References("master_records").NullOnDelete()
		table.String("validation_status").Length(16).Default("valid")
		table.JSONB("validation_errors").Nullable()
		table.String("reconciliation_status").Length(32).Default("pending")
		table.ForeignID("conflict_master_id").Nullable().References("master_records").NullOnDelete()
		table.Double("similarity_score").Nullable()
		table.JSONB("diff_summary").Nullable()
		table.Text("reviewer_note").Nullable()
		table.Text("evidence_note").Nullable()
		table.ForeignID("published_master_id").Nullable().References("master_records").NullOnDelete()
		table.Timestamp("published_at").Nullable()
		table.Timestamps()

		table.Index("batch_id", "row_number")
		table.Index("batch_id", "reconciliation_status")
		table.Index("reconciliation_status")
	})
}
