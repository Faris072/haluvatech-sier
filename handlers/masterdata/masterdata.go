package masterdata

import (
	"cmp"
	"slices"
	"time"

	"go.laravel.com/auth"
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/policies"
)

type RecordLineage struct {
	BatchID         *int64     `json:"batch_id"`
	PeriodMonth     string     `json:"period_month,omitempty"`
	SourceType      string     `json:"source_type,omitempty"`
	FileName        *string    `json:"file_name,omitempty"`
	DivisiCode      string     `json:"divisi_code,omitempty"`
	DivisiName      string     `json:"divisi_name,omitempty"`
	InstansiName    string     `json:"instansi_name,omitempty"`
	TemplateName    string     `json:"template_name,omitempty"`
	TemplateVersion *int       `json:"template_version,omitempty"`
	UploaderName    string     `json:"uploader_name,omitempty"`
	PublisherName   string     `json:"publisher_name,omitempty"`
	SubmittedAt     *time.Time `json:"submitted_at,omitempty"`
	PublishedAt     *time.Time `json:"published_at,omitempty"`
	RowNumber       *int       `json:"row_number,omitempty"`
}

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
		With("instansi", "owner_divisi", "parent_master", "publisher").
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

	pageRecords := make([]models.MasterRecord, 0, 15)
	masked := records.Map(func(m models.MasterRecord) models.MasterRecord {
		actions.MaskMasterForUser(&m, user)
		pageRecords = append(pageRecords, m)
		return m
	})

	lineages := buildLineages(r, pageRecords)

	return inertia.Render("MasterData/Index", inertia.Props{
		"records":             masked,
		"lineages":            lineages,
		"entityTypes":         entityTypes,
		"entityCounts":        entityCounts,
		"totalPublishedCount": totalPublishedCount,
		"templates":           activeTemplates,
		"activeTemplate":      activeTemplate,
		"filters":             filters,
	})
}

func TraceMaster(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ViewMasterData()); err != nil {
		return web.Fail(err)
	}

	master, err := model.FromRoute[models.MasterRecord](r, "master")
	if err != nil {
		return web.Fail(err)
	}

	user := models.CurrentUser(r)
	if user != nil && !user.IsAdminOrTI() && user.InstansiID != nil && *user.InstansiID != master.InstansiID {
		return web.Abort(403)
	}

	trace, err := actions.BuildMasterRecordTrace(r, master, user)
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(trace)
}

func buildLineages(r *web.Request, records []models.MasterRecord) map[int64]RecordLineage {
	out := make(map[int64]RecordLineage, len(records))
	if len(records) == 0 {
		return out
	}

	subIDs := make([]int64, 0, len(records))
	masterIDs := make([]int64, 0, len(records))
	for _, rec := range records {
		masterIDs = append(masterIDs, rec.ID)
		if rec.SourceSubmissionID != nil && *rec.SourceSubmissionID > 0 {
			subIDs = append(subIDs, *rec.SourceSubmissionID)
		}
	}

	rowBySubID := make(map[int64]models.SubmissionRow)
	rowByMasterID := make(map[int64]models.SubmissionRow)

	if len(subIDs) > 0 {
		if rows, err := model.Query[models.SubmissionRow]().
			With("batch", "batch.divisi", "batch.instansi", "batch.template", "batch.uploader").
			WhereIn("id", subIDs).
			Get(r); err == nil {
			for _, row := range rows {
				rowBySubID[row.ID] = row
			}
		}
	}
	if len(masterIDs) > 0 {
		if rows, err := model.Query[models.SubmissionRow]().
			With("batch", "batch.divisi", "batch.instansi", "batch.template", "batch.uploader").
			WhereIn("published_master_id", masterIDs).
			OrderByDesc("published_at").
			OrderByDesc("id").
			Get(r); err == nil {
			for _, row := range rows {
				if row.PublishedMasterID != nil {
					if _, exists := rowByMasterID[*row.PublishedMasterID]; !exists {
						rowByMasterID[*row.PublishedMasterID] = row
					}
				}
			}
		}
	}

	for _, rec := range records {
		lin := RecordLineage{
			PublishedAt: rec.PublishedAt,
		}
		if rec.Instansi != nil {
			lin.InstansiName = rec.Instansi.Name
		}
		if rec.OwnerDivisi != nil {
			lin.DivisiCode = rec.OwnerDivisi.Code
			lin.DivisiName = rec.OwnerDivisi.Name
		}
		if rec.Publisher != nil {
			lin.PublisherName = rec.Publisher.Name
		}

		var srcRow *models.SubmissionRow
		if rec.SourceSubmissionID != nil {
			if row, ok := rowBySubID[*rec.SourceSubmissionID]; ok {
				copyRow := row
				srcRow = &copyRow
			}
		}
		if srcRow == nil {
			if row, ok := rowByMasterID[rec.ID]; ok {
				copyRow := row
				srcRow = &copyRow
			}
		}

		if srcRow != nil {
			rn := srcRow.RowNumber
			lin.RowNumber = &rn
			if srcRow.Batch != nil {
				bid := srcRow.Batch.ID
				lin.BatchID = &bid
				lin.PeriodMonth = srcRow.Batch.PeriodMonth
				lin.SourceType = srcRow.Batch.SourceType
				lin.FileName = srcRow.Batch.FileName
				lin.SubmittedAt = srcRow.Batch.SubmittedAt
				if srcRow.Batch.Divisi != nil {
					lin.DivisiCode = srcRow.Batch.Divisi.Code
					lin.DivisiName = srcRow.Batch.Divisi.Name
				}
				if srcRow.Batch.Instansi != nil {
					lin.InstansiName = srcRow.Batch.Instansi.Name
				}
				if srcRow.Batch.Template != nil {
					lin.TemplateName = srcRow.Batch.Template.Name
					v := srcRow.Batch.Template.Version
					lin.TemplateVersion = &v
				}
				if srcRow.Batch.Uploader != nil {
					lin.UploaderName = srcRow.Batch.Uploader.Name
				}
			}
		}

		out[rec.ID] = lin
	}

	return out
}
