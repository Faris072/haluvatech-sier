package routes

import (
	"net/http"

	"go.laravel.com/auth"
	"go.laravel.com/config"
	"go.laravel.com/routing"
	"go.laravel.com/web"

	"app/handlers/adminviews"
	"app/handlers/auditlogs"
	"app/handlers/dashboard"
	"app/handlers/dictionary"
	"app/handlers/divisis"
	"app/handlers/instansis"
	"app/handlers/kavlings"
	"app/handlers/lookups"
	"app/handlers/masterdata"
	"app/handlers/profile"
	"app/handlers/profilepasswords"
	"app/handlers/recap"
	"app/handlers/reconciliation"
	"app/handlers/sessions"
	"app/handlers/submissions"
	"app/handlers/templates"
	"app/handlers/tenants"
	"app/handlers/users"
	"app/handlers/welcome"
)

func Web(route *routing.Router, cfg *config.Config) {
	route.Get("/", welcome.Show).Name("home")

	route.Middleware(auth.RedirectIfAuthenticated{}).Group(func(route *routing.Router) {
		route.Get("/login", sessions.Create).Name("login")
		route.Post("/login", sessions.Store).Name("login.store")
	})

	route.Middleware(auth.Authenticate{}).Group(func(route *routing.Router) {
		route.Get("/dashboard", dashboard.Show).Name("dashboard")
		route.Post("/reminders/{reminder}/read", dashboard.MarkReminderRead)
		route.Post("/logout", sessions.Destroy).Name("logout")

		route.Get("/profile", profile.Edit).Name("profile.edit")
		route.Put("/profile", profile.Update).Name("profile.update")
		route.Put("/profile/password", profilepasswords.Update).Name("profile.password.update")

		route.Get("/instansis", instansis.Index).Name("instansis.index")
		route.Post("/instansis", instansis.Store).Name("instansis.store")
		route.Put("/instansis/{instansi}", instansis.Update).Name("instansis.update")
		route.Delete("/instansis/{instansi}", instansis.Destroy).Name("instansis.destroy")

		route.Get("/divisis", divisis.Index).Name("divisis.index")
		route.Post("/divisis", divisis.Store).Name("divisis.store")
		route.Put("/divisis/{divisi}", divisis.Update).Name("divisis.update")
		route.Post("/divisis/{divisi}/archive", divisis.Archive).Name("divisis.archive")
		route.Post("/divisis/{divisi}/activate", divisis.Activate).Name("divisis.activate")
		route.Delete("/divisis/{divisi}", divisis.Destroy).Name("divisis.destroy")

		route.Get("/tenants", tenants.Index).Name("tenants.index")
		route.Post("/tenants", tenants.Store).Name("tenants.store")
		route.Put("/tenants/{tenant}", tenants.Update).Name("tenants.update")
		route.Post("/tenants/{tenant}/archive", tenants.Archive).Name("tenants.archive")
		route.Post("/tenants/{tenant}/activate", tenants.Activate).Name("tenants.activate")
		route.Delete("/tenants/{tenant}", tenants.Destroy).Name("tenants.destroy")

		route.Get("/kavlings", kavlings.Index).Name("kavlings.index")
		route.Post("/kavlings", kavlings.Store).Name("kavlings.store")
		route.Put("/kavlings/{kavling}", kavlings.Update).Name("kavlings.update")
		route.Post("/kavlings/{kavling}/archive", kavlings.Archive).Name("kavlings.archive")
		route.Post("/kavlings/{kavling}/activate", kavlings.Activate).Name("kavlings.activate")
		route.Delete("/kavlings/{kavling}", kavlings.Destroy).Name("kavlings.destroy")

		route.Get("/users", users.Index).Name("users.index")
		route.Post("/users", users.Store).Name("users.store")
		route.Put("/users/{user}", users.Update).Name("users.update")
		route.Delete("/users/{user}", users.Destroy).Name("users.destroy")

		route.Get("/audit-logs", auditlogs.Index).Name("auditlogs.index")
		route.Get("/division-uploads", adminviews.DivisionUploads).Name("divisionuploads.index")
		route.Get("/division-uploads/{batch}/preview", adminviews.PreviewBatchDocument).Name("divisionuploads.preview")
		route.Get("/division-uploads/{batch}/file", adminviews.ServeBatchDocumentFile).Name("divisionuploads.file")

		route.Get("/lookups/instansis", lookups.Instansis)
		route.Get("/lookups/divisis", lookups.Divisis)
		route.Get("/lookups/batches", lookups.Batches)
		route.Get("/lookups/audit-targets", lookups.AuditTargets)

		route.Get("/templates", templates.Index).Name("templates.index")
		route.Post("/templates", templates.StoreTemplate)
		route.Get("/templates/{template}", templates.Show).Name("templates.show")
		route.Put("/templates/{template}", templates.UpdateTemplate)
		route.Delete("/templates/{template}", templates.DestroyTemplate)
		route.Post("/templates/{template}/activate", templates.ActivateTemplate)
		route.Post("/templates/{template}/columns", templates.StoreColumn)
		route.Put("/templates/columns/{column}", templates.UpdateColumn)
		route.Delete("/templates/columns/{column}", templates.DestroyColumn)

		route.Get("/dictionary", dictionary.Index).Name("dictionary.index")
		route.Post("/dictionary/categories", dictionary.StoreCategory)
		route.Delete("/dictionary/categories/{category}", dictionary.DestroyCategory)
		route.Post("/dictionary/suggestions", dictionary.StoreSuggestion)
		route.Post("/dictionary/suggestions/merge", dictionary.MergeSuggestions)
		route.Put("/dictionary/suggestions/{suggestion}", dictionary.UpdateSuggestion)
		route.Post("/dictionary/suggestions/{suggestion}/approve", dictionary.ApproveSuggestion)
		route.Delete("/dictionary/suggestions/{suggestion}", dictionary.DestroySuggestion)

		route.Get("/master-data", masterdata.Index).Name("masterdata.index")
		route.Get("/master-data/{master}/trace", masterdata.TraceMaster).Name("masterdata.trace")

		route.Get("/submissions", submissions.Index).Name("submissions.index")
		route.Get("/submissions/status", submissions.Status).Name("submissions.status")
		route.Get("/submissions/templates/{template}/download", submissions.DownloadTemplate)
		route.Post("/submissions/import", submissions.ImportCSV)
		route.Post("/submissions/form", submissions.StoreForm)
		route.Post("/submissions/manual", submissions.StoreForm)
		route.Post("/submissions/hardfile", submissions.StoreHardfileOCR)
		route.Post("/submissions/integrate", submissions.StoreIntegration)
		route.Get("/submissions/{batch}", submissions.Show).Name("submissions.show")
		route.Delete("/submissions/{batch}", submissions.Destroy)
		route.Post("/submissions/{batch}/reupload", submissions.Reupload)
		route.Put("/submissions/{batch}/mapping", submissions.UpdateMapping)
		route.Post("/submissions/{batch}/confirm-values", submissions.ConfirmValues)
		route.Put("/submissions/{batch}/rows/{row}", submissions.UpdateRow)
		route.Post("/submissions/{batch}/submit", submissions.Submit)
		route.Post("/submissions/{batch}/cancel", submissions.Cancel)
		route.Post("/submissions/{batch}/ai-suggest", submissions.AISuggest)

		route.Get("/reconciliation", reconciliation.Index).Name("reconciliation.index")
		route.Post("/reconciliation/batches/{batch}/start-review", reconciliation.StartReview)
		route.Post("/reconciliation/rows/{row}/request-evidence", reconciliation.RequestEvidence)
		route.Post("/reconciliation/rows/{row}/evidence", reconciliation.SubmitEvidence)
		route.Post("/reconciliation/rows/{row}/approve", reconciliation.Approve)
		route.Post("/reconciliation/rows/{row}/reject", reconciliation.Reject)
		route.Post("/reconciliation/rows/{row}/correct", reconciliation.CorrectRow)
		route.Get("/reconciliation/rows/{row}/trace", reconciliation.TraceRow).Name("reconciliation.trace")
		route.Post("/reconciliation/rows/{row}/reverify-references", reconciliation.ReverifyReferences)
		route.Post("/reconciliation/rows/{row}/publish", reconciliation.PublishRow)
		route.Post("/reconciliation/batches/{batch}/publish-clean", reconciliation.PublishCleanBatch)

		route.Get("/recap", recap.Index).Name("recap.index")
		route.Get("/recap/export", recap.Export).Name("recap.export")
		route.Post("/recap/remind", recap.SendReminders)
	})

	route.Fallback(func(*web.Request) *web.Response {
		return web.Abort(http.StatusNotFound)
	})
}
