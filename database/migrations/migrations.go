package migrations

import "go.laravel.com/db"

var All = []db.Migration{
	{Name: "0001_01_01_000000_create_users_table", Run: createUsersTable},
	{Name: "0001_01_01_000001_create_cache_table", Run: createCacheTable},
	{Name: "0001_01_01_000002_create_jobs_table", Run: createJobsTable},
	{Name: "2026_12_09_000001_create_instansis_table", Run: createInstansisTable},
	{Name: "2026_12_09_000002_create_divisis_table", Run: createDivisisTable},
	{Name: "2026_12_09_000003_add_rbac_columns_to_users_table", Run: addRbacColumnsToUsersTable},
	{Name: "2026_12_09_000004_create_audit_logs_table", Run: createAuditLogsTable},
	{Name: "2026_12_09_000005_create_dictionary_tables", Run: createDictionaryTables},
	{Name: "2026_12_09_000006_create_master_records_tables", Run: createMasterRecordsTables},
	{Name: "2026_12_09_000007_create_submission_tables", Run: createSubmissionTables},
	{Name: "2026_12_09_000008_create_fase3_tables", Run: createFase3Tables},
	{Name: "2026_12_10_000009_update_fase4_issues_tables", Run: updateFase4IssuesTables},
	{Name: "2026_12_10_000010_add_category_to_instansis", Run: addCategoryToInstansis},
	{Name: "2026_12_10_000011_create_dictionary_categories_table", Run: createDictionaryCategoriesTable},
	{Name: "2026_12_11_000012_add_wizard_and_value_dictionary_support", Run: addWizardAndValueDictionarySupport},
	{Name: "2026_12_13_000013_add_system_default_columns_and_hybrid_master_tables", Run: addSystemDefaultColumnsAndHybridMasterTables},
	{Name: "2026_12_13_000014_ensure_single_active_template", Run: ensureSingleActiveTemplate},
	{Name: "2026_12_13_000015_renumber_template_versions", Run: renumberTemplateVersions},
	{Name: "2026_12_13_000016_add_file_storage_to_import_batches", Run: addFileStorageToImportBatches},
	{Name: "2026_12_14_000017_harden_data_integrity_and_fks", Run: hardenDataIntegrityAndFKs},
	{Name: "2026_12_14_000018_permanent_template_lock_and_workflow_integrity", Run: permanentTemplateLockAndWorkflowIntegrity},
	{Name: "2026_12_14_000019_backfill_flag_and_partial_merge", Run: backfillFlagAndPartialMerge},
}
