package kavlings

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

type KavlingFilters struct {
	Search string `json:"search"`
}

type StoreKavling struct {
	InstansiID *int64  `json:"instansi_id"`
	Code       string  `json:"code"`
	Name       *string `json:"name"`
	IsActive   bool    `json:"is_active"`
}

func (StoreKavling) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDivisi())
}

func (f *StoreKavling) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Code, rule.Required, rule.Max(64), model.Unique[models.Kavling]()),
		rule.Field(&f.Name, rule.Max(255)),
	)
}

type UpdateKavling struct {
	InstansiID *int64  `json:"instansi_id"`
	Code       string  `json:"code"`
	Name       *string `json:"name"`
	IsActive   bool    `json:"is_active"`

	kavling models.Kavling
}

func (UpdateKavling) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDivisi())
}

func (f *UpdateKavling) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Code, rule.Required, rule.Max(64), model.Unique[models.Kavling]().Ignore(&f.kavling)),
		rule.Field(&f.Name, rule.Max(255)),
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

	filters, err := r.Query[KavlingFilters]()
	if err != nil {
		return web.Fail(err)
	}

	query := model.Query[models.Kavling]().With("instansi")
	if filters.Search != "" {
		pattern := "%" + filters.Search + "%"
		query = query.WhereGroup(func(q *model.Builder[models.Kavling]) *model.Builder[models.Kavling] {
			return q.WhereLike("code", pattern, false).OrWhereLike("name", pattern, false)
		})
	}

	kavlings, err := query.OrderByDesc("id").Paginate(r, r.Page(15))
	if err != nil {
		return web.Fail(err)
	}

	return inertia.Render("Kavling/Index", inertia.Props{
		"kavlings": kavlings,
		"filters":  filters,
	})
}

func Store(r *web.Request) *web.Response {
	form, err := r.Validate[StoreKavling]()
	if err != nil {
		return web.Fail(err)
	}

	if form.InstansiID == nil || *form.InstansiID == 0 {
		if id, err := defaultInstansiID(r); err == nil {
			form.InstansiID = id
		}
	}

	var namePtr *string
	if form.Name != nil && strings.TrimSpace(*form.Name) != "" {
		trimmed := strings.TrimSpace(*form.Name)
		namePtr = &trimmed
	}

	kavling := models.Kavling{
		InstansiID: form.InstansiID,
		Code:       strings.TrimSpace(form.Code),
		Name:       namePtr,
		IsActive:   form.IsActive,
	}
	if err := model.Create(r, &kavling); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "kavling.created", "kavling", &kavling.ID, nil, map[string]any{
		"code":      kavling.Code,
		"name":      kavling.Name,
		"is_active": kavling.IsActive,
	}, nil)

	inertia.Flash(r, "toast", "Data kavling berhasil ditambahkan.")
	return web.Back()
}

func Update(r *web.Request) *web.Response {
	kavling, err := model.FromRoute[models.Kavling](r, "kavling")
	if err != nil {
		return web.Fail(err)
	}

	form := UpdateKavling{kavling: kavling}
	if err := r.ValidateInto(&form); err != nil {
		return web.Fail(err)
	}

	instID := form.InstansiID
	if instID == nil || *instID == 0 {
		instID = kavling.InstansiID
	}

	var namePtr *string
	if form.Name != nil && strings.TrimSpace(*form.Name) != "" {
		trimmed := strings.TrimSpace(*form.Name)
		namePtr = &trimmed
	}

	oldValues := map[string]any{
		"code":      kavling.Code,
		"name":      kavling.Name,
		"is_active": kavling.IsActive,
	}

	if err := model.Update(r, &kavling, db.Values{
		"instansi_id": instID,
		"code":        strings.TrimSpace(form.Code),
		"name":        namePtr,
		"is_active":   form.IsActive,
	}); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "kavling.updated", "kavling", &kavling.ID, oldValues, map[string]any{
		"code":      strings.TrimSpace(form.Code),
		"name":      namePtr,
		"is_active": form.IsActive,
	}, nil)

	inertia.Flash(r, "toast", "Data kavling berhasil diperbarui.")
	return web.Back()
}

func Destroy(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDivisi()); err != nil {
		return web.Fail(err)
	}

	kavling, err := model.FromRoute[models.Kavling](r, "kavling")
	if err != nil {
		return web.Fail(err)
	}

	oldValues := map[string]any{
		"code": kavling.Code,
		"name": kavling.Name,
	}

	if err := model.Delete(r, &kavling); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "kavling.deleted", "kavling", &kavling.ID, oldValues, nil, nil)

	inertia.Flash(r, "toast", "Data kavling berhasil dihapus.")
	return web.Back()
}
