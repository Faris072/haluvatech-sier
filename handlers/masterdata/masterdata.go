package masterdata

import (
	"cmp"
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

	allTemplates, err := model.Query[models.DataDictionaryTemplate]().
		With("columns").
		OrderByDesc("is_active").
		OrderBy("entity_type").
		OrderByDesc("version").
		OrderByDesc("id").
		Get(r)
	if err != nil {
		return web.Fail(err)
	}

	var activeTemplates []models.DataDictionaryTemplate
	seenEntity := make(map[string]bool)
	var activeTemplate *models.DataDictionaryTemplate
	for i := range allTemplates {
		tpl := allTemplates[i]
		if seenEntity[tpl.EntityType] {
			continue
		}
		seenEntity[tpl.EntityType] = true
		slices.SortFunc(tpl.Columns, func(a, b models.DataDictionaryColumn) int {
			if c := cmp.Compare(a.SortOrder, b.SortOrder); c != 0 {
				return c
			}
			return cmp.Compare(a.ID, b.ID)
		})
		activeTemplates = append(activeTemplates, tpl)
		if tpl.EntityType == filters.EntityType {
			copyTpl := tpl
			activeTemplate = &copyTpl
		}
	}

	user := models.CurrentUser(r)

	countQuery := model.Query[models.MasterRecord]()
	if user != nil && !user.IsAdminOrTI() && user.InstansiID != nil {
		countQuery = countQuery.WhereEq("instansi_id", *user.InstansiID)
	} else if filters.InstansiID != nil && *filters.InstansiID > 0 {
		countQuery = countQuery.WhereEq("instansi_id", *filters.InstansiID)
	}
	allScopedRecords, err := countQuery.Get(r)
	if err != nil {
		return web.Fail(err)
	}
	entityCounts := make(map[string]int, len(entityTypes))
	for _, et := range entityTypes {
		entityCounts[et] = 0
	}
	totalPublishedCount := 0
	for _, rec := range allScopedRecords {
		entityCounts[rec.EntityType]++
		totalPublishedCount++
	}

	if activeTemplate == nil && filters.EntityType == "" && len(activeTemplates) > 0 {
		selectedIdx := 0
		for idx, tpl := range activeTemplates {
			if entityCounts[tpl.EntityType] > 0 {
				selectedIdx = idx
				break
			}
		}
		copyTpl := activeTemplates[selectedIdx]
		activeTemplate = &copyTpl
		filters.EntityType = copyTpl.EntityType
	} else if filters.EntityType == "" || (!slices.Contains(entityTypes, filters.EntityType) && activeTemplate == nil) {
		if len(activeTemplates) > 0 {
			selectedIdx := 0
			for idx, tpl := range activeTemplates {
				if entityCounts[tpl.EntityType] > 0 {
					selectedIdx = idx
					break
				}
			}
			copyTpl := activeTemplates[selectedIdx]
			activeTemplate = &copyTpl
			filters.EntityType = copyTpl.EntityType
		} else if len(entityTypes) > 0 {
			filters.EntityType = entityTypes[0]
		} else {
			filters.EntityType = models.EntityTenant
		}
	}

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
		"records":             masked,
		"entityTypes":         entityTypes,
		"entityCounts":        entityCounts,
		"totalPublishedCount": totalPublishedCount,
		"templates":           activeTemplates,
		"activeTemplate":      activeTemplate,
		"filters":             filters,
	})
}
