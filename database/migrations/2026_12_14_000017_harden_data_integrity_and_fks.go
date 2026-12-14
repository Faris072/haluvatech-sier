package migrations

import (
	"context"

	"go.laravel.com/db"
)

func hardenDataIntegrityAndFKs(ctx context.Context) error {
	// Replace ON DELETE CASCADE / SET NULL on historical references with ON DELETE RESTRICT
	// so database-level constraints prevent deleting divisions, tenants, kavlings, or templates
	// that are referenced by submissions, users, reminders, or published master records.
	statements := []string{
		`DO $$
		DECLARE
			r RECORD;
		BEGIN
			FOR r IN (
				SELECT tc.table_name, tc.constraint_name, kcu.column_name
				FROM information_schema.table_constraints tc
				JOIN information_schema.key_column_usage kcu
					ON tc.constraint_name = kcu.constraint_name
					AND tc.table_schema = kcu.table_schema
				WHERE tc.constraint_type = 'FOREIGN KEY'
					AND tc.table_schema = current_schema()
					AND (
						(tc.table_name = 'import_batches' AND kcu.column_name IN ('divisi_id', 'template_id')) OR
						(tc.table_name = 'period_reminders' AND kcu.column_name = 'divisi_id') OR
						(tc.table_name = 'master_records' AND kcu.column_name IN ('owner_divisi_id', 'tenant_id', 'kavling_id', 'template_id')) OR
						(tc.table_name = 'users' AND kcu.column_name = 'divisi_id') OR
						(tc.table_name = 'submission_rows' AND kcu.column_name IN ('divisi_id', 'tenant_id', 'kavling_id'))
					)
			) LOOP
				EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', r.table_name, r.constraint_name);
			END LOOP;
		END $$;`,
		`ALTER TABLE import_batches ADD CONSTRAINT import_batches_divisi_id_restrict FOREIGN KEY (divisi_id) REFERENCES divisis(id) ON DELETE RESTRICT;`,
		`ALTER TABLE import_batches ADD CONSTRAINT import_batches_template_id_restrict FOREIGN KEY (template_id) REFERENCES data_dictionary_templates(id) ON DELETE RESTRICT;`,
		`ALTER TABLE period_reminders ADD CONSTRAINT period_reminders_divisi_id_restrict FOREIGN KEY (divisi_id) REFERENCES divisis(id) ON DELETE RESTRICT;`,
		`ALTER TABLE master_records ADD CONSTRAINT master_records_owner_divisi_id_restrict FOREIGN KEY (owner_divisi_id) REFERENCES divisis(id) ON DELETE RESTRICT;`,
		`ALTER TABLE users ADD CONSTRAINT users_divisi_id_restrict FOREIGN KEY (divisi_id) REFERENCES divisis(id) ON DELETE RESTRICT;`,
		`ALTER TABLE submission_rows ADD CONSTRAINT submission_rows_divisi_id_restrict FOREIGN KEY (divisi_id) REFERENCES divisis(id) ON DELETE RESTRICT;`,
		`ALTER TABLE submission_rows ADD CONSTRAINT submission_rows_tenant_id_restrict FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT;`,
		`ALTER TABLE submission_rows ADD CONSTRAINT submission_rows_kavling_id_restrict FOREIGN KEY (kavling_id) REFERENCES kavlings(id) ON DELETE RESTRICT;`,
		`ALTER TABLE master_records ADD CONSTRAINT master_records_tenant_id_restrict FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE RESTRICT;`,
		`ALTER TABLE master_records ADD CONSTRAINT master_records_kavling_id_restrict FOREIGN KEY (kavling_id) REFERENCES kavlings(id) ON DELETE RESTRICT;`,
		`ALTER TABLE master_records ADD CONSTRAINT master_records_template_id_restrict FOREIGN KEY (template_id) REFERENCES data_dictionary_templates(id) ON DELETE RESTRICT;`,
	}

	for _, stmt := range statements {
		if _, err := db.Exec(ctx, stmt); err != nil {
			return err
		}
	}

	return nil
}
