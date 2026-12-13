package migrations

import (
	"context"

	"go.laravel.com/db"
)

func ensureSingleActiveTemplate(ctx context.Context) error {
	_, err := db.Exec(ctx, `
		UPDATE data_dictionary_templates
		SET is_active = false
		WHERE is_active = true
		  AND id <> (
			SELECT id
			FROM data_dictionary_templates
			WHERE is_active = true
			ORDER BY updated_at DESC, id DESC
			LIMIT 1
		  )
	`)
	return err
}
