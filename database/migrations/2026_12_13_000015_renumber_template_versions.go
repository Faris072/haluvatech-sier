package migrations

import (
	"context"

	"go.laravel.com/db"
)

func renumberTemplateVersions(ctx context.Context) error {
	_, err := db.Exec(ctx, `
		WITH ranked AS (
			SELECT id, ROW_NUMBER() OVER (ORDER BY created_at ASC, id ASC) AS seq_ver
			FROM data_dictionary_templates
		)
		UPDATE data_dictionary_templates t
		SET version = ranked.seq_ver
		FROM ranked
		WHERE t.id = ranked.id
	`)
	return err
}
