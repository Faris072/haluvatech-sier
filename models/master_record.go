package models

import (
	"time"

	"go.laravel.com/db"
)

type MasterStatus = string

const (
	MasterPublished MasterStatus = "published"
	MasterArchived  MasterStatus = "archived"
)

type MasterRecord struct {
	ID                  int64                    `json:"id"`
	InstansiID          int64                    `json:"instansi_id"`
	OwnerDivisiID       *int64                   `json:"owner_divisi_id"`
	TemplateID          *int64                   `json:"template_id"`
	TenantID            *int64                   `json:"tenant_id"`
	KavlingID           *int64                   `json:"kavling_id"`
	EntityType          EntityType               `json:"entity_type"`
	MasterCode          string                   `json:"master_code"`
	Name                string                   `json:"name"`
	Attributes          db.JSON[map[string]any]  `json:"attributes"`
	SensitiveAttributes *db.JSON[map[string]any] `json:"sensitive_attributes"`
	HasSensitive        bool                     `json:"has_sensitive" db:"-"`
	ParentMasterID      *int64                   `json:"parent_master_id"`
	Status              MasterStatus             `json:"status" db:",default"`
	SourceSubmissionID  *int64                   `json:"source_submission_id"`
	PublishedBy         *int64                   `json:"published_by"`
	PublishedAt         *time.Time               `json:"published_at"`
	CreatedAt           time.Time                `json:"created_at"`
	UpdatedAt           time.Time                `json:"updated_at"`

	Instansi     *Instansi     `json:"instansi,omitzero" model:"belongs_to"`
	OwnerDivisi  *Divisi       `json:"owner_divisi,omitzero" model:"belongs_to,foreign_key=owner_divisi_id"`
	ParentMaster *MasterRecord `json:"parent_master,omitzero" model:"belongs_to,foreign_key=parent_master_id"`
	Publisher    *User         `json:"publisher,omitzero" model:"belongs_to,foreign_key=published_by"`
}

type MasterRelation struct {
	ID             int64     `json:"id"`
	SourceMasterID int64     `json:"source_master_id"`
	TargetMasterID int64     `json:"target_master_id"`
	RelationType   string    `json:"relation_type"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`

	SourceMaster *MasterRecord `json:"source_master,omitzero" model:"belongs_to,foreign_key=source_master_id"`
	TargetMaster *MasterRecord `json:"target_master,omitzero" model:"belongs_to,foreign_key=target_master_id"`
}
