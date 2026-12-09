package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createDictionaryTables(ctx context.Context) error {
	if err := schema.Create(ctx, "data_dictionary_templates", func(table *schema.Blueprint) {
		table.ID()
		table.String("entity_type").Length(32)
		table.Integer("version").Default(1)
		table.String("name").Length(255)
		table.Text("description").Nullable()
		table.ForeignID("instansi_id").Nullable().References("instansis").NullOnDelete()
		table.Boolean("is_active").Default(false)
		table.ForeignID("created_by").Nullable().References("users").NullOnDelete()
		table.Timestamps()

		table.Index("entity_type", "is_active")
		table.Index("instansi_id", "entity_type")
	}); err != nil {
		return err
	}

	if err := schema.Create(ctx, "data_dictionary_columns", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("template_id").References("data_dictionary_templates").CascadeOnDelete()
		table.String("column_key").Length(64)
		table.String("display_label").Length(255)
		table.String("data_type").Length(32)
		table.Boolean("is_required").Default(false)
		table.Boolean("is_unique_key").Default(false)
		table.Boolean("is_sensitive").Default(false)
		table.JSONB("validation_rules").Nullable()
		table.ForeignID("owner_divisi_id").Nullable().References("divisis").NullOnDelete()
		table.String("relation_target").Length(32).Nullable()
		table.Integer("sort_order").Default(0)
		table.Timestamps()

		table.Unique("template_id", "column_key")
	}); err != nil {
		return err
	}

	return schema.Create(ctx, "suggestion_dictionary", func(table *schema.Blueprint) {
		table.ID()
		table.String("entity_type").Length(32)
		table.String("source_term").Length(128)
		table.String("target_column_key").Length(64)
		table.ForeignID("instansi_id").Nullable().References("instansis").NullOnDelete()
		table.String("status").Length(32).Default("approved")
		table.ForeignID("approved_by").Nullable().References("users").NullOnDelete()
		table.Timestamps()

		table.Index("entity_type", "status")
		table.Index("source_term")
	})
}
