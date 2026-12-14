package lookups

import (
	"fmt"
	"strconv"
	"strings"

	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
)

type LookupItem struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

type LookupQuery struct {
	Q          string `json:"q"`
	Limit      int    `json:"limit"`
	InstansiID int64  `json:"instansi_id"`
	EntityType string `json:"entity_type"`
}

func normalizeLimit(limit int) int {
	if limit <= 0 {
		return 15
	}
	if limit > 50 {
		return 50
	}
	return limit
}

func Instansis(r *web.Request) *web.Response {
	params, err := r.Query[LookupQuery]()
	if err != nil {
		return web.Fail(err)
	}

	limit := normalizeLimit(params.Limit)
	q := strings.TrimSpace(params.Q)

	query := model.Query[models.Instansi]()
	if q != "" {
		pattern := "%" + q + "%"
		query = query.WhereGroup(func(b *model.Builder[models.Instansi]) *model.Builder[models.Instansi] {
			return b.WhereLike("code", pattern, false).
				OrWhereLike("name", pattern, false)
		})
	}

	rows, err := query.OrderBy("code").OrderBy("id").Limit(limit).Get(r)
	if err != nil {
		return web.Fail(err)
	}

	items := make([]LookupItem, len(rows))
	for i, row := range rows {
		items[i] = LookupItem{
			Value: strconv.FormatInt(row.ID, 10),
			Label: fmt.Sprintf("%s — %s", row.Code, row.Name),
		}
	}

	return web.JSON(map[string]any{"items": items})
}

func Divisis(r *web.Request) *web.Response {
	params, err := r.Query[LookupQuery]()
	if err != nil {
		return web.Fail(err)
	}

	limit := normalizeLimit(params.Limit)
	q := strings.TrimSpace(params.Q)

	query := model.Query[models.Divisi]().WhereEq("is_active", true)
	if params.InstansiID > 0 {
		query = query.WhereEq("instansi_id", params.InstansiID)
	} else {
		sierID, err := actions.DefaultSIERInstansiID(r)
		if err != nil {
			return web.JSON(map[string]any{"items": []LookupItem{}})
		}
		query = query.WhereEq("instansi_id", sierID)
	}
	if q != "" {
		pattern := "%" + q + "%"
		query = query.WhereGroup(func(b *model.Builder[models.Divisi]) *model.Builder[models.Divisi] {
			return b.WhereLike("code", pattern, false).
				OrWhereLike("name", pattern, false)
		})
	}

	rows, err := query.OrderBy("code").OrderBy("id").Limit(limit).Get(r)
	if err != nil {
		return web.Fail(err)
	}

	items := make([]LookupItem, len(rows))
	for i, row := range rows {
		items[i] = LookupItem{
			Value: strconv.FormatInt(row.ID, 10),
			Label: fmt.Sprintf("%s — %s", row.Code, row.Name),
		}
	}

	return web.JSON(map[string]any{"items": items})
}

func Batches(r *web.Request) *web.Response {
	params, err := r.Query[LookupQuery]()
	if err != nil {
		return web.Fail(err)
	}

	limit := normalizeLimit(params.Limit)
	q := strings.TrimSpace(params.Q)
	user := models.CurrentUser(r)

	query := model.Query[models.ImportBatch]()
	if user == nil {
		query = query.WhereEq("id", -1)
	} else if user.HasRole(models.RolePicDivisi) {
		if user.DivisiID != nil {
			query = query.WhereEq("divisi_id", *user.DivisiID)
		} else {
			query = query.WhereEq("id", -1)
		}
	} else if user.HasRole(models.RolePicMaster) {
		if user.InstansiID != nil {
			query = query.WhereEq("instansi_id", *user.InstansiID)
		} else {
			query = query.WhereEq("id", -1)
		}
	} else if params.InstansiID > 0 {
		query = query.WhereEq("instansi_id", params.InstansiID)
	}

	if entityType := strings.TrimSpace(params.EntityType); entityType != "" {
		query = query.WhereEq("entity_type", entityType)
	}
	if q != "" {
		pattern := "%" + q + "%"
		query = query.WhereGroup(func(b *model.Builder[models.ImportBatch]) *model.Builder[models.ImportBatch] {
			return b.WhereLike("file_name", pattern, false).
				OrWhereLike("entity_type", pattern, false).
				OrWhereLike("period_month", pattern, false)
		})
	}

	rows, err := query.OrderByDesc("id").Limit(limit).Get(r)
	if err != nil {
		return web.Fail(err)
	}

	items := make([]LookupItem, len(rows))
	for i, b := range rows {
		fname := b.SourceType
		if b.FileName != nil && *b.FileName != "" {
			fname = *b.FileName
		}
		items[i] = LookupItem{
			Value: strconv.FormatInt(b.ID, 10),
			Label: fmt.Sprintf("#%d • %s (%s)", b.ID, b.EntityType, fname),
		}
	}

	return web.JSON(map[string]any{"items": items})
}

func AuditTargets(r *web.Request) *web.Response {
	params, err := r.Query[LookupQuery]()
	if err != nil {
		return web.Fail(err)
	}

	limit := normalizeLimit(params.Limit)
	q := strings.TrimSpace(params.Q)

	var targets []string
	if q != "" {
		targets, err = db.Select[string](
			r,
			"SELECT DISTINCT target_type FROM audit_logs WHERE target_type ILIKE ? ORDER BY target_type ASC LIMIT ?",
			"%"+q+"%",
			limit,
		)
	} else {
		targets, err = db.Select[string](
			r,
			"SELECT DISTINCT target_type FROM audit_logs ORDER BY target_type ASC LIMIT ?",
			limit,
		)
	}
	if err != nil {
		return web.Fail(err)
	}

	items := make([]LookupItem, len(targets))
	for i, target := range targets {
		items[i] = LookupItem{
			Value: target,
			Label: target,
		}
	}

	return web.JSON(map[string]any{"items": items})
}
