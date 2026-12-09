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
			"manageInstansi":   user != nil && user.IsAdminOrTI(),
			"manageDivisi":     user != nil && user.IsAdminOrTI(),
			"manageUsers":      user != nil && user.IsAdminOrTI(),
			"viewAuditLogs":    user != nil && user.IsAdminOrTI(),
			"manageDictionary": user != nil && user.IsAdminOrTI(),
			"viewMasterData":   user != nil,
			"submitData":       user != nil && user.HasRole(models.RolePicDivisi, models.RoleAdmin, models.RoleTI),
			"reconcileData":    user != nil && user.HasRole(models.RolePicMaster, models.RoleAdmin, models.RoleTI),
			"viewRecap":        user != nil,
		},
		"status": r.Session().Get("status"),
	}, nil
}
