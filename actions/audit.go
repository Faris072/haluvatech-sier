package actions

import (
	"context"
	"maps"

	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/models"
)

func RecordAudit(
	ctx context.Context,
	actor *models.User,
	action string,
	targetType string,
	targetID *int64,
	oldValues map[string]any,
	newValues map[string]any,
	reason *string,
) error {
	var actorID *int64
	if actor != nil {
		actorID = &actor.ID
	}

	entry := models.AuditLog{
		ActorID:    actorID,
		Action:     action,
		TargetType: targetType,
		TargetID:   targetID,
		OldValues:  sanitizeAuditValues(oldValues),
		NewValues:  sanitizeAuditValues(newValues),
		Reason:     reason,
		CreatedAt:  date.Now(ctx),
	}

	return model.Create(ctx, &entry)
}

func sanitizeAuditValues(values map[string]any) *db.JSON[map[string]any] {
	if values == nil {
		return nil
	}

	cleaned := maps.Clone(values)
	delete(cleaned, "password")
	delete(cleaned, "remember_token")

	wrapped := db.NewJSON(cleaned)
	return &wrapped
}
