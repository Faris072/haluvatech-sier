package policies

import (
	"context"

	"go.laravel.com/auth"

	"app/models"
)

func ViewAnyAuditLog() auth.Ability[models.User] {
	return func(_ context.Context, user *models.User) error {
		return auth.Allow(user.IsAdminOrTI())
	}
}
