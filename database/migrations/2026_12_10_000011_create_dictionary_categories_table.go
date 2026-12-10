package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func createDictionaryCategoriesTable(ctx context.Context) error {
	return schema.Create(ctx, "dictionary_categories", func(table *schema.Blueprint) {
		table.ID()
		table.String("column_key").Length(64).Unique()
		table.String("display_label").Length(255)
		table.Timestamps()
	})
}
