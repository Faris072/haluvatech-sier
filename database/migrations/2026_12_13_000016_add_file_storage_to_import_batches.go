package migrations

import (
	"context"

	"go.laravel.com/schema"
)

func addFileStorageToImportBatches(ctx context.Context) error {
	return schema.Alter(ctx, "import_batches", func(table *schema.Blueprint) {
		table.String("file_path").Length(255).Nullable()
		table.String("file_mime").Length(128).Nullable()
	})
}
