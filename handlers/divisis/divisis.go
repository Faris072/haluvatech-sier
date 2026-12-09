package divisis

import (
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

type DivisiFilters struct {
	Search     string `json:"search"`
	InstansiID *int64 `json:"instansi_id"`
}

type StoreDivisi struct {
	InstansiID int64  `json:"instansi_id"`
	Code       string `json:"code"`
	Name       string `json:"name"`
	IsActive   bool   `json:"is_active"`
}

func (StoreDivisi) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDivisi())
}

func (f *StoreDivisi) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.InstansiID, rule.Required, model.Exists[models.Instansi]()),
		rule.Field(&f.Code, rule.Required, rule.Max(32), model.Unique[models.Divisi]().Where("instansi_id", f.InstansiID)),
		rule.Field(&f.Name, rule.Required, rule.Max(255)),
	)
}

type UpdateDivisi struct {
	InstansiID int64  `json:"instansi_id"`
	Code       string `json:"code"`
	Name       string `json:"name"`
	IsActive   bool   `json:"is_active"`

	divisi models.Divisi
}

func (UpdateDivisi) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDivisi())
}

func (f *UpdateDivisi) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.InstansiID, rule.Required, model.Exists[models.Instansi]()),
		rule.Field(&f.Code, rule.Required, rule.Max(32), model.Unique[models.Divisi]().Ignore(&f.divisi).Where("instansi_id", f.InstansiID)),
		rule.Field(&f.Name, rule.Required, rule.Max(255)),
	)
}

func Index(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDivisi()); err != nil {
		return web.Fail(err)
	}

	filters, err := r.Query[DivisiFilters]()
	if err != nil {
		return web.Fail(err)
	}

	query := model.Query[models.Divisi]().With("instansi")
	if filters.InstansiID != nil && *filters.InstansiID > 0 {
		query = query.WhereEq("instansi_id", *filters.InstansiID)
	}
	if filters.Search != "" {
		pattern := "%" + filters.Search + "%"
		query = query.WhereGroup(func(q *model.Builder[models.Divisi]) *model.Builder[models.Divisi] {
			return q.WhereLike("code", pattern, false).OrWhereLike("name", pattern, false)
		})
	}

	divisis, err := query.OrderBy("id").Paginate(r, r.Page(15))
	if err != nil {
		return web.Fail(err)
	}

	instansis, err := model.Query[models.Instansi]().OrderBy("code").OrderBy("id").Get(r)
	if err != nil {
		return web.Fail(err)
	}

	return inertia.Render("Divisi/Index", inertia.Props{
		"divisis":   divisis,
		"instansis": instansis,
		"filters":   filters,
	})
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[StoreDivisi]()
	if err != nil {
		return web.Fail(err)
	}

	divisi := models.Divisi{
		InstansiID: form.InstansiID,
		Code:       form.Code,
		Name:       form.Name,
		IsActive:   form.IsActive,
	}
	if err := model.Create(r, &divisi); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "divisi.created", "divisi", &divisi.ID, nil, map[string]any{
		"instansi_id": divisi.InstansiID,
		"code":        divisi.Code,
		"name":        divisi.Name,
		"is_active":   divisi.IsActive,
	}, nil)

	inertia.Flash(r, "toast", "Divisi berhasil ditambahkan.")

	return web.Back()
}

func Update(r *web.Request) *web.Response {
	divisi, err := model.FromRoute[models.Divisi](r, "divisi")
	if err != nil {
		return web.Fail(err)
	}

	form := UpdateDivisi{divisi: divisi}
	if err := r.ValidateInto(&form); err != nil {
		return web.Fail(err)
	}

	oldValues := map[string]any{
		"instansi_id": divisi.InstansiID,
		"code":        divisi.Code,
		"name":        divisi.Name,
		"is_active":   divisi.IsActive,
	}

	divisi.InstansiID = form.InstansiID
	divisi.Code = form.Code
	divisi.Name = form.Name
	divisi.IsActive = form.IsActive
	if err := model.Save(r, &divisi); err != nil {
		return web.Fail(err)
	}

	newValues := map[string]any{
		"instansi_id": divisi.InstansiID,
		"code":        divisi.Code,
		"name":        divisi.Name,
		"is_active":   divisi.IsActive,
	}
	_ = actions.RecordAudit(r, models.CurrentUser(r), "divisi.updated", "divisi", &divisi.ID, oldValues, newValues, nil)

	inertia.Flash(r, "toast", "Divisi berhasil diperbarui.")

	return web.Back()
}

func Destroy(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDivisi()); err != nil {
		return web.Fail(err)
	}

	divisi, err := model.FromRoute[models.Divisi](r, "divisi")
	if err != nil {
		return web.Fail(err)
	}

	oldValues := map[string]any{
		"instansi_id": divisi.InstansiID,
		"code":        divisi.Code,
		"name":        divisi.Name,
		"is_active":   divisi.IsActive,
	}

	if err := model.Delete(r, &divisi); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "divisi.deleted", "divisi", &divisi.ID, oldValues, nil, nil)

	inertia.Flash(r, "toast", "Divisi berhasil dihapus.")

	return web.Back()
}
