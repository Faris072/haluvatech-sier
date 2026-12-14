package users

import (
	"strings"

	"go.laravel.com/auth"
	"go.laravel.com/hash"
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/policies"
)

type UserFilters struct {
	Search     string `json:"search"`
	Role       string `json:"role"`
	InstansiID *int64 `json:"instansi_id"`
	Sort       string `json:"sort"`
	Dir        string `json:"dir"`
}

type StoreUser struct {
	Name             string      `json:"name"`
	Email            string      `json:"email" transform:"lowercase"`
	Password         string      `json:"password"`
	Role             models.Role `json:"role"`
	InstansiID       *int64      `json:"instansi_id"`
	DivisiID         *int64      `json:"divisi_id"`
	CanViewSensitive bool        `json:"can_view_sensitive"`
	IsActive         bool        `json:"is_active"`
}

func (StoreUser) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.CreateUser())
}

func (f *StoreUser) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Name, rule.Required, rule.Max(255)),
		rule.Field(&f.Email, rule.Required, rule.Email, rule.Max(255), model.Unique[models.User]()),
		rule.Field(&f.Password, rule.Required, rule.Min(8), hash.Password),
		rule.Field(&f.Role, rule.Required, rule.In(models.RolePicDivisi, models.RolePicMaster, models.RoleAdmin, models.RoleTI)),
		rule.Field(&f.InstansiID, model.Exists[models.Instansi]()),
		rule.Field(&f.DivisiID, model.Exists[models.Divisi]()),
	)
}

type UpdateUser struct {
	Name             string      `json:"name"`
	Email            string      `json:"email" transform:"lowercase"`
	Password         *string     `json:"password"`
	Role             models.Role `json:"role"`
	InstansiID       *int64      `json:"instansi_id"`
	DivisiID         *int64      `json:"divisi_id"`
	CanViewSensitive bool        `json:"can_view_sensitive"`
	IsActive         bool        `json:"is_active"`

	target models.User
}

func (f *UpdateUser) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.UpdateUser(&f.target))
}

func (f *UpdateUser) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Name, rule.Required, rule.Max(255)),
		rule.Field(&f.Email, rule.Required, rule.Email, rule.Max(255), model.Unique[models.User]().Ignore(&f.target)),
		rule.Field(&f.Password, rule.Min(8), hash.Password),
		rule.Field(&f.Role, rule.Required, rule.In(models.RolePicDivisi, models.RolePicMaster, models.RoleAdmin, models.RoleTI)),
		rule.Field(&f.InstansiID, model.Exists[models.Instansi]()),
		rule.Field(&f.DivisiID, model.Exists[models.Divisi]()),
	)
}

func Index(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ViewAnyUser()); err != nil {
		return web.Fail(err)
	}

	filters, err := r.Query[UserFilters]()
	if err != nil {
		return web.Fail(err)
	}

	query := model.Query[models.User]().With("instansi", "divisi")
	if filters.Search != "" {
		pattern := "%" + filters.Search + "%"
		query = query.WhereGroup(func(q *model.Builder[models.User]) *model.Builder[models.User] {
			return q.WhereLike("name", pattern, false).OrWhereLike("email", pattern, false)
		})
	}
	if filters.Role != "" {
		query = query.WhereEq("role", filters.Role)
	}
	if filters.InstansiID != nil && *filters.InstansiID > 0 {
		query = query.WhereEq("instansi_id", *filters.InstansiID)
	}

	switch filters.Sort {
	case "name":
		if strings.EqualFold(filters.Dir, "desc") {
			query = query.OrderByDesc("name")
		} else {
			query = query.OrderBy("name")
		}
	case "email":
		if strings.EqualFold(filters.Dir, "desc") {
			query = query.OrderByDesc("email")
		} else {
			query = query.OrderBy("email")
		}
	case "role":
		if strings.EqualFold(filters.Dir, "desc") {
			query = query.OrderByDesc("role")
		} else {
			query = query.OrderBy("role")
		}
	case "status":
		if strings.EqualFold(filters.Dir, "desc") {
			query = query.OrderBy("is_active")
		} else {
			query = query.OrderByDesc("is_active")
		}
	}

	users, err := query.OrderBy("id").Paginate(r, r.Page(15))
	if err != nil {
		return web.Fail(err)
	}

	// Compute global dataset statistics across all matching users (ignoring pagination and role tab)
	statsBase := model.Query[models.User]()
	if filters.Search != "" {
		pattern := "%" + filters.Search + "%"
		statsBase = statsBase.WhereGroup(func(q *model.Builder[models.User]) *model.Builder[models.User] {
			return q.WhereLike("name", pattern, false).OrWhereLike("email", pattern, false)
		})
	}
	if filters.InstansiID != nil && *filters.InstansiID > 0 {
		statsBase = statsBase.WhereEq("instansi_id", *filters.InstansiID)
	}
	allMatchingUsers, err := statsBase.Get(r)
	if err != nil {
		return web.Fail(err)
	}
	userStats := map[string]int{
		"all":        len(allMatchingUsers),
		"admin":      0,
		"ti":         0,
		"pic_divisi": 0,
		"pic_master": 0,
		"active":     0,
		"inactive":   0,
	}
	for _, u := range allMatchingUsers {
		switch u.Role {
		case models.RoleAdmin:
			userStats["admin"]++
		case models.RoleTI:
			userStats["ti"]++
		case models.RolePicDivisi:
			userStats["pic_divisi"]++
		case models.RolePicMaster:
			userStats["pic_master"]++
		}
		if u.IsActive {
			userStats["active"]++
		} else {
			userStats["inactive"]++
		}
	}

	instansis, err := model.Query[models.Instansi]().OrderBy("code").OrderBy("id").Get(r)
	if err != nil {
		return web.Fail(err)
	}

	var divisis []models.Divisi
	sierConfigError := ""
	if sierID, sierErr := actions.DefaultSIERInstansiID(r); sierErr != nil {
		divisis = []models.Divisi{}
		sierConfigError = sierErr.Error()
	} else {
		divisis, err = model.Query[models.Divisi]().
			WhereEq("is_active", true).
			WhereEq("instansi_id", sierID).
			OrderBy("code").
			OrderBy("id").
			Get(r)
		if err != nil {
			return web.Fail(err)
		}
	}

	return inertia.Render("Users/Index", inertia.Props{
		"users":           users,
		"stats":           userStats,
		"instansis":       instansis,
		"divisis":         divisis,
		"sierConfigError": sierConfigError,
		"filters":         filters,
	})
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[StoreUser]()
	if err != nil {
		return web.Fail(err)
	}

	actor := models.CurrentUser(r)
	if form.Role == models.RoleTI && !actor.IsTI() {
		return web.Fail(auth.Deny("Hanya TI yang dapat membuat akun TI."))
	}
	if form.Role == models.RolePicDivisi && (form.DivisiID == nil || *form.DivisiID == 0) {
		return web.Invalid("divisi_id", "Divisi wajib dipilih untuk PIC Divisi.")
	}
	if form.Role != models.RolePicDivisi {
		form.DivisiID = nil
	}

	if form.InstansiID == nil || *form.InstansiID == 0 {
		sierID, err := actions.DefaultSIERInstansiID(r)
		if err != nil {
			return web.Invalid("instansi_id", err.Error())
		}
		form.InstansiID = &sierID
		if form.DivisiID != nil {
			div, err := model.Find[models.Divisi](r, *form.DivisiID)
			if err != nil {
				return web.Invalid("divisi_id", "Divisi tidak ditemukan.")
			}
			if div.InstansiID != sierID {
				return web.Invalid("divisi_id", "Divisi yang dipilih bukan bagian dari kawasan SIER aktif.")
			}
			if !div.IsActive {
				return web.Invalid("divisi_id", "Divisi yang diarsipkan tidak dapat ditugaskan ke pengguna baru.")
			}
		}
	} else if form.DivisiID != nil {
		div, err := model.Find[models.Divisi](r, *form.DivisiID)
		if err != nil {
			return web.Invalid("divisi_id", "Divisi tidak ditemukan.")
		}
		if !div.IsActive {
			return web.Invalid("divisi_id", "Divisi yang diarsipkan tidak dapat ditugaskan ke pengguna baru.")
		}
	}

	if resp := validateDivisiBelongsToInstansi(r, form.InstansiID, form.DivisiID); resp != nil {
		return resp
	}

	hashed, err := hash.Make(r, form.Password)
	if err != nil {
		return web.Fail(err)
	}

	user := models.User{
		Name:             form.Name,
		Email:            form.Email,
		Password:         hashed,
		Role:             form.Role,
		InstansiID:       form.InstansiID,
		DivisiID:         form.DivisiID,
		CanViewSensitive: form.CanViewSensitive,
		IsActive:         form.IsActive,
	}
	if err := model.Create(r, &user); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, actor, "user.created", "user", &user.ID, nil, auditUserSnapshot(&user), nil)

	inertia.Flash(r, "toast", "Pengguna berhasil ditambahkan.")

	return web.Back()
}

func Update(r *web.Request) *web.Response {
	target, err := model.FromRoute[models.User](r, "user")
	if err != nil {
		return web.Fail(err)
	}

	form := UpdateUser{target: target}
	if err := r.ValidateInto(&form); err != nil {
		return web.Fail(err)
	}

	actor := models.CurrentUser(r)
	if actor.ID == target.ID && !form.IsActive {
		return web.Invalid("is_active", "Tidak dapat menonaktifkan akun sendiri.")
	}
	if form.Role == models.RoleTI && !actor.IsTI() {
		return web.Fail(auth.Deny("Hanya TI yang dapat menetapkan role TI."))
	}
	if form.Role == models.RolePicDivisi && (form.DivisiID == nil || *form.DivisiID == 0) {
		return web.Invalid("divisi_id", "Divisi wajib dipilih untuk PIC Divisi.")
	}
	if form.Role != models.RolePicDivisi {
		form.DivisiID = nil
	}

	if form.DivisiID != nil {
		div, err := model.Find[models.Divisi](r, *form.DivisiID)
		if err != nil {
			return web.Invalid("divisi_id", "Divisi tidak ditemukan.")
		}
		unchangedDivisi := target.DivisiID != nil && *target.DivisiID == *form.DivisiID
		if !unchangedDivisi {
			sierID, sierErr := actions.DefaultSIERInstansiID(r)
			if sierErr != nil {
				return web.Invalid("divisi_id", sierErr.Error())
			}
			if div.InstansiID != sierID {
				return web.Invalid("divisi_id", "Divisi yang dipilih bukan bagian dari kawasan SIER aktif.")
			}
			if !div.IsActive {
				return web.Invalid("divisi_id", "Divisi yang diarsipkan tidak dapat dipilih sebagai penugasan baru.")
			}
		}
	}
	if form.InstansiID == nil {
		form.InstansiID = target.InstansiID
	}

	if resp := validateDivisiBelongsToInstansi(r, form.InstansiID, form.DivisiID); resp != nil {
		return resp
	}

	oldValues := auditUserSnapshot(&target)

	target.Name = form.Name
	target.Email = form.Email
	target.Role = form.Role
	target.InstansiID = form.InstansiID
	target.DivisiID = form.DivisiID
	target.CanViewSensitive = form.CanViewSensitive
	target.IsActive = form.IsActive

	if form.Password != nil && *form.Password != "" {
		hashed, err := hash.Make(r, *form.Password)
		if err != nil {
			return web.Fail(err)
		}
		target.Password = hashed
	}

	if err := model.Save(r, &target); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, actor, "user.updated", "user", &target.ID, oldValues, auditUserSnapshot(&target), nil)

	inertia.Flash(r, "toast", "Pengguna berhasil diperbarui.")

	return web.Back()
}

func Destroy(r *web.Request) *web.Response {
	target, err := model.FromRoute[models.User](r, "user")
	if err != nil {
		return web.Fail(err)
	}

	if err := auth.Authorize(r, policies.DeleteUser(&target)); err != nil {
		return web.Fail(err)
	}

	oldActive := target.IsActive
	target.IsActive = false
	if err := model.Save(r, &target); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(
		r,
		models.CurrentUser(r),
		"user.deactivated",
		"user",
		&target.ID,
		map[string]any{"is_active": oldActive},
		map[string]any{"is_active": false},
		nil,
	)

	inertia.Flash(r, "toast", "Pengguna berhasil dinonaktifkan.")

	return web.Back()
}

func validateDivisiBelongsToInstansi(r *web.Request, instansiID, divisiID *int64) *web.Response {
	if divisiID == nil {
		return nil
	}
	if instansiID == nil {
		return web.Invalid("divisi_id", "Instansi harus dipilih jika divisi diisi.")
	}

	exists, err := model.Query[models.Divisi]().
		WhereEq("id", *divisiID).
		WhereEq("instansi_id", *instansiID).
		Exists(r)
	if err != nil {
		return web.Fail(err)
	}
	if !exists {
		return web.Invalid("divisi_id", "Divisi tidak sesuai dengan instansi yang dipilih.")
	}

	return nil
}

func auditUserSnapshot(user *models.User) map[string]any {
	return map[string]any{
		"name":               user.Name,
		"email":              user.Email,
		"role":               user.Role,
		"instansi_id":        user.InstansiID,
		"divisi_id":          user.DivisiID,
		"can_view_sensitive": user.CanViewSensitive,
		"is_active":          user.IsActive,
	}
}
