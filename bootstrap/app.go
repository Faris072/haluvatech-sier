package bootstrap

import (
	laravel "go.laravel.com"
	"go.laravel.com/auth"
	"go.laravel.com/config"
	"go.laravel.com/db"
	"go.laravel.com/db/postgres"
	"go.laravel.com/inertia"
	"go.laravel.com/model"
	"go.laravel.com/web"

	"app/commands"
	"app/database/migrations"
	"app/database/schema"
	"app/database/seeders"
	"app/jobs"
	"app/listeners"
	"app/models"
	"app/resources"
	"app/routes"
	"app/services"
)

func Options() laravel.Options {
	return laravel.Options{
		Routes: laravel.Routes{
			Web:      routes.Web,
			API:      routes.API,
			Channels: routes.Channels,
			Health:   "/up",
		},
		Middleware: func(m *laravel.Middleware, cfg *config.Config) {
			m.Web.Append(auth.Session[models.User]{})

			m.Web.Append(inertia.Middleware{
				Share:          share,
				ErrorPage:      "Error",
				EncryptHistory: true,
			})
		},
		Users: []laravel.UserProvider{laravel.Users[models.User](models.Users{})},
		Views: resources.Views,

		Drivers:    []db.Driver{postgres.Driver},
		Migrations: migrations.All,
		Schema:     schema.Dumps,
		Seeders:    seeders.All,

		Commands:  commands.All,
		Schedule:  commands.Schedule,
		Listeners: listeners.All,
		Jobs:      jobs.All,

		Services: laravel.BuildServices(services.New),
	}
}

func share(r *web.Request) (inertia.Props, error) {
	user := models.CurrentUser(r)
	if user != nil {
		_ = model.Load(r, user, "instansi", "divisi")
	}

	return inertia.Props{
		"name":      config.From(r).App.Name,
		"auth.user": user,
		"auth.can": map[string]bool{
			"manageInstansi":   user != nil && user.IsActive && user.IsAdminOrTI(),
			"manageDivisi":     user != nil && user.IsActive && user.IsAdminOrTI(),
			"manageOrgs":       user != nil && user.IsActive && user.IsAdminOrTI(),
			"manageUsers":      user != nil && user.IsActive && user.IsAdminOrTI(),
			"viewAuditLogs":    user != nil && user.IsActive && user.IsAdminOrTI(),
			"manageDictionary": user != nil && user.IsActive && user.IsAdminOrTI(),
			"manageTemplates":  user != nil && user.IsActive && user.IsAdminOrTI(),
			"viewMasterData":   user != nil && user.IsActive,
			"submitData":         user != nil && user.IsActive && (user.IsTI() || (user.HasRole(models.RolePicDivisi) && user.DivisiID != nil && user.InstansiID != nil)),
			"reconcileData":      user != nil && user.IsActive && (user.IsTI() || (user.HasRole(models.RolePicMaster) && user.InstansiID != nil)),
			"sendReminders":      user != nil && user.IsActive && (user.IsAdminOrTI() || (user.HasRole(models.RolePicMaster) && user.InstansiID != nil)),
			"viewSubmissionFlow": user != nil && user.IsActive && (user.IsAdminOrTI() || (user.HasRole(models.RolePicDivisi) && user.DivisiID != nil && user.InstansiID != nil) || (user.HasRole(models.RolePicMaster) && user.InstansiID != nil)),
			"viewRecap":        user != nil && user.IsActive,
		},
		"status": r.Session().Get("status"),
	}, nil
}
