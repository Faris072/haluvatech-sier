package models

import "time"

type Kavling struct {
	ID         int64     `json:"id"`
	InstansiID *int64    `json:"instansi_id"`
	Code       string    `json:"code"`
	Name       *string   `json:"name"`
	IsActive   bool      `json:"is_active" db:",default"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`

	Instansi *Instansi `json:"instansi,omitzero" model:"belongs_to"`
}
