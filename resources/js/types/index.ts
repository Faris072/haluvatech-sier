export type Role = 'pic_divisi' | 'pic_master' | 'admin' | 'ti';

export const ROLE_LABELS: Record<Role, string> = {
    pic_divisi: 'PIC Divisi',
    pic_master: 'PIC Master',
    admin: 'Admin',
    ti: 'TI (Superadmin)',
};

export interface Instansi {
    id: number;
    code: string;
    name: string;
    category?: string;
    is_active: boolean;
    created_at: string;
    updated_at: string;
    divisis_count?: number;
    divisis?: Divisi[];
}

export interface Divisi {
    id: number;
    instansi_id: number;
    code: string;
    name: string;
    is_active: boolean;
    created_at: string;
    updated_at: string;
    instansi?: Instansi | null;
}

export interface Tenant {
    id: number;
    instansi_id?: number | null;
    code?: string | null;
    name: string;
    is_active: boolean;
    created_at: string;
    updated_at: string;
    instansi?: Instansi | null;
}

export interface Kavling {
    id: number;
    instansi_id?: number | null;
    code: string;
    name?: string | null;
    is_active: boolean;
    created_at: string;
    updated_at: string;
    instansi?: Instansi | null;
}

export interface User {
    id: number;
    name: string;
    email: string;
    email_verified_at?: string | null;
    role: Role;
    instansi_id?: number | null;
    divisi_id?: number | null;
    can_view_sensitive: boolean;
    is_active: boolean;
    created_at: string;
    updated_at: string;
    instansi?: Instansi | null;
    divisi?: Divisi | null;
}

export interface AuditLog {
    id: number;
    actor_id?: number | null;
    action: string;
    target_type: string;
    target_id?: number | null;
    old_values?: Record<string, unknown> | null;
    new_values?: Record<string, unknown> | null;
    reason?: string | null;
    created_at: string;
    actor?: User | null;
}

export interface PaginationLink {
    url: string | null;
    label: string;
    active: boolean;
}

export interface Paginator<T> {
    current_page: number;
    data: T[];
    first_page_url: string;
    from: number | null;
    last_page: number;
    last_page_url: string;
    links: PaginationLink[];
    next_page_url: string | null;
    path: string;
    per_page: number;
    prev_page_url: string | null;
    to: number | null;
    total: number;
}

export interface AuthCapabilities {
    manageInstansi: boolean;
    manageDivisi: boolean;
    manageUsers: boolean;
    viewAuditLogs: boolean;
    manageDictionary: boolean;
    manageTemplates?: boolean;
    manageOrgs?: boolean;
    viewMasterData: boolean;
    submitData: boolean;
    reconcileData: boolean;
    viewSubmissionFlow?: boolean;
    viewRecap: boolean;
    sendReminders?: boolean;
}

export type EntityType = string;

export interface EntityTypeOption {
    value: string;
    label: string;
}

export const ENTITY_TYPE_LABELS: Record<string, string> = {
    tenant: 'Tenant',
    aset: 'Aset',
    lokasi: 'Lokasi',
    utilitas: 'Utilitas',
};

export function formatEntityTypeLabel(type: string, options?: EntityTypeOption[]): string {
    const match = options?.find((opt) => opt.value === type);
    if (match) {
        return match.label;
    }
    if (ENTITY_TYPE_LABELS[type]) {
        return ENTITY_TYPE_LABELS[type];
    }
    return type
        .split(/[_-]+/)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');
}

export type ColumnDataType = 'string' | 'number' | 'date' | 'boolean' | 'enum';
export type SuggestionStatus = 'approved' | 'pending' | 'rejected' | 'ai_suggested' | 'ambiguous' | 'disabled';
export type MasterStatus = 'published' | 'archived';
export type BatchStatus = 'draft' | 'submitted' | 'partially_published' | 'published' | 'rejected';
export type RowValidationStatus = 'valid' | 'flagged';
export type ReconciliationStatus =
    | 'pending'
    | 'clean'
    | 'conflict'
    | 'needs_evidence'
    | 'approved'
    | 'rejected'
    | 'published';

export type StatusBadgeVariant =
    | 'default'
    | 'secondary'
    | 'destructive'
    | 'outline'
    | 'success'
    | 'success-soft'
    | 'warning'
    | 'info'
    | 'orange'
    | 'teal'
    | 'published';

export interface StatusMeta {
    label: string;
    variant: StatusBadgeVariant;
}

export const BATCH_STATUS_META: Record<BatchStatus, StatusMeta> = {
    draft: { label: 'Draf', variant: 'secondary' },
    submitted: { label: 'Menunggu Pemeriksaan', variant: 'info' },
    partially_published: { label: 'Terbit Sebagian', variant: 'teal' },
    published: { label: 'Terbit', variant: 'published' },
    rejected: { label: 'Perlu Diperbaiki', variant: 'destructive' },
};

export const RECONCILIATION_STATUS_META: Record<ReconciliationStatus, StatusMeta> = {
    pending: { label: 'Menunggu Pemeriksaan', variant: 'info' },
    clean: { label: 'Tanpa Konflik', variant: 'success-soft' },
    conflict: { label: 'Konflik', variant: 'orange' },
    needs_evidence: { label: 'Menunggu Bukti', variant: 'warning' },
    approved: { label: 'Disetujui', variant: 'success' },
    rejected: { label: 'Perlu Diperbaiki', variant: 'destructive' },
    published: { label: 'Terbit', variant: 'published' },
};

export const ROW_VALIDATION_STATUS_META: Record<RowValidationStatus, StatusMeta> = {
    valid: { label: 'Tanpa Konflik', variant: 'success-soft' },
    flagged: { label: 'Perlu Diperbaiki', variant: 'destructive' },
};

export { formatCurrencyID, formatDateID, formatNumberID, formatPeriodMonth } from '@/lib/utils';

export interface ValidationRules {
    enum_values?: string[];
    min?: number | null;
    max?: number | null;
    description?: string | null;
    unit?: string | null;
    example?: string | null;
    format?: string | null;
    relation_field?: string | null;
}

export interface DictionaryCategory {
    id?: number;
    column_key: string;
    display_label: string;
    in_active_template?: boolean;
}

export interface DataDictionaryColumn {
    id: number;
    template_id: number;
    column_key: string;
    display_label: string;
    data_type: ColumnDataType;
    is_required: boolean;
    is_unique_key: boolean;
    is_sensitive: boolean;
    is_system_default?: boolean;
    validation_rules?: ValidationRules | null;
    owner_divisi_id?: number | null;
    relation_target?: EntityType | null;
    sort_order: number;
    created_at: string;
    updated_at: string;
    owner_divisi?: Divisi | null;
}

export interface DataDictionaryTemplate {
    id: number;
    entity_type: EntityType;
    version: number;
    name: string;
    description?: string | null;
    instansi_id?: number | null;
    is_active: boolean;
    created_by?: number | null;
    created_at: string;
    updated_at: string;
    instansi?: Instansi | null;
    columns?: DataDictionaryColumn[];
}

export interface SuggestionDictionary {
    id: number;
    entity_type: EntityType;
    scope?: 'column' | 'value';
    source_term: string;
    raw_terms?: string[];
    target_column_key: string;
    instansi_id?: number | null;
    status: SuggestionStatus;
    approved_by?: number | null;
    created_at: string;
    updated_at: string;
    instansi?: Instansi | null;
    approver?: User | null;
}

export interface MasterRelation {
    id: number;
    source_master_id: number;
    target_master_id: number;
    relation_type: string;
    created_at: string;
    updated_at: string;
    target_master?: MasterRecord | null;
}

export interface MasterRecordLineage {
    batch_id?: number | null;
    period_month?: string | null;
    source_type?: string | null;
    file_name?: string | null;
    divisi_code?: string | null;
    divisi_name?: string | null;
    instansi_name?: string | null;
    template_name?: string | null;
    template_version?: number | null;
    uploader_name?: string | null;
    submitted_at?: string | null;
    published_at?: string | null;
    row_number?: number | null;
}

export interface MasterRecord {
    id: number;
    instansi_id: number;
    owner_divisi_id?: number | null;
    entity_type: EntityType;
    master_code: string;
    name: string;
    attributes: Record<string, unknown>;
    sensitive_attributes?: Record<string, unknown> | null;
    has_sensitive?: boolean;
    parent_master_id?: number | null;
    status: MasterStatus;
    source_submission_id?: number | null;
    published_by?: number | null;
    published_at?: string | null;
    created_at: string;
    updated_at: string;
    instansi?: Instansi | null;
    owner_divisi?: Divisi | null;
    relations?: MasterRelation[];
    lineage?: MasterRecordLineage | null;
}

export interface ImportBatch {
    id: number;
    instansi_id: number;
    divisi_id: number;
    uploaded_by: number;
    entity_type: EntityType;
    template_id: number;
    period_month: string;
    file_name?: string | null;
    source_type: 'csv' | 'xlsx' | 'form' | 'hardfile' | 'integration';
    wizard_step?: number;
    source_headers?: string[] | null;
    column_mapping?: Record<string, string> | null;
    status: BatchStatus;
    total_rows: number;
    valid_rows: number;
    flagged_rows: number;
    published_rows: number;
    submitted_at?: string | null;
    review_started_at?: string | null;
    review_started_by?: number | null;
    cancelled_at?: string | null;
    cancelled_by?: number | null;
    cancel_reason?: string | null;
    created_at: string;
    updated_at: string;
    instansi?: Instansi | null;
    divisi?: Divisi | null;
    uploader?: User | null;
    template?: DataDictionaryTemplate | null;
}

export type ColumnDetectionMethod = 'exact' | 'dictionary' | 'typo' | 'abbreviation' | 'similar' | 'none';

export interface ColumnCandidate {
    column_key: string;
    display_label: string;
    confidence: number;
    method: ColumnDetectionMethod;
}

export interface ColumnDetection {
    header: string;
    method: ColumnDetectionMethod;
    column_key?: string;
    display_label?: string;
    confidence: number;
    reason: string;
    auto_apply: boolean;
    ambiguous: boolean;
    candidates?: ColumnCandidate[];
}

export interface FieldDiff {
    column_key: string;
    label: string;
    old_value?: unknown;
    new_value?: unknown;
    is_sensitive: boolean;
}

export interface SubmissionRow {
    id: number;
    batch_id: number;
    row_number: number;
    master_code?: string | null;
    display_name?: string | null;
    original_raw_data?: Record<string, unknown> | null;
    raw_data: Record<string, unknown>;
    normalized_data?: Record<string, unknown> | null;
    suggested_data?: Record<string, string> | null;
    value_confirmed?: boolean;
    sensitive_data?: Record<string, unknown> | null;
    has_sensitive?: boolean;
    operation_type: 'new' | 'update';
    matched_master_id?: number | null;
    validation_status: RowValidationStatus;
    validation_errors?: string[] | Record<string, string> | null;
    reconciliation_status: ReconciliationStatus;
    conflict_master_id?: number | null;
    conflict_row_id?: number | null;
    anomaly_type?: string | null;
    similarity_score?: number | null;
    diff_summary?: FieldDiff[] | null;
    reviewer_note?: string | null;
    evidence_note?: string | null;
    evidence_file_name?: string | null;
    ocr_extracted_text?: string | null;
    ai_confidence?: number | null;
    ai_reason?: string | null;
    published_master_id?: number | null;
    published_at?: string | null;
    created_at: string;
    updated_at: string;
    batch?: ImportBatch | null;
    conflict_master?: MasterRecord | null;
    conflict_row?: SubmissionRow | null;
    matched_master?: MasterRecord | null;
}

export interface RecapDivisionSummary {
    divisi_id: number;
    divisi_code: string;
    divisi_name: string;
    submitted_batches: number;
    draft_batches?: number;
    draft_batch_id?: number | null;
    total_rows: number;
    validation_flagged_rows?: number;
    published_rows: number;
    conflict_rows: number;
    needs_evidence_rows?: number;
    pending_review_rows?: number;
    is_complete: boolean;
}

export interface RecapSummary {
    period_month: string;
    instansi_id?: number | null;
    instansi_name?: string | null;
    is_complete: boolean;
    counts: Record<EntityType, number>;
    divisions: RecapDivisionSummary[];
}

export interface PeriodReminder {
    id: number;
    instansi_id: number;
    divisi_id: number;
    period_month: string;
    reminder_type: 'incomplete_period' | 'needs_evidence';
    message: string;
    created_by?: number | null;
    read_at?: string | null;
    created_at: string;
    updated_at: string;
    instansi?: Instansi | null;
    divisi?: Divisi | null;
    creator?: User | null;
}

export interface DashboardStats {
    instansi_count?: number;
    divisi_count?: number;
    active_users_count?: number;
    total_batches?: number;
    submitted_batches?: number;
    draft_batches?: number;
    total_published_masters?: number;
    master_counts?: Partial<Record<EntityType, number>>;
    reconciliation_counts?: {
        pending?: number;
        clean?: number;
        conflict?: number;
        needs_evidence?: number;
        approved?: number;
        rejected?: number;
        published?: number;
    };
    period_status?: {
        period_month: string;
        status_label: string;
        is_complete: boolean;
    };
    draft_batches_count?: number;
    needs_fix_count?: number;
    needs_evidence_count?: number;
    pending_review_count?: number;
    duplicate_count?: number;
    value_conflict_count?: number;
    ready_to_publish_count?: number;
    division_completeness?: {
        completed: number;
        total: number;
        percentage: number;
    };
    recent_submissions?: ImportBatch[];
}

export interface SharedProps {
    [key: string]: unknown;
    name: string;
    status?: string | null;
    auth?: {
        user?: User | null;
        can?: AuthCapabilities;
    };
}
