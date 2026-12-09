package policies

import (
	"context"

	"go.laravel.com/auth"

	"app/models"
)

func ViewAnyUser() auth.Ability[models.User] {
	return func(_ context.Context, user *models.User) error {
		return auth.Allow(user.IsAdminOrTI())
	}
}

func CreateUser() auth.Ability[models.User] {
	return func(_ context.Context, user *models.User) error {
		return auth.Allow(user.IsAdminOrTI())
	}
}

func UpdateUser(target *models.User) auth.Ability[models.User] {
	return func(_ context.Context, user *models.User) error {
		if !user.IsAdminOrTI() {
			return auth.Allow(false)
		}
		if target.IsTI() && !user.IsTI() {
			return auth.Deny("Hanya TI yang dapat mengubah akun TI.")
		}

		return nil
	}
}

func DeleteUser(target *models.User) auth.Ability[models.User] {
	return func(_ context.Context, user *models.User) error {
		if !user.IsAdminOrTI() {
			return auth.Allow(false)
		}
		if target.IsTI() && !user.IsTI() {
			return auth.Deny("Hanya TI yang dapat menghapus akun TI.")
		}
		if user.ID == target.ID {
			return auth.Deny("Anda tidak dapat menonaktifkan akun sendiri.")
		}

		return nil
	}
}
