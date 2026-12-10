package models

import "time"

type Instansi struct {
	ID        int64     `json:"id"`
	Code      string    `json:"code"`
	Name      string    `json:"name"`
	Category  string    `json:"category" db:",default"`
	IsActive  bool      `json:"is_active" db:",default"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`

	Divisis      []Divisi `json:"divisis,omitzero" model:"has_many"`
	DivisisCount *int     `json:"divisis_count,omitzero" model:"count"`
}
