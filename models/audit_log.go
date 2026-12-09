package models

import (
	"time"

	"go.laravel.com/db"
)

type AuditLog struct {
	ID         int64                    `json:"id"`
	ActorID    *int64                   `json:"actor_id"`
	Action     string                   `json:"action"`
	TargetType string                   `json:"target_type"`
	TargetID   *int64                   `json:"target_id"`
	OldValues  *db.JSON[map[string]any] `json:"old_values"`
	NewValues  *db.JSON[map[string]any] `json:"new_values"`
	Reason     *string                  `json:"reason"`
	CreatedAt  time.Time                `json:"created_at"`

	Actor *User `json:"actor,omitzero" model:"belongs_to,foreign_key=actor_id"`
}
