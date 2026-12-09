package profile

import (
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
)

type UpdateProfile struct {
	Name  string `json:"name"`
	Email string `json:"email" transform:"lowercase"`

	user *models.User
}

func (f *UpdateProfile) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Name, rule.Required, rule.Max(255)),
		rule.Field(&f.Email, rule.Required, rule.Email, rule.Max(255), model.Unique[models.User]().Ignore(f.user)),
	)
}

func Edit(r *web.Request) *web.Response {
	return inertia.Render("Profile/Edit")
}

func Update(r *web.Request) *web.Response {
	user := models.CurrentUser(r)
	form := UpdateProfile{user: user}
	if err := r.ValidateInto(&form); err != nil {
		return web.Fail(err)
	}

	oldValues := map[string]any{
		"name":  user.Name,
		"email": user.Email,
	}

	user.Name = form.Name
	user.Email = form.Email
	if err := model.Save(r, user); err != nil {
		return web.Fail(err)
	}

	newValues := map[string]any{
		"name":  user.Name,
		"email": user.Email,
	}
	_ = actions.RecordAudit(r, user, "profile.updated", "user", &user.ID, oldValues, newValues, nil)

	inertia.Flash(r, "toast", "Profil berhasil diperbarui.")

	return web.Back()
}
