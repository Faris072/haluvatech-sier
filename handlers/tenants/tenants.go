package tenants

import (
	"strings"

	"go.laravel.com/auth"
	"go.laravel.com/db"
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/policies"
)

type TenantFilters struct {
	Search string `json:"search"`
}

type StoreTenant struct {
	InstansiID *int64  `json:"instansi_id"`
	Code       *string `json:"code"`
	Name       string  `json:"name"`
	IsActive   bool    `json:"is_active"`
}

func (StoreTenant) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDivisi())
}

func (f *StoreTenant) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Code, rule.Max(64)),
		rule.Field(&f.Name, rule.Required, rule.Max(255)),
	)
}

type UpdateTenant struct {
	InstansiID *int64  `json:"instansi_id"`
	Code       *string `json:"code"`
	Name       string  `json:"name"`
	IsActive   bool    `json:"is_active"`
}

func (UpdateTenant) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDivisi())
}

func (f *UpdateTenant) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Code, rule.Max(64)),
		rule.Field(&f.Name, rule.Required, rule.Max(255)),
	)
}

func defaultInstansiID(r *web.Request) (*int64, error) {
	inst, err := model.Query[models.Instansi]().WhereEq("code", "SIER").First(r)
	if err == nil {
		id := inst.ID
		return &id, nil
	}
	first, err := model.Query[models.Instansi]().OrderBy("id").First(r)
	if err != nil {
		return nil, err
	}
	id := first.ID
	return &id, nil
}

func Index(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDivisi()); err != nil {
		return web.Fail(err)
	}

	filters, err := r.Query[TenantFilters]()
	if err != nil {
		return web.Fail(err)
	}

	query := model.Query[models.Tenant]().With("instansi")
	if filters.Search != "" {
		pattern := "%" + filters.Search + "%"
		query = query.WhereGroup(func(q *model.Builder[models.Tenant]) *model.Builder[models.Tenant] {
			return q.WhereLike("code", pattern, false).OrWhereLike("name", pattern, false)
		})
	}

	tenants, err := query.OrderByDesc("id").Paginate(r, r.Page(15))
	if err != nil {
		return web.Fail(err)
	}

	return inertia.Render("Tenant/Index", inertia.Props{
		"tenants": tenants,
		"filters": filters,
	})
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[StoreTenant]()
	if err != nil {
		return web.Fail(err)
	}

	if form.InstansiID == nil || *form.InstansiID == 0 {
		if id, err := defaultInstansiID(r); err == nil {
			form.InstansiID = id
		}
	}

	var codePtr *string
	if form.Code != nil && strings.TrimSpace(*form.Code) != "" {
		trimmed := strings.TrimSpace(*form.Code)
		codePtr = &trimmed
	}

	tenant := models.Tenant{
		InstansiID: form.InstansiID,
		Code:       codePtr,
		Name:       strings.TrimSpace(form.Name),
		IsActive:   form.IsActive,
	}
	if err := model.Create(r, &tenant); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "tenant.created", "tenant", &tenant.ID, nil, map[string]any{
		"code":      tenant.Code,
		"name":      tenant.Name,
		"is_active": tenant.IsActive,
	}, nil)

	inertia.Flash(r, "toast", "Data tenant berhasil ditambahkan.")
	return web.Back()
}

func Update(r *web.Request) *web.Response {
	tenant, err := model.FromRoute[models.Tenant](r, "tenant")
	if err != nil {
		return web.Fail(err)
	}

	form, err := r.Validate[UpdateTenant]()
	if err != nil {
		return web.Fail(err)
	}

	instID := form.InstansiID
	if instID == nil || *instID == 0 {
		instID = tenant.InstansiID
	}

	var codePtr *string
	if form.Code != nil && strings.TrimSpace(*form.Code) != "" {
		trimmed := strings.TrimSpace(*form.Code)
		codePtr = &trimmed
	}

	oldValues := map[string]any{
		"code":      tenant.Code,
		"name":      tenant.Name,
		"is_active": tenant.IsActive,
	}

	if err := model.Update(r, &tenant, db.Values{
		"instansi_id": instID,
		"code":        codePtr,
		"name":        strings.TrimSpace(form.Name),
		"is_active":   form.IsActive,
	}); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "tenant.updated", "tenant", &tenant.ID, oldValues, map[string]any{
		"code":      codePtr,
		"name":      strings.TrimSpace(form.Name),
		"is_active": form.IsActive,
	}, nil)

	inertia.Flash(r, "toast", "Data tenant berhasil diperbarui.")
	return web.Back()
}

func Destroy(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDivisi()); err != nil {
		return web.Fail(err)
	}

	tenant, err := model.FromRoute[models.Tenant](r, "tenant")
	if err != nil {
		return web.Fail(err)
	}

	oldValues := map[string]any{
		"code": tenant.Code,
		"name": tenant.Name,
	}

	if err := model.Delete(r, &tenant); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "tenant.deleted", "tenant", &tenant.ID, oldValues, nil, nil)

	inertia.Flash(r, "toast", "Data tenant berhasil dihapus.")
	return web.Back()
}
