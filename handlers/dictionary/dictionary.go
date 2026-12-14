package dictionary

import (
	"context"
	"errors"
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

var (
	errSuggestionConflict  = errors.New("suggestion conflict")
	errSuggestionDuplicate = errors.New("suggestion duplicate")
)

type DictionaryCategoryOption struct {
	ID             *int64 `json:"id,omitempty"`
	ColumnKey      string `json:"column_key"`
	DisplayLabel   string `json:"display_label"`
	IsUsedByActive bool   `json:"is_used_by_active"`
}

type CategoryForm struct {
	ColumnKey    string `json:"column_key"`
	DisplayLabel string `json:"display_label"`
}

func (CategoryForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDictionary())
}

func (f *CategoryForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.ColumnKey, rule.Required, rule.Max(64)),
		rule.Field(&f.DisplayLabel, rule.Max(255)),
	)
}

type DictionaryFilters struct {
	EntityType string `json:"entity_type"`
	Status     string `json:"status"`
	Scope      string `json:"scope"`
}

type SuggestionForm struct {
	EntityType       string   `json:"entity_type"`
	SourceTerm       string   `json:"source_term"`
	RawTerms         []string `json:"raw_terms"`
	TargetColumnKey  string   `json:"target_column_key"`
	InstansiID       *int64   `json:"instansi_id"`
	Scope            string   `json:"scope"`
	Status           string   `json:"status"`
	ReplaceConflicts bool     `json:"replace_conflicts"`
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
		rule.Field(&f.Scope, rule.When(f.Scope != "", rule.In(models.ValidSuggestionScopes...))),
		rule.Field(&f.Status, rule.When(f.Status != "", rule.In(models.ValidSuggestionStatuses...))),
	)
}

type SuggestionStatusForm struct {
	Status           string `json:"status"`
	Reason           string `json:"reason"`
	ReplaceConflicts bool   `json:"replace_conflicts"`
}

type MergeSuggestionsForm struct {
	PrimaryID int64   `json:"primary_id"`
	SourceIDs []int64 `json:"source_ids"`
}

func (MergeSuggestionsForm) Authorize(r *web.Request) error {
	return auth.Authorize(r, policies.ManageDictionary())
}

func (f *MergeSuggestionsForm) Rules() validation.Rules {
	return validation.For(f,
		rule.Field(&f.PrimaryID, rule.Required),
	)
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

	sugQuery := model.Query[models.SuggestionDictionary]().With("instansi", "approver")
	if filters.EntityType != "" {
		sugQuery = sugQuery.WhereEq("entity_type", filters.EntityType)
	}
	if filters.Status != "" {
		sugQuery = sugQuery.WhereEq("status", filters.Status)
	}
	if filters.Scope != "" {
		sugQuery = sugQuery.WhereEq("scope", filters.Scope)
	}
	suggestions, err := sugQuery.OrderByDesc("id").Get(r)
	if err != nil {
		return web.Fail(err)
	}

	instansis, err := model.Query[models.Instansi]().OrderBy("code").OrderBy("id").Get(r)
	if err != nil {
		return web.Fail(err)
	}

	categories, activeColumnKeys, err := loadMergedCategories(r, suggestions)
	if err != nil {
		return web.Fail(err)
	}

	return inertia.Render("Dictionary/Index", inertia.Props{
		"templates":        templates,
		"suggestions":      suggestions,
		"instansis":        instansis,
		"entityTypes":      entityTypes,
		"categories":       categories,
		"activeColumnKeys": activeColumnKeys,
		"filters":          filters,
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

	scope := strings.TrimSpace(form.Scope)
	if scope == "" {
		scope = models.SuggestionScopeColumn
	}

	sourceTerm := strings.ToLower(terms[0])
	if scope == models.SuggestionScopeValue && strings.TrimSpace(form.SourceTerm) != "" {
		sourceTerm = strings.TrimSpace(form.SourceTerm)
	}

	rawJSON := db.NewJSON(terms)
	sug := models.SuggestionDictionary{
		EntityType:      normalizeKey(form.EntityType),
		SourceTerm:      sourceTerm,
		RawTerms:        &rawJSON,
		TargetColumnKey: normalizeKey(form.TargetColumnKey),
		InstansiID:      form.InstansiID,
		Scope:           scope,
		Status:          status,
		ApprovedBy:      approvedBy,
	}

	var conflictMsg string
	var duplicateMsg string
	var replaced []models.SuggestionDictionary
	err = db.Transaction(r, func(ctx context.Context) error {
		if sug.Status == models.SuggestionApproved {
			if dupMsg, err := findDuplicateCoveredSuggestion(ctx, sug, 0); err != nil {
				return err
			} else if dupMsg != "" {
				duplicateMsg = dupMsg
				return errSuggestionDuplicate
			}
			conflicts, err := findConflictingApprovedSuggestions(ctx, sug, 0)
			if err != nil {
				return err
			}
			if len(conflicts) > 0 {
				if !form.ReplaceConflicts {
					conflictMsg = formatConflictMessage(conflicts)
					return errSuggestionConflict
				}
				if err := disableConflictingSuggestions(ctx, conflicts); err != nil {
					return err
				}
				replaced = conflicts
			}
		}
		return model.Create(ctx, &sug)
	})
	if errors.Is(err, errSuggestionDuplicate) {
		return web.Invalid("raw_terms", duplicateMsg)
	}
	if errors.Is(err, errSuggestionConflict) {
		return web.Invalid("conflict", conflictMsg)
	}
	if err != nil {
		return web.Fail(err)
	}

	for _, old := range replaced {
		replaceReason := fmt.Sprintf("Dinonaktifkan karena digantikan oleh aturan baru #%d", sug.ID)
		_ = actions.RecordAudit(r, actor, "suggestion.disabled", "suggestion_dictionary", &old.ID,
			map[string]any{"status": models.SuggestionApproved, "source_term": old.SourceTerm, "target_column_key": old.TargetColumnKey},
			map[string]any{"status": models.SuggestionDisabled, "source_term": old.SourceTerm, "target_column_key": old.TargetColumnKey},
			&replaceReason,
		)
	}

	_ = actions.RecordAudit(r, actor, "suggestion.created", "suggestion_dictionary", &sug.ID, nil, suggestionSnapshot(&sug), nil)

	inertia.Flash(r, "toast", "Aturan kamus berhasil ditambahkan.")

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

	scope := sug.Scope
	if strings.TrimSpace(form.Scope) != "" {
		scope = strings.TrimSpace(form.Scope)
	}
	if scope == "" {
		scope = models.SuggestionScopeColumn
	}

	sourceTerm := strings.ToLower(terms[0])
	if scope == models.SuggestionScopeValue && strings.TrimSpace(form.SourceTerm) != "" {
		sourceTerm = strings.TrimSpace(form.SourceTerm)
	}

	rawJSON := db.NewJSON(terms)
	sug.EntityType = normalizeKey(form.EntityType)
	sug.SourceTerm = sourceTerm
	sug.RawTerms = &rawJSON
	sug.TargetColumnKey = normalizeKey(form.TargetColumnKey)
	sug.InstansiID = form.InstansiID
	sug.Scope = scope
	sug.Status = status
	sug.ApprovedBy = approvedBy

	var conflictMsg string
	var duplicateMsg string
	var replaced []models.SuggestionDictionary
	err = db.Transaction(r, func(ctx context.Context) error {
		if sug.Status == models.SuggestionApproved {
			if dupMsg, err := findDuplicateCoveredSuggestion(ctx, sug, sug.ID); err != nil {
				return err
			} else if dupMsg != "" {
				duplicateMsg = dupMsg
				return errSuggestionDuplicate
			}
			conflicts, err := findConflictingApprovedSuggestions(ctx, sug, sug.ID)
			if err != nil {
				return err
			}
			if len(conflicts) > 0 {
				if !form.ReplaceConflicts {
					conflictMsg = formatConflictMessage(conflicts)
					return errSuggestionConflict
				}
				if err := disableConflictingSuggestions(ctx, conflicts); err != nil {
					return err
				}
				replaced = conflicts
			}
		}
		return model.Save(ctx, &sug)
	})
	if errors.Is(err, errSuggestionDuplicate) {
		return web.Invalid("raw_terms", duplicateMsg)
	}
	if errors.Is(err, errSuggestionConflict) {
		return web.Invalid("conflict", conflictMsg)
	}
	if err != nil {
		return web.Fail(err)
	}

	for _, old := range replaced {
		replaceReason := fmt.Sprintf("Dinonaktifkan karena digantikan oleh pembaruan aturan #%d", sug.ID)
		_ = actions.RecordAudit(r, actor, "suggestion.disabled", "suggestion_dictionary", &old.ID,
			map[string]any{"status": models.SuggestionApproved, "source_term": old.SourceTerm, "target_column_key": old.TargetColumnKey},
			map[string]any{"status": models.SuggestionDisabled, "source_term": old.SourceTerm, "target_column_key": old.TargetColumnKey},
			&replaceReason,
		)
	}

	_ = actions.RecordAudit(r, actor, "suggestion.updated", "suggestion_dictionary", &sug.ID, oldValues, suggestionSnapshot(&sug), nil)

	inertia.Flash(r, "toast", "Aturan kamus berhasil diperbarui.")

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

	var conflictMsg string
	var duplicateMsg string
	var replaced []models.SuggestionDictionary
	err = db.Transaction(r, func(ctx context.Context) error {
		if nextStatus == models.SuggestionApproved {
			if dupMsg, err := findDuplicateCoveredSuggestion(ctx, sug, sug.ID); err != nil {
				return err
			} else if dupMsg != "" {
				duplicateMsg = dupMsg
				return errSuggestionDuplicate
			}
			conflicts, err := findConflictingApprovedSuggestions(ctx, sug, sug.ID)
			if err != nil {
				return err
			}
			if len(conflicts) > 0 {
				if !form.ReplaceConflicts {
					conflictMsg = formatConflictMessage(conflicts)
					return errSuggestionConflict
				}
				if err := disableConflictingSuggestions(ctx, conflicts); err != nil {
					return err
				}
				replaced = conflicts
			}
		}
		return model.Save(ctx, &sug)
	})
	if errors.Is(err, errSuggestionDuplicate) {
		return web.Invalid("raw_terms", duplicateMsg)
	}
	if errors.Is(err, errSuggestionConflict) {
		return web.Invalid("conflict", conflictMsg)
	}
	if err != nil {
		return web.Fail(err)
	}

	for _, old := range replaced {
		replaceReason := fmt.Sprintf("Dinonaktifkan karena digantikan oleh persetujuan aturan #%d", sug.ID)
		_ = actions.RecordAudit(r, actor, "suggestion.disabled", "suggestion_dictionary", &old.ID,
			map[string]any{"status": models.SuggestionApproved, "source_term": old.SourceTerm, "target_column_key": old.TargetColumnKey},
			map[string]any{"status": models.SuggestionDisabled, "source_term": old.SourceTerm, "target_column_key": old.TargetColumnKey},
			&replaceReason,
		)
	}

	auditAction := "suggestion.status_updated"
	toastMsg := "Status aturan kamus berhasil diperbarui."
	switch nextStatus {
	case models.SuggestionApproved:
		auditAction = "suggestion.approved"
		toastMsg = "Aturan kamus berhasil disetujui."
	case models.SuggestionRejected:
		auditAction = "suggestion.rejected"
		toastMsg = "Usulan aturan kamus ditolak."
	case models.SuggestionDisabled:
		auditAction = "suggestion.disabled"
		toastMsg = "Aturan kamus berhasil dinonaktifkan."
	}

	var reasonPtr *string
	if trimmedReason := strings.TrimSpace(form.Reason); trimmedReason != "" {
		reasonPtr = &trimmedReason
	}

	_ = actions.RecordAudit(r, actor, auditAction, "suggestion_dictionary", &sug.ID,
		map[string]any{"status": oldStatus, "source_term": sug.SourceTerm, "target_column_key": sug.TargetColumnKey},
		map[string]any{"status": sug.Status, "source_term": sug.SourceTerm, "target_column_key": sug.TargetColumnKey},
		reasonPtr,
	)

	inertia.Flash(r, "toast", toastMsg)

	return web.Back()
}

func findConflictingApprovedSuggestions(ctx context.Context, candidate models.SuggestionDictionary, excludeID int64) ([]models.SuggestionDictionary, error) {
	scope := candidate.Scope
	if scope == "" {
		scope = models.SuggestionScopeColumn
	}

	q := model.Query[models.SuggestionDictionary]().
		WhereEq("entity_type", candidate.EntityType).
		WhereEq("scope", scope).
		WhereEq("status", models.SuggestionApproved)
	if candidate.InstansiID == nil {
		q = q.WhereNull("instansi_id")
	} else {
		q = q.WhereEq("instansi_id", *candidate.InstansiID)
	}
	if scope == models.SuggestionScopeValue {
		q = q.WhereEq("target_column_key", candidate.TargetColumnKey)
	}
	if excludeID > 0 {
		q = q.Where("id", "!=", excludeID)
	}

	existing, err := q.OrderBy("id").Get(ctx)
	if err != nil {
		return nil, err
	}

	candTerms := make(map[string]struct{})
	for _, t := range candidate.EffectiveRawTerms() {
		if norm := actions.NormalizeTerm(t); norm != "" {
			candTerms[norm] = struct{}{}
		}
	}
	if len(candTerms) == 0 {
		return nil, nil
	}

	var conflicts []models.SuggestionDictionary
	for _, ex := range existing {
		overlaps := false
		for _, t := range ex.EffectiveRawTerms() {
			if norm := actions.NormalizeTerm(t); norm != "" {
				if _, ok := candTerms[norm]; ok {
					overlaps = true
					break
				}
			}
		}
		if !overlaps {
			continue
		}

		if scope == models.SuggestionScopeValue {
			if actions.NormalizeTerm(ex.SourceTerm) != actions.NormalizeTerm(candidate.SourceTerm) {
				conflicts = append(conflicts, ex)
			}
		} else {
			if normalizeKey(ex.TargetColumnKey) != normalizeKey(candidate.TargetColumnKey) {
				conflicts = append(conflicts, ex)
			}
		}
	}
	return conflicts, nil
}

func findDuplicateCoveredSuggestion(ctx context.Context, candidate models.SuggestionDictionary, excludeID int64) (string, error) {
	scope := candidate.Scope
	if scope == "" {
		scope = models.SuggestionScopeColumn
	}

	q := model.Query[models.SuggestionDictionary]().
		WhereEq("entity_type", candidate.EntityType).
		WhereEq("scope", scope).
		WhereEq("status", models.SuggestionApproved).
		WhereEq("target_column_key", candidate.TargetColumnKey)
	if candidate.InstansiID == nil {
		q = q.WhereNull("instansi_id")
	} else {
		q = q.WhereEq("instansi_id", *candidate.InstansiID)
	}
	if excludeID > 0 {
		q = q.Where("id", "!=", excludeID)
	}

	existing, err := q.OrderBy("id").Get(ctx)
	if err != nil {
		return "", err
	}

	candNorms := make(map[string]string)
	for _, t := range candidate.EffectiveRawTerms() {
		if norm := actions.NormalizeTerm(t); norm != "" {
			candNorms[norm] = t
		}
	}
	if len(candNorms) == 0 {
		return "", nil
	}

	for _, ex := range existing {
		if scope == models.SuggestionScopeValue &&
			actions.NormalizeTerm(ex.SourceTerm) != actions.NormalizeTerm(candidate.SourceTerm) {
			continue
		}
		exNorms := make(map[string]struct{})
		for _, t := range ex.EffectiveRawTerms() {
			if norm := actions.NormalizeTerm(t); norm != "" {
				exNorms[norm] = struct{}{}
			}
		}
		allCovered := true
		overlapping := make([]string, 0)
		for norm, orig := range candNorms {
			if _, ok := exNorms[norm]; ok {
				overlapping = append(overlapping, orig)
			} else {
				allCovered = false
			}
		}
		if allCovered && len(overlapping) > 0 {
			return fmt.Sprintf("Istilah %q sudah tersedia pada aturan aktif yang ada untuk tujuan yang sama. Tidak perlu membuat aturan duplikat.", strings.Join(overlapping, ", ")), nil
		}
	}
	return "", nil
}

func MergeSuggestions(r *web.Request) *web.Response {
	form, err := r.Validate[MergeSuggestionsForm]()
	if err != nil {
		return web.Fail(err)
	}

	sourceIDs := make([]int64, 0, len(form.SourceIDs))
	seenID := map[int64]bool{form.PrimaryID: true}
	for _, id := range form.SourceIDs {
		if id > 0 && !seenID[id] {
			seenID[id] = true
			sourceIDs = append(sourceIDs, id)
		}
	}
	if len(sourceIDs) == 0 {
		return web.Invalid("source_ids", "Pilih minimal satu aturan lain untuk digabungkan.")
	}

	actor := models.CurrentUser(r)
	var primary models.SuggestionDictionary
	var sources []models.SuggestionDictionary
	var oldPrimarySnapshot map[string]any
	var conflictMsg string

	err = db.Transaction(r, func(ctx context.Context) error {
		var err error
		primary, err = model.Find[models.SuggestionDictionary](ctx, form.PrimaryID)
		if err != nil {
			return err
		}
		oldPrimarySnapshot = suggestionSnapshot(&primary)

		primaryScope := primary.Scope
		if primaryScope == "" {
			primaryScope = models.SuggestionScopeColumn
		}

		sources = make([]models.SuggestionDictionary, 0, len(sourceIDs))
		allTerms := append([]string{}, primary.EffectiveRawTerms()...)
		for _, sid := range sourceIDs {
			src, err := model.Find[models.SuggestionDictionary](ctx, sid)
			if err != nil {
				return err
			}
			srcScope := src.Scope
			if srcScope == "" {
				srcScope = models.SuggestionScopeColumn
			}
			if srcScope != primaryScope ||
				normalizeKey(src.EntityType) != normalizeKey(primary.EntityType) ||
				normalizeKey(src.TargetColumnKey) != normalizeKey(primary.TargetColumnKey) ||
				!sameInstansiPtr(src.InstansiID, primary.InstansiID) {
				return errors.New("aturan yang digabungkan harus memiliki cakupan dan istilah standar yang sama")
			}
			if primaryScope == models.SuggestionScopeValue &&
				actions.NormalizeTerm(src.SourceTerm) != actions.NormalizeTerm(primary.SourceTerm) {
				return errors.New("aturan nilai data harus memiliki nilai standar yang sama untuk digabungkan")
			}
			sources = append(sources, src)
			allTerms = append(allTerms, src.EffectiveRawTerms()...)
		}

		mergedTerms := collectRawTerms(allTerms, "")
		if len(mergedTerms) == 0 {
			return errors.New("hasil penggabungan tidak memiliki istilah sumber")
		}

		rawJSON := db.NewJSON(mergedTerms)
		primary.RawTerms = &rawJSON
		if primaryScope == models.SuggestionScopeColumn {
			primary.SourceTerm = strings.ToLower(mergedTerms[0])
		}
		primary.Status = models.SuggestionApproved
		if primary.ApprovedBy == nil && actor != nil {
			primary.ApprovedBy = &actor.ID
		}

		// Ensure merged terms do not conflict with other active rules (excluding the ones being merged).
		conflicts, err := findConflictingApprovedSuggestions(ctx, primary, primary.ID)
		if err != nil {
			return err
		}
		filteredConflicts := make([]models.SuggestionDictionary, 0, len(conflicts))
		for _, c := range conflicts {
			if !seenID[c.ID] {
				filteredConflicts = append(filteredConflicts, c)
			}
		}
		if len(filteredConflicts) > 0 {
			conflictMsg = formatConflictMessage(filteredConflicts)
			return errSuggestionConflict
		}

		if err := model.Save(ctx, &primary); err != nil {
			return err
		}

		for i := range sources {
			src := sources[i]
			src.Status = models.SuggestionDisabled
			if err := model.Save(ctx, &src); err != nil {
				return err
			}
		}
		return nil
	})
	if errors.Is(err, errSuggestionConflict) {
		return web.Invalid("conflict", conflictMsg)
	}
	if err != nil {
		return web.Invalid("merge", err.Error())
	}

	mergedIDs := make([]int64, len(sources))
	for i, src := range sources {
		mergedIDs[i] = src.ID
		reason := fmt.Sprintf("Digabungkan ke aturan #%d", primary.ID)
		_ = actions.RecordAudit(r, actor, "suggestion.disabled", "suggestion_dictionary", &src.ID,
			map[string]any{"status": src.Status, "raw_terms": src.EffectiveRawTerms(), "target_column_key": src.TargetColumnKey},
			map[string]any{"status": models.SuggestionDisabled, "merged_into_id": primary.ID},
			&reason,
		)
	}

	mergeReason := fmt.Sprintf("Menggabungkan %d aturan serupa ke aturan #%d", len(sources), primary.ID)
	afterSnapshot := suggestionSnapshot(&primary)
	afterSnapshot["merged_source_ids"] = mergedIDs
	_ = actions.RecordAudit(r, actor, "suggestion.merged", "suggestion_dictionary", &primary.ID, oldPrimarySnapshot, afterSnapshot, &mergeReason)

	inertia.Flash(r, "toast", fmt.Sprintf("Berhasil menggabungkan %d aturan ke dalam satu aturan aktif.", len(sources)+1))
	return web.Back()
}

func sameInstansiPtr(a, b *int64) bool {
	if a == nil && b == nil {
		return true
	}
	if a == nil || b == nil {
		return false
	}
	return *a == *b
}

func disableConflictingSuggestions(ctx context.Context, conflicts []models.SuggestionDictionary) error {
	for i := range conflicts {
		c := conflicts[i]
		c.Status = models.SuggestionDisabled
		if err := model.Save(ctx, &c); err != nil {
			return err
		}
	}
	return nil
}

func formatConflictMessage(conflicts []models.SuggestionDictionary) string {
	parts := make([]string, 0, len(conflicts))
	for _, c := range conflicts {
		if c.Scope == models.SuggestionScopeValue {
			parts = append(parts, fmt.Sprintf("#%d (%s → %s)", c.ID, strings.Join(c.EffectiveRawTerms(), ", "), c.SourceTerm))
		} else {
			parts = append(parts, fmt.Sprintf("#%d (%s → %s)", c.ID, strings.Join(c.EffectiveRawTerms(), ", "), c.TargetColumnKey))
		}
	}
	return fmt.Sprintf("Terdapat aturan aktif yang bertentangan dalam konteks yang sama: %s. Konfirmasi penggantian aturan atau nonaktifkan aturan lama terlebih dahulu.", strings.Join(parts, "; "))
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

	inertia.Flash(r, "toast", "Aturan kamus berhasil dihapus.")

	return web.Back()
}

func StoreCategory(r *web.Request) *web.Response {
	form, err := r.Validate[CategoryForm]()
	if err != nil {
		return web.Fail(err)
	}

	colKey := normalizeKey(form.ColumnKey)
	if colKey == "" {
		return web.Invalid("column_key", "Kode kategori kolom wajib diisi.")
	}

	exists, err := model.Query[models.DictionaryCategory]().WhereEq("column_key", colKey).Exists(r)
	if err != nil {
		return web.Fail(err)
	}
	if exists {
		return web.Invalid("column_key", "Kode kategori kolom sudah ada.")
	}

	label := strings.TrimSpace(form.DisplayLabel)
	if label == "" {
		label = colKey
	}

	cat := models.DictionaryCategory{
		ColumnKey:    colKey,
		DisplayLabel: label,
	}
	if err := model.Create(r, &cat); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "dictionary_category.created", "dictionary_category", &cat.ID, nil, map[string]any{
		"column_key":    cat.ColumnKey,
		"display_label": cat.DisplayLabel,
	}, nil)

	inertia.Flash(r, "toast", "Kategori kolom berhasil ditambahkan.")

	return web.Back()
}

func DestroyCategory(r *web.Request) *web.Response {
	if err := auth.Authorize(r, policies.ManageDictionary()); err != nil {
		return web.Fail(err)
	}

	cat, err := model.FromRoute[models.DictionaryCategory](r, "category")
	if err != nil {
		return web.Fail(err)
	}

	used, err := isColumnKeyUsedByActiveTemplate(r, cat.ColumnKey)
	if err != nil {
		return web.Fail(err)
	}
	if used {
		return web.Invalid("category", "Kategori tidak dapat dihapus karena masih digunakan oleh template aktif.")
	}

	oldValues := map[string]any{
		"column_key":    cat.ColumnKey,
		"display_label": cat.DisplayLabel,
	}
	if err := model.Delete(r, &cat); err != nil {
		return web.Fail(err)
	}

	_ = actions.RecordAudit(r, models.CurrentUser(r), "dictionary_category.deleted", "dictionary_category", &cat.ID, oldValues, nil, nil)

	inertia.Flash(r, "toast", "Kategori kolom berhasil dihapus.")

	return web.Back()
}

func isColumnKeyUsedByActiveTemplate(r *web.Request, columnKey string) (bool, error) {
	activeTemplates, err := model.Query[models.DataDictionaryTemplate]().WhereEq("is_active", true).Get(r)
	if err != nil || len(activeTemplates) == 0 {
		return false, err
	}
	ids := make([]int64, len(activeTemplates))
	for i, t := range activeTemplates {
		ids[i] = t.ID
	}
	return model.Query[models.DataDictionaryColumn]().
		WhereIn("template_id", ids).
		WhereEq("column_key", columnKey).
		Exists(r)
}

func loadMergedCategories(r *web.Request, suggestions []models.SuggestionDictionary) ([]DictionaryCategoryOption, []string, error) {
	activeTemplates, err := model.Query[models.DataDictionaryTemplate]().
		WhereEq("is_active", true).
		With("columns").
		Get(r)
	if err != nil {
		return nil, nil, err
	}

	activeColMap := make(map[string]string)
	activeColumnKeys := make([]string, 0)
	for _, tpl := range activeTemplates {
		for _, col := range tpl.Columns {
			if _, ok := activeColMap[col.ColumnKey]; !ok {
				activeColMap[col.ColumnKey] = col.DisplayLabel
				activeColumnKeys = append(activeColumnKeys, col.ColumnKey)
			}
		}
	}
	slices.Sort(activeColumnKeys)

	dbCats, err := model.Query[models.DictionaryCategory]().OrderBy("column_key").Get(r)
	if err != nil {
		return nil, nil, err
	}

	seen := make(map[string]bool)
	out := make([]DictionaryCategoryOption, 0, len(dbCats)+len(activeColumnKeys))
	for i := range dbCats {
		c := dbCats[i]
		seen[c.ColumnKey] = true
		_, used := activeColMap[c.ColumnKey]
		id := c.ID
		out = append(out, DictionaryCategoryOption{
			ID:             &id,
			ColumnKey:      c.ColumnKey,
			DisplayLabel:   c.DisplayLabel,
			IsUsedByActive: used,
		})
	}
	for _, key := range activeColumnKeys {
		if seen[key] {
			continue
		}
		seen[key] = true
		out = append(out, DictionaryCategoryOption{
			ColumnKey:      key,
			DisplayLabel:   activeColMap[key],
			IsUsedByActive: true,
		})
	}
	for _, s := range suggestions {
		if s.TargetColumnKey == "" || seen[s.TargetColumnKey] {
			continue
		}
		seen[s.TargetColumnKey] = true
		_, used := activeColMap[s.TargetColumnKey]
		out = append(out, DictionaryCategoryOption{
			ColumnKey:      s.TargetColumnKey,
			DisplayLabel:   s.TargetColumnKey,
			IsUsedByActive: used,
		})
	}

	return out, activeColumnKeys, nil
}

func collectRawTerms(rawTerms []string, sourceTerm string) []string {
	seen := make(map[string]bool)
	out := make([]string, 0, len(rawTerms)+1)
	add := func(term string) {
		trimmed := strings.TrimSpace(term)
		if trimmed == "" {
			return
		}
		key := actions.NormalizeTerm(trimmed)
		if key == "" {
			key = strings.ToLower(trimmed)
		}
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
		"scope":             sug.Scope,
		"status":            sug.Status,
	}
}
