package models

import "time"

const (
	ReminderIncompletePeriod = "incomplete_period"
	ReminderNeedsEvidence    = "needs_evidence"
)

type PeriodReminder struct {
	ID           int64      `json:"id"`
	InstansiID   int64      `json:"instansi_id"`
	DivisiID     int64      `json:"divisi_id"`
	PeriodMonth  string     `json:"period_month"`
	ReminderType string     `json:"reminder_type"`
	Message      string     `json:"message"`
	CreatedBy    *int64     `json:"created_by"`
	ReadAt       *time.Time `json:"read_at"`
	CreatedAt    time.Time  `json:"created_at"`
	UpdatedAt    time.Time  `json:"updated_at"`

	Instansi *Instansi `json:"instansi,omitzero" model:"belongs_to"`
	Divisi   *Divisi   `json:"divisi,omitzero" model:"belongs_to"`
	Creator  *User     `json:"creator,omitzero" model:"belongs_to,foreign_key=created_by"`
}
