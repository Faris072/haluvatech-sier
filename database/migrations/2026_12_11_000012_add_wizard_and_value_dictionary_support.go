package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func addWizardAndValueDictionarySupport(ctx context.Context) error {
	if err := schema.Alter(ctx, "suggestion_dictionary", func(table *schema.Blueprint) {
		table.String("scope").Length(16).Default("column")
		table.Index("scope", "status")
	}); err != nil {
		return err
	}

	if err := schema.Alter(ctx, "submission_rows", func(table *schema.Blueprint) {
		table.JSONB("suggested_data").Nullable()
		table.Boolean("value_confirmed").Default(false)
	}); err != nil {
		return err
	}

	return schema.Alter(ctx, "import_batches", func(table *schema.Blueprint) {
		table.Integer("wizard_step").Default(2)
	})
}
