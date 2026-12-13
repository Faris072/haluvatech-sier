package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func addSystemDefaultColumnsAndHybridMasterTables(ctx context.Context) error {
	if err := schema.Create(ctx, "tenants", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("instansi_id").Nullable().References("instansis").NullOnDelete()
		table.String("code").Length(64).Nullable()
		table.String("name").Length(255)
		table.Boolean("is_active").Default(true)
		table.Timestamps()

		table.Index("instansi_id", "name")
	}); err != nil {
		return err
	}

	if err := schema.Create(ctx, "kavlings", func(table *schema.Blueprint) {
		table.ID()
		table.ForeignID("instansi_id").Nullable().References("instansis").NullOnDelete()
		table.String("code").Length(64).Unique()
		table.String("name").Length(255).Nullable()
		table.Boolean("is_active").Default(true)
		table.Timestamps()

		table.Index("instansi_id")
	}); err != nil {
		return err
	}

	if err := schema.Alter(ctx, "data_dictionary_columns", func(table *schema.Blueprint) {
		table.Boolean("is_system_default").Default(false)
	}); err != nil {
		return err
	}

	if err := schema.Alter(ctx, "submission_rows", func(table *schema.Blueprint) {
		table.ForeignID("tenant_id").Nullable().References("tenants").NullOnDelete()
		table.ForeignID("divisi_id").Nullable().References("divisis").NullOnDelete()
		table.ForeignID("kavling_id").Nullable().References("kavlings").NullOnDelete()

		table.Index("tenant_id")
		table.Index("divisi_id")
		table.Index("kavling_id")
	}); err != nil {
		return err
	}

	return schema.Alter(ctx, "master_records", func(table *schema.Blueprint) {
		table.ForeignID("template_id").Nullable().References("data_dictionary_templates").NullOnDelete()
		table.ForeignID("tenant_id").Nullable().References("tenants").NullOnDelete()
		table.ForeignID("kavling_id").Nullable().References("kavlings").NullOnDelete()

		table.Index("template_id")
		table.Index("tenant_id")
		table.Index("kavling_id")
	})
}
