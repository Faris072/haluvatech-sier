# Project Memory (haluvatech-sier)

## Stack & Environment
- Backend: `go.laravel.com v0.3.0` (Go 1.27), PostgreSQL 18 (`127.0.0.1:5433/haluvatech_sier` via Docker), `SESSION_DRIVER=database`, `APP_PORT=8006` (`APP_URL=http://localhost:8006`), `github.com/xuri/excelize/v2`.
- Workflow rule: Run `laravel migrate` (or `go run . migrate`) after every `git pull`.
- Frontend: React 19, Inertia v3.8, Tailwind v4, Vite+, `shadcn/ui` (`components.json`, `resources/js/components/ui/*`, `resources/js/lib/utils.ts`).

## Fase 1 Architecture & Conventions
- Organization: Multi-instansi (`Instansi` 1—N `Divisi`, unique `(instansi_id, code)`).
- RBAC: 4 roles (`pic_divisi`, `pic_master`, `admin`, `ti`), 1 user = 1 role + optional `instansi_id`/`divisi_id` + `can_view_sensitive` + `is_active`. Active-only auth provider in `models/users.go`.
- Policies (`policies/`): `ManageInstansi`, `ManageDivisi`, `ViewAnyUser`, `CreateUser`, `UpdateUser` (non-TI cannot edit TI), `DeleteUser` (cannot deactivate self), `ViewAnyAuditLog`. `users.Update` also blocks self-deactivation.
- Audit Log (`actions/audit.go`): `RecordAudit` logs actor, action, target, old/new JSONB values (strips `password`/`remember_token`), reason, timestamp.
- Routes (`routes/web.go`): Public landing page `GET /` (`welcome.Show` -> `Welcome.tsx`); guest-only `/login`; auth-protected `/dashboard`, `/profile`, `/instansis`, `/divisis`, `/users`, `/audit-logs`.
- Seeder (`database/seeders/seeders.go`): Idempotent sample `SIER`/`PIER`, 3 divisi (`TI`, `KEU`, `OPR`), and initial `ti@sier.id` (password: `password`).

## Fase 2 Core Domain Architecture
- Schema (`database/migrations/2026_12_09_000005..000007_*`): `data_dictionary_templates`, `data_dictionary_columns`, `suggestion_dictionary`, unified `master_records` + `master_relations`, `import_batches`, `submission_rows`.
- Domain Actions (`actions/`):
  - `csv.go`: Native stdlib `encoding/csv` parser (UTF-8 BOM strip, `,`/`;` auto-detect) + `SuggestColumnMapping` via `suggestion_dictionary` (`Kamus Saran`).
  - `validate_submission.go`: Transactional `ValidateBatchRows` (in-batch unique duplicate check, required/type/enum validation, `normalized_data` vs `sensitive_data` split).
  - `reconcile.go`: `NormalizedLevenshtein` (`>= 0.80`) + exact `master_code` linkage, `F.2` sensitive masking (`"[Sensitif - perlu pemeriksaan]"` when `!can_view_sensitive`), `C.4` dependency-safe & freshness-checked partial publish + `RecordAudit`.
- Policies & Routes (`policies/fase2.go`, `routes/web.go`, `bootstrap/app.go`): `manageDictionary`, `viewMasterData`, `submitData`, `reconcileData`, `viewRecap`; `/dictionary`, `/master-data`, `/submissions`, `/reconciliation`, `/recap`, `/recap/export` (`web.StreamDownload` CSV).
- Frontend (`resources/js/`): 6 `shadcn/ui` pages (`Dictionary/Index`, `MasterData/Index`, `Submissions/Index`, `Submissions/Show`, `Reconciliation/Index`, `Recap/Index`) + 5 gated sidebar items in `AppLayout.tsx`.
- Seeder (`seedDictionaryAndSuggestions`): 4 active v1 templates (`lokasi`, `tenant`, `aset`, `utilitas`) with `npwp` (`is_sensitive: true`) and `kode_tenant`/`kode_lokasi` relations + initial `suggestion_dictionary` mappings.

## Fase 3 Advanced Architecture
- Mock AI & Mock OCR Services (`services/ai.go`, `services/ocr.go`, `services/services.go`): `AISuggestionProvider` (`MockAIProvider`, metadata-only token + Indonesian domain synonym matching) and `OCRProvider` (`MockOCRProvider`, text/binary extraction), wired into `services.Services`.
- Schema & Models (`2026_12_09_000008_create_fase3_tables.go`, `models/submission.go`, `models/fase3.go`): `evidence_file_name`, `evidence_file_path` (`json:"-"`), `ocr_extracted_text`, `ai_confidence`, `ai_reason` on `submission_rows`; `period_reminders` table (`incomplete_period`/`needs_evidence`).
- Excel (`actions/excel.go`): `ParseTabularFile` / `ParseXLSX` (`.xlsx` + `.csv`) and `WriteRecapXLSX` via `excelize/v2`.
- Endpoints & Commands: `POST /submissions/{batch}/ai-suggest`, `SubmitEvidence` with `storage.Put` (`storage/app/private/evidence/`) + OCR + `F.2` masking on `OCRExtractedText`, `GET /recap/export?format=xlsx`, `POST /recap/remind`, `POST /reminders/{reminder}/read`, `commands/check_periods.go` (`periods:check` `Daily()`), upgraded `Dashboard.tsx`.

## Fase 4 (Issues #1-#10)
- **Strict RBAC (#3) & Demo Seeders**: `Admin`/`TI` manage system (`/dashboard`, `/dictionary`, `/templates`, `/instansis`, `/divisis`, `/users`, `/audit-logs`) and cannot submit or reconcile; `PIC Divisi` (`pic.divisi@sier.id`) submits/fixes own divisi; `PIC Master` (`pic.master@sier.id`) reconciles/corrects/publishes own instansi; `Admin` demo = `admin@sier.id` (all password `"password"`). Login redirects by role (`sessions.go`).
- **Templates & Dictionary (#5, #6, #7)**: `/templates` separated from `/dictionary` with dynamic `entityTypes` loaded from DB. `SuggestionDictionary` supports `raw_terms` JSONB (multi-term case-insensitive -> canonical `target_column_key`), Admin `PUT /dictionary/suggestions/{suggestion}`, and 4 statuses (`approved`, `ai_suggested`, `ambiguous`, `disabled`).
- **Reconciliation & Correction (#1, #2, #4)**: `ReconcileBatch` detects intra-batch, inter-pending-batch duplicates, and anchor-key `value_anomaly`, and populates `master_code` & `display_name`. `POST /reconciliation/rows/{row}/correct` records before/after + reason in `audit_logs`.
- **Flow Redesign (#8, #9) & Instansi Generalization (#10)**: Topbar-only `AppLayout` for `pic_divisi`/`pic_master`; `Submissions/Index` dropzone + `Submissions/Show` 1-page mapping+row-fix; `Reconciliation/Index` multi-batch anomaly view + `Kode`/`Nama` columns; `MasterData/Index` dynamic tabs + `whitespace-nowrap` Detail button; `Instansis` relabeled `Kawasan / Instansi` with `category` column (`Kawasan Industri` default).

## Fase 5+ UI/UX, Copywriting & Bugfix Overhaul
- **1-to-1 Mapping & Mismatch Guard**: `services/ai.go` (`hasStemOverlap` on `codePrefixTokens`, greedy 1-to-1 `SuggestMappings`), `actions/csv.go` (3-pass `SuggestColumnMapping` with `usedTargets`), `handlers/submissions/submissions.go` (`UpdateMapping` rejects duplicate targets; `Show` emits `mapping_warnings`/`template_mismatch`).
- **Draft Exclusion & Payload Fixes**: `reconciliation.go` (`accessibleBatches`) & `recap.go` (`BuildRecapSummary`/`GeneratePeriodReminders`) exclude `BatchDraft`; `submissions.go` (`StoreForm` filters empty rows, `ConfirmValues` accepts `data`/`raw_data` and gates `wizard_step=4` on `FlaggedRows==0`); `Reconciliation/Index.tsx` sends `values` (not `normalized_data`) to `CorrectRow`.
- **Standardized Status, Formatting & Mobile UX**: `resources/js/types/index.ts` (`BATCH_STATUS_META`, `RECONCILIATION_STATUS_META`, `ROW_VALIDATION_STATUS_META`, `formatPeriodMonth`, `formatNumberID`, `formatCurrencyID`, `formatDateID`), `badge.tsx` semantic variants, role-specific `Dashboard.tsx`, sticky-right `Aksi` table columns, and `overflow-x-hidden`/`min-w-0` 390px layout fixes.
- **Category-Free Submissions & Smart Column Detection (PR #22)**: `submissions.go` removes `entity_type` from upload/manual/OCR/integration forms & `entityTypes` prop; `resolveActiveTemplateForSubmission` auto-resolves active `DataDictionaryTemplate` from headers/keys/OCR; `actions/column_detect.go` (`DetectColumns`) + `SuggestColumnMappingUnique` suggest Kamus mappings in `Submissions/Show.tsx`.
- **Suggestion Resolution Priority (`Kamus -> AI -> Fuzzy`)**: Both column matching (Tahap 2) and row value suggestions (Tahap 3) follow `Kamus (approved cache, no AI call) -> AI -> Fuzzy (deterministic fallback)`. Accepted/corrected mappings saved/submitted by users are recorded into `suggestion_dictionary` (`scope: column` / `scope: value`) so future imports hit Kamus cache directly.
