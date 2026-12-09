package dashboard

import (
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/models"
)

func Show(r *web.Request) *web.Response {
	instansiCount, err := model.Query[models.Instansi]().WhereEq("is_active", true).Count(r)
	if err != nil {
		return web.Fail(err)
	}

	divisiCount, err := model.Query[models.Divisi]().WhereEq("is_active", true).Count(r)
	if err != nil {
		return web.Fail(err)
	}

	activeUsersCount, err := model.Query[models.User]().WhereEq("is_active", true).Count(r)
	if err != nil {
		return web.Fail(err)
	}

	var recentAuditLogs []models.AuditLog
	user := models.CurrentUser(r)
	if user != nil && user.IsAdminOrTI() {
		recentAuditLogs, err = model.Query[models.AuditLog]().
			With("actor").
			Latest("created_at").
			Latest("id").
			Limit(5).
			Get(r)
		if err != nil {
			return web.Fail(err)
		}
	}

	return inertia.Render("Dashboard", inertia.Props{
		"stats": map[string]int{
			"instansi_count":     instansiCount,
			"divisi_count":       divisiCount,
			"active_users_count": activeUsersCount,
		},
		"recent_audit_logs": recentAuditLogs,
	})
}
