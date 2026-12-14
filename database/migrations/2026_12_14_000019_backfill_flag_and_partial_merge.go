package migrations

import (
	"context"

	"go.laravel.com/db"
)

func backfillFlagAndPartialMerge(ctx context.Context) error {
	statements := []string{
		`ALTER TABLE submission_rows ADD COLUMN IF NOT EXISTS original_is_backfilled BOOLEAN NOT NULL DEFAULT FALSE`,
		`UPDATE submission_rows
		 SET original_is_backfilled = TRUE
		 WHERE original_raw_data IS NULL
		    OR created_at < TIMESTAMPTZ '2026-12-14 03:30:00+00'`,
		`UPDATE submission_rows
		 SET original_raw_data = raw_data
		 WHERE original_raw_data IS NULL`,
	}
	for _, stmt := range statements {
		if _, err := db.Exec(ctx, stmt); err != nil {
			return err
		}
	}
	return nil
}
