package models

import (
	"strings"
	"time"

	"go.laravel.com/db"
)

type EntityType = string

const (
	EntityTenant   EntityType = "tenant"
	EntityAset     EntityType = "aset"
	EntityLokasi   EntityType = "lokasi"
	EntityUtilitas EntityType = "utilitas"
)

var DefaultEntityTypes = []EntityType{
	EntityTenant,
	EntityAset,
	EntityLokasi,
	EntityUtilitas,
}

type ColumnDataType = string

const (
	ColumnTypeString  ColumnDataType = "string"
	ColumnTypeNumber  ColumnDataType = "number"
	ColumnTypeDate    ColumnDataType = "date"
	ColumnTypeBoolean ColumnDataType = "boolean"
	ColumnTypeEnum    ColumnDataType = "enum"
)

type SuggestionStatus = string

const (
	SuggestionApproved    SuggestionStatus = "approved"
	SuggestionAISuggested SuggestionStatus = "ai_suggested"
	SuggestionAmbiguous   SuggestionStatus = "ambiguous"
	SuggestionDisabled    SuggestionStatus = "disabled"
	SuggestionPending     SuggestionStatus = "pending"
	SuggestionRejected    SuggestionStatus = "rejected"
)

const (
	SuggestionScopeColumn = "column"
	SuggestionScopeValue  = "value"
)

var ValidSuggestionScopes = []string{
	SuggestionScopeColumn,
	SuggestionScopeValue,
}

var ValidSuggestionStatuses = []SuggestionStatus{
	SuggestionApproved,
	SuggestionPending,
	SuggestionRejected,
	SuggestionDisabled,
	SuggestionAISuggested,
	SuggestionAmbiguous,
}

func SuggestionStatusLabel(status SuggestionStatus) string {
	switch status {
	case SuggestionApproved:
		return "Disetujui"
	case SuggestionRejected:
		return "Ditolak"
	case SuggestionDisabled:
		return "Nonaktif"
	case SuggestionPending, SuggestionAISuggested, SuggestionAmbiguous:
		return "Menunggu Persetujuan"
	default:
		return "Menunggu Persetujuan"
	}
}

type DataDictionaryTemplate struct {
	ID          int64      `json:"id"`
	EntityType  EntityType `json:"entity_type"`
	Version     int        `json:"version" db:",default"`
	Name        string     `json:"name"`
	Description *string    `json:"description"`
	InstansiID  *int64     `json:"instansi_id"`
	IsActive    bool       `json:"is_active" db:",default"`
	LockedAt    *time.Time `json:"locked_at"`
	CreatedBy   *int64     `json:"created_by"`
	CreatedAt   time.Time  `json:"created_at"`
	UpdatedAt   time.Time  `json:"updated_at"`

	Instansi *Instansi              `json:"instansi,omitzero" model:"belongs_to"`
	Creator  *User                  `json:"creator,omitzero" model:"belongs_to,foreign_key=created_by"`
	Columns  []DataDictionaryColumn `json:"columns,omitzero" model:"has_many,foreign_key=template_id"`
}

type DataDictionaryColumn struct {
	ID              int64                    `json:"id"`
	TemplateID      int64                    `json:"template_id"`
	ColumnKey       string                   `json:"column_key"`
	DisplayLabel    string                   `json:"display_label"`
	DataType        ColumnDataType           `json:"data_type"`
	IsRequired      bool                     `json:"is_required" db:",default"`
	IsUniqueKey     bool                     `json:"is_unique_key" db:",default"`
	IsSensitive     bool                     `json:"is_sensitive" db:",default"`
	IsSystemDefault bool                     `json:"is_system_default" db:",default"`
	ValidationRules *db.JSON[map[string]any] `json:"validation_rules"`
	OwnerDivisiID   *int64                   `json:"owner_divisi_id"`
	RelationTarget  *string                  `json:"relation_target"`
	SortOrder       int                      `json:"sort_order" db:",default"`
	CreatedAt       time.Time                `json:"created_at"`
	UpdatedAt       time.Time                `json:"updated_at"`

	Template    *DataDictionaryTemplate `json:"template,omitzero" model:"belongs_to,foreign_key=template_id"`
	OwnerDivisi *Divisi                 `json:"owner_divisi,omitzero" model:"belongs_to,foreign_key=owner_divisi_id"`
}

type SuggestionDictionary struct {
	ID              int64              `json:"id"`
	EntityType      EntityType         `json:"entity_type"`
	SourceTerm      string             `json:"source_term"`
	RawTerms        *db.JSON[[]string] `json:"raw_terms"`
	TargetColumnKey string             `json:"target_column_key"`
	InstansiID      *int64             `json:"instansi_id"`
	Scope           string             `json:"scope" db:",default"`
	Status          SuggestionStatus   `json:"status" db:",default"`
	ApprovedBy      *int64             `json:"approved_by"`
	CreatedAt       time.Time          `json:"created_at"`
	UpdatedAt       time.Time          `json:"updated_at"`

	Instansi *Instansi `json:"instansi,omitzero" model:"belongs_to"`
	Approver *User     `json:"approver,omitzero" model:"belongs_to,foreign_key=approved_by"`
}

func (SuggestionDictionary) TableName() string {
	return "suggestion_dictionary"
}

type DictionaryCategory struct {
	ID           int64     `json:"id"`
	ColumnKey    string    `json:"column_key"`
	DisplayLabel string    `json:"display_label"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

func (DictionaryCategory) TableName() string {
	return "dictionary_categories"
}

// EffectiveRawTerms returns all non-empty raw terms plus SourceTerm, deduplicated case-insensitively.
func (s SuggestionDictionary) EffectiveRawTerms() []string {
	seen := make(map[string]bool)
	out := make([]string, 0)
	add := func(term string) {
		trimmed := strings.TrimSpace(term)
		if trimmed == "" {
			return
		}
		key := strings.ToLower(trimmed)
		if seen[key] {
			return
		}
		seen[key] = true
		out = append(out, trimmed)
	}
	if s.RawTerms != nil {
		for _, t := range s.RawTerms.V {
			add(t)
		}
	}
	add(s.SourceTerm)
	return out
}
