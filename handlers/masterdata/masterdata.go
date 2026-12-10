package masterdata

import (
	"slices"

	"go.laravel.com/auth"
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/policies"
)

type MasterDataFilters struct {
	EntityType string `json:"entity_type"`
	Search     string `json:"search"`
	InstansiID *int64 `json:"instansi_id"`
}

func Index(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ViewMasterData()); err != nil {
		return web.Fail(err)
	}

	filters, err := r.Query[MasterDataFilters]()
	if err != nil {
		return web.Fail(err)
	}

	entityTypes, err := actions.LoadEntityTypes(r)
	if err != nil {
		return web.Fail(err)
	}

	if !slices.Contains(entityTypes, filters.EntityType) {
		if len(entityTypes) > 0 {
			filters.EntityType = entityTypes[0]
		} else {
			filters.EntityType = models.EntityTenant
		}
	}

	user := models.CurrentUser(r)

	query := model.Query[models.MasterRecord]().
		With("instansi", "owner_divisi", "parent_master").
		WhereEq("entity_type", filters.EntityType)

	if user != nil && !user.IsAdminOrTI() && user.InstansiID != nil {
		query = query.WhereEq("instansi_id", *user.InstansiID)
	} else if filters.InstansiID != nil && *filters.InstansiID > 0 {
		query = query.WhereEq("instansi_id", *filters.InstansiID)
	}

	if filters.Search != "" {
		pattern := "%" + filters.Search + "%"
		query = query.WhereGroup(func(q *model.Builder[models.MasterRecord]) *model.Builder[models.MasterRecord] {
			return q.WhereLike("master_code", pattern, false).OrWhereLike("name", pattern, false)
		})
	}

	records, err := query.OrderBy("master_code").OrderBy("id").Paginate(r, r.Page(15))
	if err != nil {
		return web.Fail(err)
	}

	masked := records.Map(func(m models.MasterRecord) models.MasterRecord {
		actions.MaskMasterForUser(&m, user)
		return m
	})

	return inertia.Render("MasterData/Index", inertia.Props{
		"records":     masked,
		"entityTypes": entityTypes,
		"filters":     filters,
	})
}
