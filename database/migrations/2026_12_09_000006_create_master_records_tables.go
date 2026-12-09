package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createMasterRecordsTables(ctx context.Context) error {
	if err := schema.Create(ctx, "master_records", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("instansi_id").References("instansis").CascadeOnDelete()
		table.ForeignID("owner_divisi_id").Nullable().References("divisis").NullOnDelete()
		table.String("entity_type").Length(32)
		table.String("master_code").Length(128)
		table.String("name").Length(255)
		table.JSONB("attributes")
		table.JSONB("sensitive_attributes").Nullable()
		table.ForeignID("parent_master_id").Nullable().References("master_records").NullOnDelete()
		table.String("status").Length(32).Default("published")
		table.BigInteger("source_submission_id").Nullable()
		table.ForeignID("published_by").Nullable().References("users").NullOnDelete()
		table.Timestamp("published_at").Nullable()
		table.Timestamps()

		table.Unique("instansi_id", "entity_type", "master_code")
		table.Index("instansi_id", "entity_type", "status")
		table.Index("parent_master_id")
		table.Index("owner_divisi_id")
	}); err != nil {
		return err
	}

	return schema.Create(ctx, "master_relations", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("source_master_id").References("master_records").CascadeOnDelete()
		table.ForeignID("target_master_id").References("master_records").CascadeOnDelete()
		table.String("relation_type").Length(64)
		table.Timestamps()

		table.Unique("source_master_id", "target_master_id", "relation_type")
	})
}
