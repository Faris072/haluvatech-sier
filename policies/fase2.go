package policies

import (
	"context"

	"go.laravel.com/auth"

	"app/models"
)

func ManageDictionary() auth.Ability[models.User] {
	return func(_ context.Context, user *models.User) error {
		return auth.Allow(user != nil && user.IsActive && user.IsAdminOrTI())
	}
}

func ViewMasterData() auth.Ability[models.User] {
	return func(_ context.Context, user *models.User) error {
		return auth.Allow(user != nil && user.IsActive)
	}
}

func SubmitData() auth.Ability[models.User] {
	return func(_ context.Context, user *models.User) error {
		if user == nil || !user.IsActive {
			return auth.Allow(false)
		}
		if user.IsTI() {
			return nil
		}
		if user.HasRole(models.RolePicDivisi) && user.DivisiID != nil && user.InstansiID != nil {
			return nil
		}
		return auth.Allow(false)
	}
}

func AccessBatch(batch models.ImportBatch) auth.Ability[models.User] {
	return func(_ context.Context, user *models.User) error {
		if user == nil || !user.IsActive {
			return auth.Allow(false)
		}
		if user.IsTI() {
			return nil
		}
		if user.HasRole(models.RoleAdmin) {
			if user.InstansiID == nil || *user.InstansiID == batch.InstansiID {
				return nil
			}
			return auth.Allow(false)
		}
		if user.HasRole(models.RolePicDivisi) && user.DivisiID != nil && *user.DivisiID == batch.DivisiID {
			return nil
		}
		if user.HasRole(models.RolePicMaster) && user.InstansiID != nil && *user.InstansiID == batch.InstansiID {
			return nil
		}
		return auth.Allow(false)
	}
}

func ReconcileData() auth.Ability[models.User] {
	return func(_ context.Context, user *models.User) error {
		return auth.Allow(user != nil && user.IsActive && (user.IsTI() || user.HasRole(models.RolePicMaster)))
	}
}

func SubmitEvidence(batch models.ImportBatch) auth.Ability[models.User] {
	return func(_ context.Context, user *models.User) error {
		if user == nil || !user.IsActive {
			return auth.Allow(false)
		}
		if user.IsTI() {
			return nil
		}
		if user.HasRole(models.RolePicDivisi) && user.DivisiID != nil && *user.DivisiID == batch.DivisiID {
			return nil
		}
		return auth.Allow(false)
	}
}

func ViewSubmissionFlow() auth.Ability[models.User] {
	return func(_ context.Context, user *models.User) error {
		if user == nil || !user.IsActive {
			return auth.Allow(false)
		}
		if user.IsAdminOrTI() {
			return nil
		}
		if user.HasRole(models.RolePicDivisi) && user.DivisiID != nil && user.InstansiID != nil {
			return nil
		}
		if user.HasRole(models.RolePicMaster) && user.InstansiID != nil {
			return nil
		}
		return auth.Allow(false)
	}
}

func SendReminders() auth.Ability[models.User] {
	return func(_ context.Context, user *models.User) error {
		return auth.Allow(user != nil && user.IsActive && (user.IsAdminOrTI() || user.HasRole(models.RolePicMaster)))
	}
}

func ViewRecap() auth.Ability[models.User] {
	return func(_ context.Context, user *models.User) error {
		return auth.Allow(user != nil && user.IsActive)
	}
}
