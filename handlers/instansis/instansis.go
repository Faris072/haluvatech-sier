package instansis

import (
	"strings"

	"go.laravel.com/auth"
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/policies"
)

type InstansiFilters struct {
	Search string `json:"search"`
}

type StoreInstansi struct {
	Code     string `json:"code"`
	Name     string `json:"name"`
	Category string `json:"category"`
	IsActive bool   `json:"is_active"`
}

func (StoreInstansi) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageInstansi())
}

func (f *StoreInstansi) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Code, rule.Required, rule.Max(32), model.Unique[models.Instansi]()),
		rule.Field(&f.Name, rule.Required, rule.Max(255)),
		rule.Field(&f.Category, rule.Max(64)),
	)
}

type UpdateInstansi struct {
	Code     string `json:"code"`
	Name     string `json:"name"`
	Category string `json:"category"`
	IsActive bool   `json:"is_active"`

	instansi models.Instansi
}

func (UpdateInstansi) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageInstansi())
}

func (f *UpdateInstansi) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Code, rule.Required, rule.Max(32), model.Unique[models.Instansi]().Ignore(&f.instansi)),
		rule.Field(&f.Name, rule.Required, rule.Max(255)),
		rule.Field(&f.Category, rule.Max(64)),
	)
}

func Index(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageInstansi()); err != nil {
		return web.Fail(err)
	}

	filters, err := r.Query[InstansiFilters]()
	if err != nil {
		return web.Fail(err)
	}

	query := model.Query[models.Instansi]().WithCount("divisis")
	if filters.Search != "" {
		pattern := "%" + filters.Search + "%"
		query = query.WhereGroup(func(q *model.Builder[models.Instansi]) *model.Builder[models.Instansi] {
			return q.WhereLike("code", pattern, false).
				OrWhereLike("name", pattern, false).
				OrWhereLike("category", pattern, false)
		})
	}

	instansis, err := query.OrderBy("code").OrderBy("id").Paginate(r, r.Page(15))
	if err != nil {
		return web.Fail(err)
	}

	return inertia.Render("Instansi/Index", inertia.Props{
		"instansis": instansis,
		"filters":   filters,
	})
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[StoreInstansi]()
	if err != nil {
		return web.Fail(err)
	}

	category := strings.TrimSpace(form.Category)
	if category == "" {
		category = "Kawasan Industri"
	}

	instansi := models.Instansi{
		Code:     form.Code,
		Name:     form.Name,
		Category: category,
		IsActive: form.IsActive,
	}
	if err := model.Create(r, &instansi); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "instansi.created", "instansi", &instansi.ID, nil, map[string]any{
		"code":      instansi.Code,
		"name":      instansi.Name,
		"category":  instansi.Category,
		"is_active": instansi.IsActive,
	}, nil)

	inertia.Flash(r, "toast", "Kawasan / Instansi berhasil ditambahkan.")

	return web.Back()
}

func Update(r *web.Request) *web.Response {
	instansi, err := model.FromRoute[models.Instansi](r, "instansi")
	if err != nil {
		return web.Fail(err)
	}

	form := UpdateInstansi{instansi: instansi}
	if err := r.ValidateInto(&form); err != nil {
		return web.Fail(err)
	}

	oldValues := map[string]any{
		"code":      instansi.Code,
		"name":      instansi.Name,
		"category":  instansi.Category,
		"is_active": instansi.IsActive,
	}

	category := strings.TrimSpace(form.Category)
	if category == "" {
		category = instansi.Category
		if category == "" {
			category = "Kawasan Industri"
		}
	}

	instansi.Code = form.Code
	instansi.Name = form.Name
	instansi.Category = category
	instansi.IsActive = form.IsActive
	if err := model.Save(r, &instansi); err != nil {
		return web.Fail(err)
	}

	newValues := map[string]any{
		"code":      instansi.Code,
		"name":      instansi.Name,
		"category":  instansi.Category,
		"is_active": instansi.IsActive,
	}
	_ = actions.RecordAudit(r, models.CurrentUser(r), "instansi.updated", "instansi", &instansi.ID, oldValues, newValues, nil)

	inertia.Flash(r, "toast", "Kawasan / Instansi berhasil diperbarui.")

	return web.Back()
}

func Destroy(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageInstansi()); err != nil {
		return web.Fail(err)
	}

	instansi, err := model.FromRoute[models.Instansi](r, "instansi")
	if err != nil {
		return web.Fail(err)
	}

	oldValues := map[string]any{
		"code":      instansi.Code,
		"name":      instansi.Name,
		"category":  instansi.Category,
		"is_active": instansi.IsActive,
	}

	if err := model.Delete(r, &instansi); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "instansi.deleted", "instansi", &instansi.ID, oldValues, nil, nil)

	inertia.Flash(r, "toast", "Kawasan / Instansi berhasil dihapus.")

	return web.Back()
}
