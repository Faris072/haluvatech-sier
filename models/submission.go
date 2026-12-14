package models

import (
	"time"

	"go.laravel.com/db"
)

type BatchStatus = string

const (
	BatchDraft              BatchStatus = "draft"
	BatchSubmitted          BatchStatus = "submitted"
	BatchPartiallyPublished BatchStatus = "partially_published"
	BatchPublished          BatchStatus = "published"
	BatchRejected           BatchStatus = "rejected"
)

type RowValidationStatus = string

const (
	RowValid   RowValidationStatus = "valid"
	RowFlagged RowValidationStatus = "flagged"
)

type ReconciliationStatus = string

const (
	ReconcilePending       ReconciliationStatus = "pending"
	ReconcileClean         ReconciliationStatus = "clean"
	ReconcileConflict      ReconciliationStatus = "conflict"
	ReconcileNeedsEvidence ReconciliationStatus = "needs_evidence"
	ReconcileApproved      ReconciliationStatus = "approved"
	ReconcileRejected      ReconciliationStatus = "rejected"
	ReconcilePublished     ReconciliationStatus = "published"
)

const (
	AnomalyIntraDuplicate  = "intra_duplicate"
	AnomalyInterDuplicate  = "inter_duplicate"
	AnomalyValueAnomaly    = "value_anomaly"
	AnomalyUnregisteredRef = "unregistered_ref"
)

const (
	SourceHardfile    = "hardfile"
	SourceIntegration = "integration"
)

type ImportBatch struct {
	ID            int64                       `json:"id"`
	InstansiID    int64                       `json:"instansi_id"`
	DivisiID      int64                       `json:"divisi_id"`
	UploadedBy    int64                       `json:"uploaded_by"`
	EntityType    EntityType                  `json:"entity_type"`
	TemplateID    int64                       `json:"template_id"`
	PeriodMonth   string                      `json:"period_month"`
	FileName      *string                     `json:"file_name"`
	FilePath      *string                     `json:"-"`
	FileMime      *string                     `json:"file_mime"`
	SourceType    string                      `json:"source_type"`
	SourceHeaders *db.JSON[[]string]          `json:"source_headers"`
	ColumnMapping *db.JSON[map[string]string] `json:"column_mapping"`
	Status        BatchStatus                 `json:"status" db:",default"`
	WizardStep    int                         `json:"wizard_step" db:",default"`
	TotalRows     int                         `json:"total_rows" db:",default"`
	ValidRows     int                         `json:"valid_rows" db:",default"`
	FlaggedRows   int                         `json:"flagged_rows" db:",default"`
	PublishedRows   int        `json:"published_rows" db:",default"`
	SubmittedAt     *time.Time `json:"submitted_at"`
	ReviewStartedAt *time.Time `json:"review_started_at"`
	ReviewStartedBy *int64     `json:"review_started_by"`
	CancelledAt     *time.Time `json:"cancelled_at"`
	CancelledBy     *int64     `json:"cancelled_by"`
	CancelReason    *string    `json:"cancel_reason"`
	CreatedAt       time.Time  `json:"created_at"`
	UpdatedAt     time.Time                   `json:"updated_at"`

	Instansi *Instansi               `json:"instansi,omitzero" model:"belongs_to"`
	Divisi   *Divisi                 `json:"divisi,omitzero" model:"belongs_to"`
	Uploader *User                   `json:"uploader,omitzero" model:"belongs_to,foreign_key=uploaded_by"`
	Template *DataDictionaryTemplate `json:"template,omitzero" model:"belongs_to,foreign_key=template_id"`
	Rows     []SubmissionRow         `json:"rows,omitzero" model:"has_many,foreign_key=batch_id"`
}

type FieldDiff struct {
	ColumnKey   string `json:"column_key"`
	Label       string `json:"label"`
	OldValue    any    `json:"old_value"`
	NewValue    any    `json:"new_value"`
	IsSensitive bool   `json:"is_sensitive"`
}

type SubmissionRow struct {
	ID                   int64                    `json:"id"`
	BatchID              int64                    `json:"batch_id"`
	RowNumber            int                      `json:"row_number"`
	OriginalRawData      *db.JSON[map[string]any] `json:"original_raw_data"`
	OriginalIsBackfilled bool                     `json:"original_is_backfilled" db:",default"`
	RawData              db.JSON[map[string]any]  `json:"raw_data"`
	NormalizedData       *db.JSON[map[string]any] `json:"normalized_data"`
	SensitiveData        *db.JSON[map[string]any] `json:"sensitive_data"`
	SuggestedData        *db.JSON[map[string]string] `json:"suggested_data"`
	ValueConfirmed       bool                     `json:"value_confirmed" db:",default"`
	OperationType        string                   `json:"operation_type" db:",default"`
	MatchedMasterID      *int64                   `json:"matched_master_id"`
	ValidationStatus     RowValidationStatus      `json:"validation_status" db:",default"`
	ValidationErrors     *db.JSON[[]string]       `json:"validation_errors"`
	ReconciliationStatus ReconciliationStatus     `json:"reconciliation_status" db:",default"`
	ConflictMasterID     *int64                   `json:"conflict_master_id"`
	SimilarityScore      *float64                 `json:"similarity_score"`
	DiffSummary          *db.JSON[[]FieldDiff]    `json:"diff_summary"`
	ReviewerNote         *string                  `json:"reviewer_note"`
	EvidenceNote         *string                  `json:"evidence_note"`
	EvidenceFileName     *string                  `json:"evidence_file_name"`
	EvidenceFilePath     *string                  `json:"-"`
	OCRExtractedText     *string                  `json:"ocr_extracted_text"`
	AIConfidence         *float64                 `json:"ai_confidence"`
	AIReason             *string                  `json:"ai_reason"`
	MasterCode           *string                  `json:"master_code"`
	DisplayName          *string                  `json:"display_name"`
	ConflictRowID        *int64                   `json:"conflict_row_id"`
	AnomalyType          *string                  `json:"anomaly_type"`
	PublishedMasterID    *int64                   `json:"published_master_id"`
	PublishedAt          *time.Time               `json:"published_at"`
	TenantID             *int64                   `json:"tenant_id"`
	DivisiID             *int64                   `json:"divisi_id"`
	KavlingID            *int64                   `json:"kavling_id"`
	HasSensitive         bool                     `json:"has_sensitive" db:"-"`
	CreatedAt            time.Time                `json:"created_at"`
	UpdatedAt            time.Time                `json:"updated_at"`

	Batch           *ImportBatch   `json:"batch,omitzero" model:"belongs_to,foreign_key=batch_id"`
	MatchedMaster   *MasterRecord  `json:"matched_master,omitzero" model:"belongs_to,foreign_key=matched_master_id"`
	ConflictMaster  *MasterRecord  `json:"conflict_master,omitzero" model:"belongs_to,foreign_key=conflict_master_id"`
	ConflictRow     *SubmissionRow `json:"conflict_row,omitzero" model:"belongs_to,foreign_key=conflict_row_id"`
	PublishedMaster *MasterRecord  `json:"published_master,omitzero" model:"belongs_to,foreign_key=published_master_id"`
}
