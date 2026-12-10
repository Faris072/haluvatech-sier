package dictionary

import (
	"slices"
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

type DictionaryFilters struct {
	EntityType string `json:"entity_type"`
	Status     string `json:"status"`
}

type SuggestionForm struct {
	EntityType      string   `json:"entity_type"`
	SourceTerm      string   `json:"source_term"`
	RawTerms        []string `json:"raw_terms"`
	TargetColumnKey string   `json:"target_column_key"`
	InstansiID      *int64   `json:"instansi_id"`
	Status          string   `json:"status"`
}

func (SuggestionForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDictionary())
}

func (f *SuggestionForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.EntityType, rule.Required, rule.Max(32)),
		rule.Field(&f.SourceTerm, rule.Max(128)),
		rule.Field(&f.TargetColumnKey, rule.Required, rule.Max(64)),
		rule.Field(&f.InstansiID, model.Exists[models.Instansi]()),
		rule.Field(&f.Status, rule.When(f.Status != "", rule.In(models.ValidSuggestionStatuses...))),
	)
}

type SuggestionStatusForm struct {
	Status string `json:"status"`
}

func (SuggestionStatusForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDictionary())
}

func (f *SuggestionStatusForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.Status, rule.When(f.Status != "", rule.In(models.ValidSuggestionStatuses...))),
	)
}

func Index(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDictionary()); err != nil {
		return web.Fail(err)
	}

	filters, err := r.Query[DictionaryFilters]()
	if err != nil {
		return web.Fail(err)
	}

	entityTypes, err := actions.LoadEntityTypes(r)
	if err != nil {
		return web.Fail(err)
	}

	tplQuery := model.Query[models.DataDictionaryTemplate]().
		WhereEq("is_active", true).
		With("instansi", "columns")
	if filters.EntityType != "" {
		tplQuery = tplQuery.WhereEq("entity_type", filters.EntityType)
	}
	templates, err := tplQuery.OrderBy("entity_type").OrderByDesc("version").Get(r)
	if err != nil {
		return web.Fail(err)
	}

	sugQuery := model.Query[models.SuggestionDictionary]().With("instansi")
	if filters.EntityType != "" {
		sugQuery = sugQuery.WhereEq("entity_type", filters.EntityType)
	}
	if filters.Status != "" {
		sugQuery = sugQuery.WhereEq("status", filters.Status)
	}
	suggestions, err := sugQuery.OrderByDesc("id").Get(r)
	if err != nil {
		return web.Fail(err)
	}

	instansis, err := model.Query[models.Instansi]().OrderBy("code").OrderBy("id").Get(r)
	if err != nil {
		return web.Fail(err)
	}

	return inertia.Render("Dictionary/Index", inertia.Props{
		"templates":   templates,
		"suggestions": suggestions,
		"instansis":   instansis,
		"entityTypes": entityTypes,
		"filters":     filters,
	})
}

func StoreSuggestion(r *web.Request) *web.Response {
	form, err := r.Validate[SuggestionForm]()
	if err != nil {
		return web.Fail(err)
	}

	terms := collectRawTerms(form.RawTerms, form.SourceTerm)
	if len(terms) == 0 {
		return web.Invalid("raw_terms", "Minimal satu istilah sumber harus diisi.")
	}

	status := form.Status
	if status == "" {
		status = models.SuggestionApproved
	}

	actor := models.CurrentUser(r)
	var approvedBy *int64
	if status == models.SuggestionApproved && actor != nil {
		approvedBy = &actor.ID
	}

	rawJSON := db.NewJSON(terms)
	sug := models.SuggestionDictionary{
		EntityType:      normalizeKey(form.EntityType),
		SourceTerm:      strings.ToLower(terms[0]),
		RawTerms:        &rawJSON,
		TargetColumnKey: normalizeKey(form.TargetColumnKey),
		InstansiID:      form.InstansiID,
		Status:          status,
		ApprovedBy:      approvedBy,
	}
	if err := model.Create(r, &sug); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, actor, "suggestion.created", "suggestion_dictionary", &sug.ID, nil, suggestionSnapshot(&sug), nil)

	inertia.Flash(r, "toast", "Kamus saran berhasil ditambahkan.")

	return web.Back()
}

func UpdateSuggestion(r *web.Request) *web.Response {
	sug, err := model.FromRoute[models.SuggestionDictionary](r, "suggestion")
	if err != nil {
		return web.Fail(err)
	}

	form, err := r.Validate[SuggestionForm]()
	if err != nil {
		return web.Fail(err)
	}

	terms := collectRawTerms(form.RawTerms, form.SourceTerm)
	if len(terms) == 0 {
		return web.Invalid("raw_terms", "Minimal satu istilah sumber harus diisi.")
	}

	oldValues := suggestionSnapshot(&sug)
	actor := models.CurrentUser(r)

	status := sug.Status
	if form.Status != "" {
		status = form.Status
	}

	var approvedBy *int64
	if status == models.SuggestionApproved {
		if sug.ApprovedBy != nil {
			approvedBy = sug.ApprovedBy
		} else if actor != nil {
			approvedBy = &actor.ID
		}
	}

	rawJSON := db.NewJSON(terms)
	sug.EntityType = normalizeKey(form.EntityType)
	sug.SourceTerm = strings.ToLower(terms[0])
	sug.RawTerms = &rawJSON
	sug.TargetColumnKey = normalizeKey(form.TargetColumnKey)
	sug.InstansiID = form.InstansiID
	sug.Status = status
	sug.ApprovedBy = approvedBy

	if err := model.Save(r, &sug); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, actor, "suggestion.updated", "suggestion_dictionary", &sug.ID, oldValues, suggestionSnapshot(&sug), nil)

	inertia.Flash(r, "toast", "Kamus saran berhasil diperbarui.")

	return web.Back()
}

func ApproveSuggestion(r *web.Request) *web.Response {
	sug, err := model.FromRoute[models.SuggestionDictionary](r, "suggestion")
	if err != nil {
		return web.Fail(err)
	}

	form, err := r.Validate[SuggestionStatusForm]()
	if err != nil {
		return web.Fail(err)
	}

	nextStatus := form.Status
	if nextStatus == "" {
		nextStatus = models.SuggestionApproved
	}
	if !slices.Contains(models.ValidSuggestionStatuses, nextStatus) {
		return web.Invalid("status", "Status saran tidak valid.")
	}

	actor := models.CurrentUser(r)
	var approvedBy *int64
	if nextStatus == models.SuggestionApproved && actor != nil {
		approvedBy = &actor.ID
	}

	oldStatus := sug.Status
	sug.Status = nextStatus
	sug.ApprovedBy = approvedBy
	if err := model.Save(r, &sug); err != nil {
		return web.Fail(err)
	}

	auditAction := "suggestion.status_updated"
	toastMsg := "Status kamus saran berhasil diperbarui."
	if nextStatus == models.SuggestionApproved {
		auditAction = "suggestion.approved"
		toastMsg = "Saran pemetaan berhasil disetujui."
	}

	_ = actions.RecordAudit(r, actor, auditAction, "suggestion_dictionary", &sug.ID,
		map[string]any{"status": oldStatus},
		map[string]any{"status": sug.Status},
		nil,
	)

	inertia.Flash(r, "toast", toastMsg)

	return web.Back()
}

func DestroySuggestion(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDictionary()); err != nil {
		return web.Fail(err)
	}

	sug, err := model.FromRoute[models.SuggestionDictionary](r, "suggestion")
	if err != nil {
		return web.Fail(err)
	}

	oldValues := suggestionSnapshot(&sug)
	if err := model.Delete(r, &sug); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "suggestion.deleted", "suggestion_dictionary", &sug.ID, oldValues, nil, nil)

	inertia.Flash(r, "toast", "Saran pemetaan berhasil dihapus.")

	return web.Back()
}

func collectRawTerms(rawTerms []string, sourceTerm string) []string {
	seen := make(map[string]bool)
	out := make([]string, 0, len(rawTerms)+1)
	add := func(term string) {
		trimmed := strings.TrimSpace(term)
		if trimmed == "" {
			return
		}
		key := strings.ToLower(trimmed)
		if seen[key] {
			return
		}
		seen[key] = true
		out = append(out, trimmed)
	}
	for _, t := range rawTerms {
		add(t)
	}
	add(sourceTerm)
	return out
}

func normalizeKey(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	s = strings.ReplaceAll(s, " ", "_")
	return strings.ReplaceAll(s, "-", "_")
}

func suggestionSnapshot(sug *models.SuggestionDictionary) map[string]any {
	return map[string]any{
		"entity_type":       sug.EntityType,
		"source_term":       sug.SourceTerm,
		"raw_terms":         sug.EffectiveRawTerms(),
		"target_column_key": sug.TargetColumnKey,
		"instansi_id":       sug.InstansiID,
		"status":            sug.Status,
	}
}
