package templates

import (
	"cmp"
	"context"
	"fmt"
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

var validColumnTypes = []string{
	models.ColumnTypeString,
	models.ColumnTypeNumber,
	models.ColumnTypeDate,
	models.ColumnTypeBoolean,
	models.ColumnTypeEnum,
}

type TemplateFilters struct {
	EntityType string `json:"entity_type"`
}

type StoreTemplateForm struct {
	EntityType       string  `json:"entity_type"`
	Name             string  `json:"name"`
	Description      *string `json:"description"`
	InstansiID       *int64  `json:"instansi_id"`
	SourceTemplateID *int64  `json:"source_template_id"`
}

func (StoreTemplateForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDictionary())
}

func (f *StoreTemplateForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.EntityType, rule.Required, rule.Max(32)),
		rule.Field(&f.Name, rule.Required, rule.Max(255)),
		rule.Field(&f.InstansiID, model.Exists[models.Instansi]()),
		rule.Field(&f.SourceTemplateID, model.Exists[models.DataDictionaryTemplate]()),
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

func Index(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDictionary()); err != nil {
		return web.Fail(err)
	}

	filters, err := r.Query[TemplateFilters]()
	if err != nil {
		return web.Fail(err)
	}

	entityTypes, err := actions.LoadEntityTypes(r)
	if err != nil {
		return web.Fail(err)
	}

	tplQuery := model.Query[models.DataDictionaryTemplate]().With("instansi", "columns")
	if filters.EntityType != "" {
		tplQuery = tplQuery.WhereEq("entity_type", filters.EntityType)
	}
	templates, err := tplQuery.OrderByDesc("is_active").OrderByDesc("version").OrderByDesc("id").Get(r)
	if err != nil {
		return web.Fail(err)
	}
	lockedMap := make(map[int64]bool, len(templates))
	for i := range templates {
		sortColumns(templates[i].Columns)
		locked, err := isTemplateLocked(r, templates[i].ID)
		if err != nil {
			return web.Fail(err)
		}
		lockedMap[templates[i].ID] = locked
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

	return inertia.Render("Templates/Index", inertia.Props{
		"templates":      templates,
		"activeTemplate": activeTemplate,
		"columns":        columns,
		"lockedMap":      lockedMap,
		"instansis":      instansis,
		"divisis":        divisis,
		"entityTypes":    entityTypes,
		"filters":        filters,
	})
}

func Show(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDictionary()); err != nil {
		return web.Fail(err)
	}

	routeTpl, err := model.FromRoute[models.DataDictionaryTemplate](r, "template")
	if err != nil {
		return web.Fail(err)
	}

	tpl, err := model.Query[models.DataDictionaryTemplate]().
		With("instansi", "creator", "columns", "columns.owner_divisi").
		WhereEq("id", routeTpl.ID).
		First(r)
	if err != nil {
		return web.Fail(err)
	}
	sortColumns(tpl.Columns)

	otherVersionsQuery := model.Query[models.DataDictionaryTemplate]().
		With("instansi").
		WhereEq("entity_type", tpl.EntityType)
	if tpl.InstansiID == nil {
		otherVersionsQuery = otherVersionsQuery.WhereNull("instansi_id")
	} else {
		otherVersionsQuery = otherVersionsQuery.WhereEq("instansi_id", *tpl.InstansiID)
	}
	otherVersions, err := otherVersionsQuery.OrderByDesc("version").Get(r)
	if err != nil {
		return web.Fail(err)
	}

	entityTypes, err := actions.LoadEntityTypes(r)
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

	allCols, err := model.Query[models.DataDictionaryColumn]().
		With("owner_divisi").
		OrderByDesc("template_id").
		OrderBy("sort_order").
		OrderBy("id").
		Get(r)
	if err != nil {
		return web.Fail(err)
	}
	seenKeys := make(map[string]struct{}, len(allCols))
	catalogColumns := make([]models.DataDictionaryColumn, 0, len(allCols))
	for _, c := range allCols {
		if _, ok := seenKeys[c.ColumnKey]; ok {
			continue
		}
		seenKeys[c.ColumnKey] = struct{}{}
		catalogColumns = append(catalogColumns, c)
	}

	locked, err := isTemplateLocked(r, tpl.ID)
	if err != nil {
		return web.Fail(err)
	}

	return inertia.Render("Templates/Show", inertia.Props{
		"template":             tpl,
		"isLocked":             locked,
		"otherVersions":        otherVersions,
		"catalogColumns":       catalogColumns,
		"instansis":            instansis,
		"divisis":              divisis,
		"entityTypes":          entityTypes,
		"relationFieldOptions": actions.LoadReferenceTableColumns(r),
	})
}

func StoreTemplate(r *web.Request) *web.Response {
	form, err := r.Validate[StoreTemplateForm]()
	if err != nil {
		return web.Fail(err)
	}

	entityType := normalizeKey(form.EntityType)
	existing, err := model.Query[models.DataDictionaryTemplate]().OrderByDesc("version").Limit(1).Get(r)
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

	instansiID := form.InstansiID
	if instansiID == nil {
		defaultID, err := actions.DefaultSIERInstansiID(r)
		if err != nil {
			return web.Invalid("instansi_id", err.Error())
		}
		instansiID = &defaultID
	}

	tpl := models.DataDictionaryTemplate{
		EntityType:  entityType,
		Version:     nextVersion,
		Name:        strings.TrimSpace(form.Name),
		Description: form.Description,
		InstansiID:  instansiID,
		IsActive:    false,
		CreatedBy:   createdBy,
	}
	err = db.Transaction(r, func(ctx context.Context) error {
		if err := model.Create(ctx, &tpl); err != nil {
			return err
		}
		if form.SourceTemplateID != nil {
			sourceCols, err := model.Query[models.DataDictionaryColumn]().
				WhereEq("template_id", *form.SourceTemplateID).
				OrderBy("sort_order").
				OrderBy("id").
				Get(ctx)
			if err != nil {
				return err
			}
			for _, src := range sourceCols {
				clone := models.DataDictionaryColumn{
					TemplateID:      tpl.ID,
					ColumnKey:       src.ColumnKey,
					DisplayLabel:    src.DisplayLabel,
					DataType:        src.DataType,
					IsRequired:      src.IsRequired,
					IsUniqueKey:     src.IsUniqueKey,
					IsSensitive:     src.IsSensitive,
					IsSystemDefault: src.IsSystemDefault,
					ValidationRules: src.ValidationRules,
					OwnerDivisiID:   src.OwnerDivisiID,
					RelationTarget:  src.RelationTarget,
					SortOrder:       src.SortOrder,
				}
				if err := model.Create(ctx, &clone); err != nil {
					return err
				}
			}
		} else {
			defaultColumns := []models.DataDictionaryColumn{
				{
					TemplateID:      tpl.ID,
					ColumnKey:       "divisi",
					DisplayLabel:    "Divisi",
					DataType:        models.ColumnTypeString,
					IsRequired:      false,
					IsSystemDefault: true,
					SortOrder:       1,
				},
				{
					TemplateID:      tpl.ID,
					ColumnKey:       "kavling",
					DisplayLabel:    "Kavling",
					DataType:        models.ColumnTypeString,
					IsRequired:      false,
					IsSystemDefault: true,
					SortOrder:       2,
				},
				{
					TemplateID:      tpl.ID,
					ColumnKey:       "tenant",
					DisplayLabel:    "Tenant",
					DataType:        models.ColumnTypeString,
					IsRequired:      false,
					IsSystemDefault: true,
					SortOrder:       3,
				},
			}
			for i := range defaultColumns {
				if err := model.Create(ctx, &defaultColumns[i]); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, actor, "dictionary_template.created", "data_dictionary_template", &tpl.ID, nil, map[string]any{
		"entity_type": tpl.EntityType,
		"version":     tpl.Version,
		"name":        tpl.Name,
		"instansi_id": tpl.InstansiID,
	}, nil)

	inertia.Flash(r, "toast", "Templat dokumen berhasil dibuat.")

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

	cols, err := model.Query[models.DataDictionaryColumn]().WhereEq("template_id", tpl.ID).Get(r)
	if err != nil {
		return web.Fail(err)
	}
	if len(cols) == 0 {
		return web.Invalid("template", "Templat belum memiliki kolom. Tambahkan minimal satu kolom sebelum mengaktifkan templat.")
	}
	hasIdentity := false
	for _, c := range cols {
		if c.IsUniqueKey || c.IsSystemDefault {
			hasIdentity = true
			break
		}
	}
	if !hasIdentity {
		return web.Invalid("template", "Templat harus memiliki minimal satu kolom identitas atau kunci unik sebelum diaktifkan.")
	}

	err = db.Transaction(r, func(ctx context.Context) error {
		if _, err := model.Query[models.DataDictionaryTemplate]().
			Where("id", "!=", tpl.ID).
			Update(ctx, db.Values{"is_active": false}); err != nil {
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

	inertia.Flash(r, "toast", "Templat dokumen berhasil diaktifkan.")

	return web.Back()
}

func UpdateTemplate(r *web.Request) *web.Response {
	tpl, err := model.FromRoute[models.DataDictionaryTemplate](r, "template")
	if err != nil {
		return web.Fail(err)
	}

	locked, err := isTemplateLocked(r, tpl.ID)
	if err != nil {
		return web.Fail(err)
	}
	if locked {
		return web.Invalid("template", "Struktur templat terkunci karena sudah digunakan dalam pengajuan atau data terbit. Buat versi baru untuk melakukan perubahan.")
	}

	form, err := r.Validate[StoreTemplateForm]()
	if err != nil {
		return web.Fail(err)
	}

	oldValues := map[string]any{
		"entity_type": tpl.EntityType,
		"name":        tpl.Name,
		"description": tpl.Description,
		"instansi_id": tpl.InstansiID,
	}

	tpl.EntityType = normalizeKey(form.EntityType)
	tpl.Name = strings.TrimSpace(form.Name)
	tpl.Description = form.Description
	if form.InstansiID != nil {
		tpl.InstansiID = form.InstansiID
	}
	if err := model.Save(r, &tpl); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "dictionary_template.updated", "data_dictionary_template", &tpl.ID, oldValues, map[string]any{
		"entity_type": tpl.EntityType,
		"name":        tpl.Name,
		"description": tpl.Description,
		"instansi_id": tpl.InstansiID,
	}, nil)

	inertia.Flash(r, "toast", "Templat dokumen berhasil diperbarui.")

	return web.Back()
}

func DestroyTemplate(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDictionary()); err != nil {
		return web.Fail(err)
	}

	tpl, err := model.FromRoute[models.DataDictionaryTemplate](r, "template")
	if err != nil {
		return web.Fail(err)
	}

	if tpl.IsActive {
		return web.Invalid("template", "Templat dokumen yang sedang aktif tidak dapat dihapus.")
	}

	usedByBatch, err := model.Query[models.ImportBatch]().WhereEq("template_id", tpl.ID).Exists(r)
	if err != nil {
		return web.Fail(err)
	}
	usedByMaster, err := model.Query[models.MasterRecord]().WhereEq("template_id", tpl.ID).Exists(r)
	if err != nil {
		return web.Fail(err)
	}
	if tpl.LockedAt != nil || usedByBatch || usedByMaster {
		return web.Invalid("template", "Templat dokumen tidak dapat dihapus karena sudah digunakan pada pengajuan atau data terbit.")
	}

	oldValues := map[string]any{
		"entity_type": tpl.EntityType,
		"version":     tpl.Version,
		"name":        tpl.Name,
		"instansi_id": tpl.InstansiID,
	}

	if err := model.Delete(r, &tpl); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "dictionary_template.deleted", "data_dictionary_template", &tpl.ID, oldValues, nil, nil)

	inertia.Flash(r, "toast", "Templat dokumen berhasil dihapus.")

	return web.RedirectRoute("templates.index")
}

func StoreColumn(r *web.Request) *web.Response {
	tpl, err := model.FromRoute[models.DataDictionaryTemplate](r, "template")
	if err != nil {
		return web.Fail(err)
	}

	locked, err := isTemplateLocked(r, tpl.ID)
	if err != nil {
		return web.Fail(err)
	}
	if locked {
		return web.Invalid("template", "Struktur templat terkunci karena sudah digunakan dalam pengajuan data. Buat versi baru untuk menambah kolom.")
	}

	form, err := r.Validate[ColumnForm]()
	if err != nil {
		return web.Fail(err)
	}

	columnKey := normalizeKey(form.ColumnKey)
	if columnKey == "" {
		return web.Invalid("column_key", "Kode kolom tidak valid.")
	}
	if resp := validateColumnExtras(r, tpl.ID, 0, columnKey, form.RelationTarget, form.ValidationRules); resp != nil {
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
	if err := db.Transaction(r, func(ctx context.Context) error {
		if err := model.Create(ctx, &col); err != nil {
			return err
		}
		return normalizeTemplateColumnOrder(ctx, tpl.ID)
	}); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "dictionary_column.created", "data_dictionary_column", &col.ID, nil, columnSnapshot(&col), nil)

	inertia.Flash(r, "toast", "Kolom templat berhasil ditambahkan.")

	return web.Back()
}

func UpdateColumn(r *web.Request) *web.Response {
	col, err := model.FromRoute[models.DataDictionaryColumn](r, "column")
	if err != nil {
		return web.Fail(err)
	}

	locked, err := isTemplateLocked(r, col.TemplateID)
	if err != nil {
		return web.Fail(err)
	}
	if locked {
		return web.Invalid("template", "Struktur templat terkunci karena sudah digunakan dalam pengajuan data. Buat versi baru untuk mengubah kolom.")
	}

	form, err := r.Validate[ColumnForm]()
	if err != nil {
		return web.Fail(err)
	}

	columnKey := normalizeKey(form.ColumnKey)
	if columnKey == "" {
		return web.Invalid("column_key", "Kode kolom tidak valid.")
	}
	if resp := validateColumnExtras(r, col.TemplateID, col.ID, columnKey, form.RelationTarget, form.ValidationRules); resp != nil {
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

	if err := db.Transaction(r, func(ctx context.Context) error {
		if err := model.Save(ctx, &col); err != nil {
			return err
		}
		return normalizeTemplateColumnOrder(ctx, col.TemplateID)
	}); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "dictionary_column.updated", "data_dictionary_column", &col.ID, oldValues, columnSnapshot(&col), nil)

	inertia.Flash(r, "toast", "Kolom templat berhasil diperbarui.")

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

	locked, err := isTemplateLocked(r, col.TemplateID)
	if err != nil {
		return web.Fail(err)
	}
	if locked {
		return web.Invalid("template", "Struktur templat terkunci karena sudah digunakan dalam pengajuan data. Buat versi baru untuk menghapus kolom.")
	}

	if col.IsSystemDefault {
		return web.Invalid("column", "Kolom sistem bawaan tidak dapat dihapus.")
	}

	tpl, err := model.Query[models.DataDictionaryTemplate]().WhereEq("id", col.TemplateID).First(r)
	if err != nil {
		return web.Fail(err)
	}

	allCols, err := model.Query[models.DataDictionaryColumn]().WhereEq("template_id", col.TemplateID).Get(r)
	if err != nil {
		return web.Fail(err)
	}
	if tpl.IsActive && len(allCols) <= 1 {
		return web.Invalid("column", "Templat aktif minimal harus memiliki satu kolom.")
	}
	if tpl.IsActive && col.IsUniqueKey {
		otherUnique := false
		for _, c := range allCols {
			if c.ID != col.ID && c.IsUniqueKey {
				otherUnique = true
				break
			}
		}
		if !otherUnique {
			return web.Invalid("column", "Kolom kunci unik terakhir pada templat aktif tidak dapat dihapus.")
		}
	}

	oldValues := columnSnapshot(&col)
	if err := db.Transaction(r, func(ctx context.Context) error {
		if err := model.Delete(ctx, &col); err != nil {
			return err
		}
		return normalizeTemplateColumnOrder(ctx, col.TemplateID)
	}); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "dictionary_column.deleted", "data_dictionary_column", &col.ID, oldValues, nil, nil)

	inertia.Flash(r, "toast", "Kolom templat berhasil dihapus.")

	return web.Back()
}

func validateColumnExtras(r *web.Request, templateID, ignoreID int64, columnKey string, relationTarget *string, validationRules map[string]any) *web.Response {
	rel := normalizeRelationTarget(relationTarget)
	if rel != nil {
		entityTypes, err := actions.LoadEntityTypes(r)
		if err != nil {
			return web.Fail(err)
		}
		refTargets := []string{"divisi", "kavling", "tenant"}
		if !slices.Contains(refTargets, *rel) && !slices.Contains(entityTypes, *rel) {
			return web.Invalid("relation_target", "Referensi data master tidak valid.")
		}
		if validationRules != nil {
			if rawField, ok := validationRules["relation_field"]; ok && rawField != nil {
				relField := strings.TrimSpace(fmt.Sprint(rawField))
				if relField == "" {
					delete(validationRules, "relation_field")
				} else {
					opts := actions.LoadReferenceTableColumns(r)[strings.ToLower(*rel)]
					valid := false
					for _, opt := range opts {
						if opt.Value == relField {
							valid = true
							break
						}
					}
					if !valid {
						return web.Invalid("relation_field", "Kolom acuan referensi tidak valid.")
					}
					validationRules["relation_field"] = relField
				}
			}
		}
	} else if validationRules != nil {
		delete(validationRules, "relation_field")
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

func sortColumns(cols []models.DataDictionaryColumn) {
	slices.SortFunc(cols, func(a, b models.DataDictionaryColumn) int {
		if c := cmp.Compare(a.SortOrder, b.SortOrder); c != 0 {
			return c
		}
		return cmp.Compare(a.ID, b.ID)
	})
}

func isTemplateLocked(ctx context.Context, templateID int64) (bool, error) {
	tpl, err := model.Query[models.DataDictionaryTemplate]().WhereEq("id", templateID).First(ctx)
	if err == nil && tpl.LockedAt != nil {
		return true, nil
	}
	usedByBatch, err := model.Query[models.ImportBatch]().WhereEq("template_id", templateID).Exists(ctx)
	if err != nil {
		return false, err
	}
	if usedByBatch {
		_, _ = db.Exec(ctx, "UPDATE data_dictionary_templates SET locked_at = COALESCE(locked_at, NOW()) WHERE id = ?", templateID)
		return true, nil
	}
	usedByMaster, err := model.Query[models.MasterRecord]().WhereEq("template_id", templateID).Exists(ctx)
	if err != nil {
		return false, err
	}
	if usedByMaster {
		_, _ = db.Exec(ctx, "UPDATE data_dictionary_templates SET locked_at = COALESCE(locked_at, NOW()) WHERE id = ?", templateID)
		return true, nil
	}
	return false, nil
}

func normalizeTemplateColumnOrder(ctx context.Context, templateID int64) error {
	cols, err := model.Query[models.DataDictionaryColumn]().
		WhereEq("template_id", templateID).
		OrderBy("sort_order").
		OrderBy("id").
		Get(ctx)
	if err != nil {
		return err
	}
	sortColumns(cols)
	for i := range cols {
		desired := i + 1
		if cols[i].SortOrder != desired {
			cols[i].SortOrder = desired
			if err := model.Save(ctx, &cols[i]); err != nil {
				return err
			}
		}
	}
	return nil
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
