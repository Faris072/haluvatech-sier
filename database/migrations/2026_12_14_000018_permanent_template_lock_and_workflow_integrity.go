package migrations

import (
	"context"

	"go.laravel.com/db"
)

func permanentTemplateLockAndWorkflowIntegrity(ctx context.Context) error {
	statements := []string{
		// 1. Permanent template locking marker + backfill for existing templates that have batches or master_records.
		`ALTER TABLE data_dictionary_templates ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ NULL`,
		`UPDATE data_dictionary_templates t
		 SET locked_at = COALESCE(t.locked_at, NOW())
		 WHERE t.locked_at IS NULL
		   AND (
		     EXISTS (SELECT 1 FROM import_batches b WHERE b.template_id = t.id)
		     OR EXISTS (SELECT 1 FROM master_records m WHERE m.template_id = t.id)
		   )`,

		// 2. Explicit PIC Master review start + division cancel tracking on import_batches.
		`ALTER TABLE import_batches ADD COLUMN IF NOT EXISTS review_started_at TIMESTAMPTZ NULL`,
		`ALTER TABLE import_batches ADD COLUMN IF NOT EXISTS review_started_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL`,
		`ALTER TABLE import_batches ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ NULL`,
		`ALTER TABLE import_batches ADD COLUMN IF NOT EXISTS cancelled_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL`,
		`ALTER TABLE import_batches ADD COLUMN IF NOT EXISTS cancel_reason TEXT NULL`,
		`UPDATE import_batches
		 SET review_started_at = COALESCE(review_started_at, updated_at)
		 WHERE review_started_at IS NULL
		   AND status IN ('partially_published', 'published', 'rejected')`,

		// 3. Immutable original raw snapshot on submission_rows + backfill flag for pre-existing rows.
		`ALTER TABLE submission_rows ADD COLUMN IF NOT EXISTS original_raw_data JSONB NULL`,
		`ALTER TABLE submission_rows ADD COLUMN IF NOT EXISTS original_is_backfilled BOOLEAN NOT NULL DEFAULT FALSE`,
		`UPDATE submission_rows
		 SET original_raw_data = raw_data,
		     original_is_backfilled = TRUE
		 WHERE original_raw_data IS NULL`,
	}

	for _, stmt := range statements {
		if _, err := db.Exec(ctx, stmt); err != nil {
			return err
		}
	}
	return nil
}
