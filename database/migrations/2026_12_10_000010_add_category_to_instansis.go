package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func addCategoryToInstansis(ctx context.Context) error {
	return schema.Alter(ctx, "instansis", func(table *schema.Blueprint) {
		table.String("category").Length(64).Default("Kawasan Industri")
	})
}
