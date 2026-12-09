package dictionary

import (
	"context"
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

var validEntityTypes = []string{
	models.EntityTenant,
	models.EntityAset,
	models.EntityLokasi,
	models.EntityUtilitas,
}

var validColumnTypes = []string{
	models.ColumnTypeString,
	models.ColumnTypeNumber,
	models.ColumnTypeDate,
	models.ColumnTypeBoolean,
	models.ColumnTypeEnum,
}

type DictionaryFilters struct {
	EntityType string `json:"entity_type"`
}

type StoreTemplateForm struct {
	EntityType  string  `json:"entity_type"`
	Name        string  `json:"name"`
	Description *string `json:"description"`
	InstansiID  *int64  `json:"instansi_id"`
}

func (StoreTemplateForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDictionary())
}

func (f *StoreTemplateForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.EntityType, rule.Required, rule.In(validEntityTypes...)),
		rule.Field(&f.Name, rule.Required, rule.Max(255)),
		rule.Field(&f.InstansiID, model.Exists[models.Instansi]()),
	)
}

type ColumnForm struct {
	ColumnKey       string         `json:"column_key" transform:"lowercase"`
	DisplayLabel    string         `json:"display_label"`
	DataType        string         `json:"data_type"`
	IsRequired      bool           `json:"is_required"`
	IsUniqueKey     bool           `json:"is_unique_key"`
	IsSensitive     bool           `json:"is_sensitive"`
	ValidationRules map[string]any `json:"validation_rules"`
	OwnerDivisiID   *int64         `json:"owner_divisi_id"`
	RelationTarget  *string        `json:"relation_target"`
	SortOrder       int            `json:"sort_order"`
}

func (ColumnForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDictionary())
}

func (f *ColumnForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.ColumnKey, rule.Required, rule.Max(64)),
		rule.Field(&f.DisplayLabel, rule.Required, rule.Max(255)),
		rule.Field(&f.DataType, rule.Required, rule.In(validColumnTypes...)),
		rule.Field(&f.OwnerDivisiID, model.Exists[models.Divisi]()),
	)
}

type StoreSuggestionForm struct {
	EntityType      string `json:"entity_type"`
	SourceTerm      string `json:"source_term"`
	TargetColumnKey string `json:"target_column_key"`
	InstansiID      *int64 `json:"instansi_id"`
}

func (StoreSuggestionForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDictionary())
}

func (f *StoreSuggestionForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.EntityType, rule.Required, rule.In(validEntityTypes...)),
		rule.Field(&f.SourceTerm, rule.Required, rule.Max(128)),
		rule.Field(&f.TargetColumnKey, rule.Required, rule.Max(64)),
		rule.Field(&f.InstansiID, model.Exists[models.Instansi]()),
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

	tplQuery := model.Query[models.DataDictionaryTemplate]().With("instansi", "columns")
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
	suggestions, err := sugQuery.OrderByDesc("id").Get(r)
	if err != nil {
		return web.Fail(err)
	}

	instansis, err := model.Query[models.Instansi]().OrderBy("code").OrderBy("id").Get(r)
	if err != nil {
		return web.Fail(err)
	}

	divisis, err := model.Query[models.Divisi]().OrderBy("code").OrderBy("id").Get(r)
	if err != nil {
		return web.Fail(err)
	}

	var activeTemplate *models.DataDictionaryTemplate
	var columns []models.DataDictionaryColumn
	for i := range templates {
		if templates[i].IsActive {
			activeTemplate = &templates[i]
			columns = templates[i].Columns
			break
		}
	}

	return inertia.Render("Dictionary/Index", inertia.Props{
		"templates":      templates,
		"activeTemplate": activeTemplate,
		"columns":        columns,
		"suggestions":    suggestions,
		"instansis":      instansis,
		"divisis":        divisis,
		"filters":        filters,
	})
}

func StoreTemplate(r *web.Request) *web.Response {
	form, err := r.Validate[StoreTemplateForm]()
	if err != nil {
		return web.Fail(err)
	}

	verQuery := model.Query[models.DataDictionaryTemplate]().WhereEq("entity_type", form.EntityType)
	if form.InstansiID == nil {
		verQuery = verQuery.WhereNull("instansi_id")
	} else {
		verQuery = verQuery.WhereEq("instansi_id", *form.InstansiID)
	}
	existing, err := verQuery.OrderByDesc("version").Limit(1).Get(r)
	if err != nil {
		return web.Fail(err)
	}

	nextVersion := 1
	if len(existing) > 0 {
		nextVersion = existing[0].Version + 1
	}

	actor := models.CurrentUser(r)
	var createdBy *int64
	if actor != nil {
		createdBy = &actor.ID
	}

	tpl := models.DataDictionaryTemplate{
		EntityType:  form.EntityType,
		Version:     nextVersion,
		Name:        strings.TrimSpace(form.Name),
		Description: form.Description,
		InstansiID:  form.InstansiID,
		IsActive:    false,
		CreatedBy:   createdBy,
	}
	if err := model.Create(r, &tpl); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, actor, "dictionary_template.created", "data_dictionary_template", &tpl.ID, nil, map[string]any{
		"entity_type": tpl.EntityType,
		"version":     tpl.Version,
		"name":        tpl.Name,
		"instansi_id": tpl.InstansiID,
	}, nil)

	inertia.Flash(r, "toast", "Template kamus data berhasil dibuat.")

	return web.Back()
}

func ActivateTemplate(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDictionary()); err != nil {
		return web.Fail(err)
	}

	tpl, err := model.FromRoute[models.DataDictionaryTemplate](r, "template")
	if err != nil {
		return web.Fail(err)
	}

	err = db.Transaction(r, func(ctx context.Context) error {
		deactivateQuery := model.Query[models.DataDictionaryTemplate]().WhereEq("entity_type", tpl.EntityType)
		if tpl.InstansiID == nil {
			deactivateQuery = deactivateQuery.WhereNull("instansi_id")
		} else {
			deactivateQuery = deactivateQuery.WhereEq("instansi_id", *tpl.InstansiID)
		}
		if _, err := deactivateQuery.Update(ctx, db.Values{"is_active": false}); err != nil {
			return err
		}

		tpl.IsActive = true
		return model.Save(ctx, &tpl)
	})
	if err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "dictionary_template.activated", "data_dictionary_template", &tpl.ID, nil, map[string]any{
		"entity_type": tpl.EntityType,
		"version":     tpl.Version,
		"is_active":   true,
	}, nil)

	inertia.Flash(r, "toast", "Template kamus data berhasil diaktifkan.")

	return web.Back()
}

func StoreColumn(r *web.Request) *web.Response {
	tpl, err := model.FromRoute[models.DataDictionaryTemplate](r, "template")
	if err != nil {
		return web.Fail(err)
	}

	form, err := r.Validate[ColumnForm]()
	if err != nil {
		return web.Fail(err)
	}

	columnKey := normalizeKey(form.ColumnKey)
	if resp := validateColumnExtras(r, tpl.ID, 0, columnKey, form.RelationTarget); resp != nil {
		return resp
	}

	col := models.DataDictionaryColumn{
		TemplateID:      tpl.ID,
		ColumnKey:       columnKey,
		DisplayLabel:    strings.TrimSpace(form.DisplayLabel),
		DataType:        form.DataType,
		IsRequired:      form.IsRequired,
		IsUniqueKey:     form.IsUniqueKey,
		IsSensitive:     form.IsSensitive,
		ValidationRules: wrapJSON(form.ValidationRules),
		OwnerDivisiID:   form.OwnerDivisiID,
		RelationTarget:  normalizeRelationTarget(form.RelationTarget),
		SortOrder:       form.SortOrder,
	}
	if err := model.Create(r, &col); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "dictionary_column.created", "data_dictionary_column", &col.ID, nil, columnSnapshot(&col), nil)

	inertia.Flash(r, "toast", "Kolom kamus data berhasil ditambahkan.")

	return web.Back()
}

func UpdateColumn(r *web.Request) *web.Response {
	col, err := model.FromRoute[models.DataDictionaryColumn](r, "column")
	if err != nil {
		return web.Fail(err)
	}

	form, err := r.Validate[ColumnForm]()
	if err != nil {
		return web.Fail(err)
	}

	columnKey := normalizeKey(form.ColumnKey)
	if resp := validateColumnExtras(r, col.TemplateID, col.ID, columnKey, form.RelationTarget); resp != nil {
		return resp
	}

	oldValues := columnSnapshot(&col)
	col.ColumnKey = columnKey
	col.DisplayLabel = strings.TrimSpace(form.DisplayLabel)
	col.DataType = form.DataType
	col.IsRequired = form.IsRequired
	col.IsUniqueKey = form.IsUniqueKey
	col.IsSensitive = form.IsSensitive
	col.ValidationRules = wrapJSON(form.ValidationRules)
	col.OwnerDivisiID = form.OwnerDivisiID
	col.RelationTarget = normalizeRelationTarget(form.RelationTarget)
	col.SortOrder = form.SortOrder

	if err := model.Save(r, &col); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "dictionary_column.updated", "data_dictionary_column", &col.ID, oldValues, columnSnapshot(&col), nil)

	inertia.Flash(r, "toast", "Kolom kamus data berhasil diperbarui.")

	return web.Back()
}

func DestroyColumn(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDictionary()); err != nil {
		return web.Fail(err)
	}

	col, err := model.FromRoute[models.DataDictionaryColumn](r, "column")
	if err != nil {
		return web.Fail(err)
	}

	oldValues := columnSnapshot(&col)
	if err := model.Delete(r, &col); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "dictionary_column.deleted", "data_dictionary_column", &col.ID, oldValues, nil, nil)

	inertia.Flash(r, "toast", "Kolom kamus data berhasil dihapus.")

	return web.Back()
}

func StoreSuggestion(r *web.Request) *web.Response {
	form, err := r.Validate[StoreSuggestionForm]()
	if err != nil {
		return web.Fail(err)
	}

	actor := models.CurrentUser(r)
	var approvedBy *int64
	if actor != nil {
		approvedBy = &actor.ID
	}

	sug := models.SuggestionDictionary{
		EntityType:      form.EntityType,
		SourceTerm:      strings.ToLower(strings.TrimSpace(form.SourceTerm)),
		TargetColumnKey: normalizeKey(form.TargetColumnKey),
		InstansiID:      form.InstansiID,
		Status:          models.SuggestionApproved,
		ApprovedBy:      approvedBy,
	}
	if err := model.Create(r, &sug); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, actor, "suggestion.created", "suggestion_dictionary", &sug.ID, nil, map[string]any{
		"entity_type":       sug.EntityType,
		"source_term":       sug.SourceTerm,
		"target_column_key": sug.TargetColumnKey,
		"status":            sug.Status,
	}, nil)

	inertia.Flash(r, "toast", "Kamus saran berhasil ditambahkan.")

	return web.Back()
}

func ApproveSuggestion(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDictionary()); err != nil {
		return web.Fail(err)
	}

	sug, err := model.FromRoute[models.SuggestionDictionary](r, "suggestion")
	if err != nil {
		return web.Fail(err)
	}

	actor := models.CurrentUser(r)
	var approvedBy *int64
	if actor != nil {
		approvedBy = &actor.ID
	}

	oldStatus := sug.Status
	sug.Status = models.SuggestionApproved
	sug.ApprovedBy = approvedBy
	if err := model.Save(r, &sug); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, actor, "suggestion.approved", "suggestion_dictionary", &sug.ID,
		map[string]any{"status": oldStatus},
		map[string]any{"status": sug.Status},
		nil,
	)

	inertia.Flash(r, "toast", "Saran pemetaan berhasil disetujui.")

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

	oldValues := map[string]any{
		"entity_type":       sug.EntityType,
		"source_term":       sug.SourceTerm,
		"target_column_key": sug.TargetColumnKey,
	}
	if err := model.Delete(r, &sug); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "suggestion.deleted", "suggestion_dictionary", &sug.ID, oldValues, nil, nil)

	inertia.Flash(r, "toast", "Saran pemetaan berhasil dihapus.")

	return web.Back()
}

func validateColumnExtras(r *web.Request, templateID, ignoreID int64, columnKey string, relationTarget *string) *web.Response {
	if rel := normalizeRelationTarget(relationTarget); rel != nil && !slices.Contains(validEntityTypes, *rel) {
		return web.Invalid("relation_target", "Target relasi tidak valid.")
	}

	dupQuery := model.Query[models.DataDictionaryColumn]().
		WhereEq("template_id", templateID).
		WhereEq("column_key", columnKey)
	if ignoreID > 0 {
		dupQuery = dupQuery.Where("id", "!=", ignoreID)
	}
	exists, err := dupQuery.Exists(r)
	if err != nil {
		return web.Fail(err)
	}
	if exists {
		return web.Invalid("column_key", "Kode kolom sudah digunakan pada template ini.")
	}

	return nil
}

func normalizeKey(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	s = strings.ReplaceAll(s, " ", "_")
	return strings.ReplaceAll(s, "-", "_")
}

func normalizeRelationTarget(target *string) *string {
	if target == nil {
		return nil
	}
	trimmed := strings.TrimSpace(*target)
	if trimmed == "" {
		return nil
	}
	return &trimmed
}

func wrapJSON(m map[string]any) *db.JSON[map[string]any] {
	if len(m) == 0 {
		return nil
	}
	wrapped := db.NewJSON(m)
	return &wrapped
}

func columnSnapshot(col *models.DataDictionaryColumn) map[string]any {
	return map[string]any{
		"template_id":     col.TemplateID,
		"column_key":      col.ColumnKey,
		"display_label":   col.DisplayLabel,
		"data_type":       col.DataType,
		"is_required":     col.IsRequired,
		"is_unique_key":   col.IsUniqueKey,
		"is_sensitive":    col.IsSensitive,
		"owner_divisi_id": col.OwnerDivisiID,
		"relation_target": col.RelationTarget,
		"sort_order":      col.SortOrder,
	}
}
