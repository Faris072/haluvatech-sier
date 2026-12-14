package auditlogs

import (
	"strings"

	"go.laravel.com/auth"
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/actions"
	"app/models"
	"app/policies"
)

type AuditLogFilters struct {
	Action     string `json:"action"`
	TargetType string `json:"target_type"`
	ActorID    *int64 `json:"actor_id"`
	Search     string `json:"search"`
	Sort       string `json:"sort"`
	Dir        string `json:"dir"`
}

func Index(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ViewAnyAuditLog()); err != nil {
		return web.Fail(err)
	}

	filters, err := r.Query[AuditLogFilters]()
	if err != nil {
		return web.Fail(err)
	}

	query := model.Query[models.AuditLog]().With("actor")
	if filters.Action != "" {
		query = query.WhereEq("action", filters.Action)
	}
	if filters.TargetType != "" {
		query = query.WhereEq("target_type", filters.TargetType)
	}
	if filters.ActorID != nil && *filters.ActorID > 0 {
		query = query.WhereEq("actor_id", *filters.ActorID)
	}
	if filters.Search != "" {
		pattern := "%" + filters.Search + "%"
		query = query.WhereGroup(func(q *model.Builder[models.AuditLog]) *model.Builder[models.AuditLog] {
			return q.WhereLike("action", pattern, false).
				OrWhereLike("target_type", pattern, false).
				OrWhereLike("reason", pattern, false)
		})
	}

	switch filters.Sort {
	case "action":
		if strings.EqualFold(filters.Dir, "asc") {
			query = query.OrderBy("action")
		} else {
			query = query.OrderByDesc("action")
		}
	case "target_type":
		if strings.EqualFold(filters.Dir, "asc") {
			query = query.OrderBy("target_type")
		} else {
			query = query.OrderByDesc("target_type")
		}
	case "created_at":
		if strings.EqualFold(filters.Dir, "asc") {
			query = query.OrderBy("created_at").OrderBy("id")
		} else {
			query = query.OrderByDesc("created_at").OrderByDesc("id")
		}
	default:
		query = query.Latest("created_at").Latest("id")
	}

	auditLogs, err := query.Paginate(r, r.Page(20))
	if err != nil {
		return web.Fail(err)
	}

	viewer := models.CurrentUser(r)
	items := auditLogs.Items()
	for i := range items {
		actions.MaskAuditLogForUser(&items[i], viewer)
	}

	return inertia.Render("AuditLogs/Index", inertia.Props{
		"audit_logs": auditLogs,
		"filters":    filters,
	})
}
