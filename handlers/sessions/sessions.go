package sessions

import (
	"errors"

	"go.laravel.com/auth"
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/rate"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
)

type Login struct {
	Email    string `json:"email" transform:"lowercase"`
	Password string `json:"password"`
	Remember bool   `json:"remember"`
}

func (f *Login) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Email, rule.Required, rule.Email),
		rule.Field(&f.Password, rule.Required),
	)
}

func Create(r *web.Request) *web.Response {
	return inertia.Render("Auth/Login")
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[Login]()
	if err != nil {
		return web.Fail(err)
	}

	limit := rate.PerMinute(5)
	key := "login:" + form.Email + "|" + r.IP()

	if _, err := rate.Check(r, key, limit); err != nil {
		if tooMany, ok := errors.AsType[*rate.TooManyAttemptsError](err); ok {
			return web.Fail(tooMany.On("email", "Terlalu banyak percobaan login. Silakan coba lagi nanti."))
		}

		return web.Fail(err)
	}

	user, err := auth.Validate[models.User](r, form.Email, form.Password)
	if err != nil {
		return web.Fail(err)
	}
	if user == nil {
		_ = rate.Hit(r, key, limit)

		inactive, checkErr := model.Query[models.User]().
			WhereEq("email", form.Email).
			WhereEq("is_active", false).
			Exists(r)
		if checkErr == nil && inactive {
			return web.Invalid("email", "Akun Anda tidak aktif. Hubungi administrator.")
		}

		return web.Invalid("email", "These credentials do not match our records.")
	}

	_ = rate.Clear(r, key)

	if err := auth.Login(r, user, form.Remember); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, user, "auth.login", "user", &user.ID, nil, nil, nil)

	targetRoute := "dashboard"
	switch user.Role {
	case models.RolePicDivisi:
		if user.DivisiID != nil && user.InstansiID != nil {
			targetRoute = "submissions.index"
		}
	case models.RolePicMaster:
		if user.InstansiID != nil {
			targetRoute = "reconciliation.index"
		}
	}

	return auth.RedirectIntendedRoute(targetRoute)
}

func Destroy(r *web.Request) *web.Response {
	user := models.CurrentUser(r)
	if user != nil {
		_ = actions.RecordAudit(r, user, "auth.logout", "user", &user.ID, nil, nil, nil)
	}

	if err := auth.Logout(r); err != nil {
		return web.Fail(err)
	}

	inertia.ClearHistory(r)

	return web.RedirectRoute("login")
}
