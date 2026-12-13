package actions

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"maps"
	"strings"

	"go.laravel.com/date"
	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/models"
)

const (
	fuzzyConflictThreshold = 0.80
	sensitiveMaskLabel     = "[Sensitif - perlu pemeriksaan]"
)

// NormalizedLevenshtein computes 1.0 - distance/maxLen on normalized lowercase
// single-spaced strings.
func NormalizedLevenshtein(a, b string) float64 {
	na := normalizeForDistance(a)
	nb := normalizeForDistance(b)
	if na == "" && nb == "" {
		return 1.0
	}
	if na == "" || nb == "" {
		return 0.0
	}

	ra := []rune(na)
	rb := []rune(nb)
	la, lb := len(ra), len(rb)

	prev := make([]int, lb+1)
	curr := make([]int, lb+1)
	for j := 0; j <= lb; j++ {
		prev[j] = j
	}

	for i := 1; i <= la; i++ {
		curr[0] = i
		for j := 1; j <= lb; j++ {
			cost := 1
			if ra[i-1] == rb[j-1] {
				cost = 0
			}
			del := prev[j] + 1
			ins := curr[j-1] + 1
			sub := prev[j-1] + cost
			curr[j] = min(del, min(ins, sub))
		}
		prev, curr = curr, prev
	}

	maxLen := max(la, lb)
	return 1.0 - float64(prev[lb])/float64(maxLen)
}

func normalizeForDistance(s string) string {
	return strings.ToLower(strings.Join(strings.Fields(s), " "))
}

// SuggestRowValues matches cell values in a batch against approved suggestion_dictionary
// entries with scope='value' and populates row.SuggestedData.
// Global rules are applied first, then instansi-specific rules override deterministically.
func SuggestRowValues(ctx context.Context, batch *models.ImportBatch) error {
	sugs, err := model.Query[models.SuggestionDictionary]().
		WhereEq("entity_type", batch.EntityType).
		WhereEq("scope", models.SuggestionScopeValue).
		WhereEq("status", models.SuggestionApproved).
		WhereGroup(func(b *model.Builder[models.SuggestionDictionary]) *model.Builder[models.SuggestionDictionary] {
			return b.WhereNull("instansi_id").OrWhereEq("instansi_id", batch.InstansiID)
		}).
		OrderBy("id").
		Get(ctx)
	if err != nil {
		return err
	}
	if len(sugs) == 0 {
		return nil
	}

	// valueMap[target_column_key][normalized_raw_term] = canonical SourceTerm
	valueMap := make(map[string]map[string]string)
	indexRule := func(s models.SuggestionDictionary) {
		colKey := strings.ToLower(strings.TrimSpace(s.TargetColumnKey))
		if colKey == "" {
			return
		}
		if valueMap[colKey] == nil {
			valueMap[colKey] = make(map[string]string)
		}
		canonical := strings.TrimSpace(s.SourceTerm)
		if canonical == "" {
			return
		}
		for _, term := range s.EffectiveRawTerms() {
			tKey := strings.ToLower(strings.TrimSpace(term))
			if tKey != "" {
				valueMap[colKey][tKey] = canonical
			}
			if normKey := NormalizeTerm(term); normKey != "" {
				valueMap[colKey][normKey] = canonical
			}
		}
	}

	// Global rules first so instansi-specific rules deterministically override them.
	for _, s := range sugs {
		if s.InstansiID == nil {
			indexRule(s)
		}
	}
	for _, s := range sugs {
		if s.InstansiID != nil {
			indexRule(s)
		}
	}

	rows, err := model.Query[models.SubmissionRow]().
		WhereEq("batch_id", batch.ID).
		OrderBy("row_number").
		Get(ctx)
	if err != nil {
		return err
	}

	for i := range rows {
		row := &rows[i]
		src := map[string]any{}
		if row.NormalizedData != nil && len(row.NormalizedData.V) > 0 {
			src = row.NormalizedData.V
		} else if row.RawData.V != nil {
			src = row.RawData.V
		}

		suggested := make(map[string]string)
		for k, v := range src {
			strVal := strings.TrimSpace(fmt.Sprint(v))
			if strVal == "" || v == nil {
				continue
			}
			lKey := strings.ToLower(k)
			lVal := strings.ToLower(strVal)
			if colRules, ok := valueMap[lKey]; ok {
				canonical, found := colRules[lVal]
				if !found {
					canonical, found = colRules[NormalizeTerm(strVal)]
				}
				if found && canonical != strVal {
					suggested[k] = canonical
				}
			}
		}

		var sugJSON *db.JSON[map[string]string]
		if len(suggested) > 0 {
			wrapped := db.NewJSON(suggested)
			sugJSON = &wrapped
		}
		if err := model.Update(ctx, row, db.Values{"suggested_data": sugJSON}); err != nil {
			return err
		}
	}
	return nil
}

func isReferenceColumn(col models.DataDictionaryColumn) bool {
	if col.IsSystemDefault {
		return true
	}
	if col.RelationTarget != nil && strings.TrimSpace(*col.RelationTarget) != "" {
		return true
	}
	switch strings.ToLower(strings.TrimSpace(col.ColumnKey)) {
	case "divisi", "kode_divisi", "kavling", "kode_kavling", "kode_lokasi", "lokasi", "tenant", "kode_tenant":
		return true
	default:
		return false
	}
}

// ReconcileBatch compares valid rows in batch against published master_records,
// earlier rows in the same batch (intra-batch), and pending rows in other
// submitted batches (inter-pending-batch), populating master_code, display_name,
// conflict_row_id, and anomaly_type.
func ReconcileBatch(ctx context.Context, batch *models.ImportBatch) error {
	cols, err := model.Query[models.DataDictionaryColumn]().
		WhereEq("template_id", batch.TemplateID).
		OrderBy("sort_order").
		OrderBy("id").
		Get(ctx)
	if err != nil {
		return err
	}

	masters, err := model.Query[models.MasterRecord]().
		WhereEq("instansi_id", batch.InstansiID).
		WhereEq("entity_type", batch.EntityType).
		WhereEq("status", models.MasterPublished).
		Get(ctx)
	if err != nil {
		return err
	}

	allPublishedMasters, err := model.Query[models.MasterRecord]().
		WhereEq("instansi_id", batch.InstansiID).
		WhereEq("status", models.MasterPublished).
		Get(ctx)
	if err != nil {
		return err
	}

	divisis, err := model.Query[models.Divisi]().WhereEq("is_active", true).Get(ctx)
	if err != nil {
		return err
	}
	kavlings, err := model.Query[models.Kavling]().WhereEq("is_active", true).Get(ctx)
	if err != nil {
		return err
	}
	tenants, err := model.Query[models.Tenant]().WhereEq("is_active", true).Get(ctx)
	if err != nil {
		return err
	}

	byCode := make(map[string]models.MasterRecord, len(masters))
	for _, m := range masters {
		byCode[strings.ToLower(m.MasterCode)] = m
	}

	otherPendingRows, err := loadOtherPendingRows(ctx, batch, cols)
	if err != nil {
		return err
	}
	pendingByCode := make(map[string]*pendingRowEntry, len(otherPendingRows))
	for i := range otherPendingRows {
		k := strings.ToLower(otherPendingRows[i].code)
		if _, exists := pendingByCode[k]; !exists {
			pendingByCode[k] = &otherPendingRows[i]
		}
	}

	rows, err := model.Query[models.SubmissionRow]().
		WhereEq("batch_id", batch.ID).
		WhereEq("validation_status", models.RowValid).
		OrderBy("row_number").
		Get(ctx)
	if err != nil {
		return err
	}

	type seenEntry struct {
		row  *models.SubmissionRow
		code string
		name string
	}
	seenByCode := make(map[string]seenEntry, len(rows))
	seenList := make([]seenEntry, 0, len(rows))

	for i := range rows {
		row := &rows[i]
		masterCode, name := extractCodeAndName(batch.ID, row, cols)
		codeKey := strings.ToLower(masterCode)

		var (
			opType        = "new"
			matchedID     *int64
			conflictID    *int64
			conflictRowID *int64
			anomalyType   *string
			recStatus     = models.ReconcileClean
			simScore      float64
			diffs         []models.FieldDiff
			tenantID      *int64
			divisiID      *int64
			kavlingID     *int64
		)

		if existing, ok := byCode[codeKey]; ok {
			opType = "update"
			matchedID = &existing.ID
			simScore = 1.0
			diffs = buildFieldDiffs(cols, existing, *row)
			if len(diffs) > 0 {
				recStatus = models.ReconcileConflict
				conflictID = &existing.ID
				at := models.AnomalyValueAnomaly
				anomalyType = &at
			}
		} else {
			var bestMaster *models.MasterRecord
			for j := range masters {
				score := NormalizedLevenshtein(name, masters[j].Name)
				if score > simScore {
					simScore = score
					bestMaster = &masters[j]
				}
			}
			if bestMaster != nil && simScore >= fuzzyConflictThreshold {
				recStatus = models.ReconcileConflict
				conflictID = &bestMaster.ID
				diffs = buildFieldDiffs(cols, *bestMaster, *row)
			}
		}

		// Intra-batch duplicate / value anomaly check against earlier rows.
		if prev, ok := seenByCode[codeKey]; ok {
			rowDiffs := buildRowFieldDiffs(cols, *prev.row, *row)
			recStatus = models.ReconcileConflict
			conflictRowID = &prev.row.ID
			simScore = 1.0
			if len(diffs) == 0 {
				diffs = rowDiffs
			}
			at := models.AnomalyIntraDuplicate
			if len(rowDiffs) > 0 {
				at = models.AnomalyValueAnomaly
			}
			anomalyType = &at
		} else {
			var bestPrev *models.SubmissionRow
			var bestScore float64
			for _, prev := range seenList {
				score := NormalizedLevenshtein(name, prev.name)
				if score > bestScore {
					bestScore = score
					bestPrev = prev.row
				}
			}
			if bestPrev != nil && bestScore >= fuzzyConflictThreshold {
				recStatus = models.ReconcileConflict
				conflictRowID = &bestPrev.ID
				if bestScore > simScore {
					simScore = bestScore
				}
				if len(diffs) == 0 {
					diffs = buildRowFieldDiffs(cols, *bestPrev, *row)
				}
				at := models.AnomalyIntraDuplicate
				anomalyType = &at
			}
		}

		// Inter-pending-batch duplicate / value anomaly check.
		if conflictRowID == nil {
			if other, ok := pendingByCode[codeKey]; ok {
				rowDiffs := buildRowFieldDiffs(cols, other.row, *row)
				recStatus = models.ReconcileConflict
				conflictRowID = &other.row.ID
				simScore = 1.0
				if len(diffs) == 0 {
					diffs = rowDiffs
				}
				at := models.AnomalyInterDuplicate
				if len(rowDiffs) > 0 {
					at = models.AnomalyValueAnomaly
				}
				anomalyType = &at
			} else {
				var bestOther *models.SubmissionRow
				var bestScore float64
				for j := range otherPendingRows {
					score := NormalizedLevenshtein(name, otherPendingRows[j].name)
					if score > bestScore {
						bestScore = score
						bestOther = &otherPendingRows[j].row
					}
				}
				if bestOther != nil && bestScore >= fuzzyConflictThreshold {
					recStatus = models.ReconcileConflict
					conflictRowID = &bestOther.ID
					if bestScore > simScore {
						simScore = bestScore
					}
					if len(diffs) == 0 {
						diffs = buildRowFieldDiffs(cols, *bestOther, *row)
					}
					at := models.AnomalyInterDuplicate
					anomalyType = &at
				}
			}
		}

		// Unregistered reference check (divisi, kavling, tenant, lokasi, or RelationTarget).
		if anomalyType == nil {
			var normData, sensData map[string]any
			if row.NormalizedData != nil {
				normData = row.NormalizedData.V
			}
			if row.SensitiveData != nil {
				sensData = row.SensitiveData.V
			}
			for _, col := range cols {
				if !isReferenceColumn(col) {
					continue
				}
				colKey := strings.ToLower(strings.TrimSpace(col.ColumnKey))
				// Skip self-identifying unique key when submitting new master records of that same entity type.
				if col.IsUniqueKey && (colKey == "kode_tenant" && batch.EntityType == models.EntityTenant) {
					continue
				}
				val := strings.TrimSpace(lookupRowValue(normData, sensData, col.ColumnKey))
				if val == "" {
					continue
				}
				lVal := strings.ToLower(val)
				found := false

				refTarget := ""
				if col.RelationTarget != nil {
					refTarget = strings.ToLower(strings.TrimSpace(*col.RelationTarget))
				}

				switch {
				case refTarget == "divisi" || colKey == "divisi" || colKey == "kode_divisi":
					for _, d := range divisis {
						if d.InstansiID == batch.InstansiID && (strings.ToLower(d.Code) == lVal || strings.ToLower(d.Name) == lVal) {
							id := d.ID
							divisiID = &id
							found = true
							break
						}
					}
				case refTarget == "kavling" || colKey == "kavling" || colKey == "kode_kavling":
					for _, k := range kavlings {
						if (k.InstansiID == nil || *k.InstansiID == batch.InstansiID) &&
							(strings.ToLower(k.Code) == lVal || (k.Name != nil && strings.ToLower(*k.Name) == lVal)) {
							id := k.ID
							kavlingID = &id
							found = true
							break
						}
					}
				case refTarget == "tenant" || colKey == "tenant" || colKey == "kode_tenant":
					for _, t := range tenants {
						if (t.InstansiID == nil || *t.InstansiID == batch.InstansiID) &&
							((t.Code != nil && strings.ToLower(*t.Code) == lVal) || strings.ToLower(t.Name) == lVal) {
							id := t.ID
							tenantID = &id
							found = true
							break
						}
					}
				}

				if !found {
					for _, m := range allPublishedMasters {
						if refTarget != "" && m.EntityType != refTarget {
							continue
						}
						if strings.ToLower(m.MasterCode) == lVal || strings.ToLower(m.Name) == lVal {
							found = true
							break
						}
					}
				}

				if !found {
					at := models.AnomalyUnregisteredRef
					anomalyType = &at
					if refTarget == "" {
						recStatus = models.ReconcileConflict
					}
					break
				}
			}
		}

		var diffJSON *db.JSON[[]models.FieldDiff]
		if len(diffs) > 0 {
			wrapped := db.NewJSON(diffs)
			diffJSON = &wrapped
		}

		if err := model.Update(ctx, row, db.Values{
			"operation_type":        opType,
			"matched_master_id":     matchedID,
			"reconciliation_status": recStatus,
			"conflict_master_id":    conflictID,
			"conflict_row_id":       conflictRowID,
			"anomaly_type":          anomalyType,
			"master_code":           &masterCode,
			"display_name":          &name,
			"similarity_score":      &simScore,
			"diff_summary":          diffJSON,
			"tenant_id":             tenantID,
			"divisi_id":             divisiID,
			"kavling_id":            kavlingID,
		}); err != nil {
			return err
		}

		entry := seenEntry{row: row, code: masterCode, name: name}
		if _, exists := seenByCode[codeKey]; !exists {
			seenByCode[codeKey] = entry
		}
		seenList = append(seenList, entry)
	}

	return nil
}

type pendingRowEntry struct {
	row  models.SubmissionRow
	code string
	name string
}

func loadOtherPendingRows(ctx context.Context, batch *models.ImportBatch, cols []models.DataDictionaryColumn) ([]pendingRowEntry, error) {
	otherBatches, err := model.Query[models.ImportBatch]().
		WhereEq("instansi_id", batch.InstansiID).
		WhereEq("entity_type", batch.EntityType).
		Where("id", "!=", batch.ID).
		WhereIn("status", []string{models.BatchSubmitted, models.BatchPartiallyPublished}).
		Get(ctx)
	if err != nil || len(otherBatches) == 0 {
		return nil, err
	}

	batchIDs := make([]int64, len(otherBatches))
	for i, b := range otherBatches {
		batchIDs[i] = b.ID
	}

	otherRows, err := model.Query[models.SubmissionRow]().
		WhereIn("batch_id", batchIDs).
		WhereEq("validation_status", models.RowValid).
		WhereIn("reconciliation_status", []string{
			models.ReconcilePending,
			models.ReconcileClean,
			models.ReconcileConflict,
			models.ReconcileNeedsEvidence,
			models.ReconcileApproved,
		}).
		OrderBy("id").
		Get(ctx)
	if err != nil {
		return nil, err
	}

	entries := make([]pendingRowEntry, 0, len(otherRows))
	for i := range otherRows {
		code, name := extractCodeAndName(otherRows[i].BatchID, &otherRows[i], cols)
		entries = append(entries, pendingRowEntry{row: otherRows[i], code: code, name: name})
	}
	return entries, nil
}

// CorrectRowValues updates normalized/sensitive values of a submission row with a
// mandatory reason and records a before/after audit log entry.
func CorrectRowValues(
	ctx context.Context,
	actor *models.User,
	rowID int64,
	updates map[string]any,
	reason string,
) (models.SubmissionRow, error) {
	trimmedReason := strings.TrimSpace(reason)
	if trimmedReason == "" {
		return models.SubmissionRow{}, errors.New("alasan koreksi wajib diisi")
	}

	var updated models.SubmissionRow
	err := db.Transaction(ctx, func(ctx context.Context) error {
		row, err := model.Find[models.SubmissionRow](ctx, rowID)
		if err != nil {
			return err
		}
		batch, err := model.Find[models.ImportBatch](ctx, row.BatchID)
		if err != nil {
			return err
		}
		cols, err := model.Query[models.DataDictionaryColumn]().
			WhereEq("template_id", batch.TemplateID).
			OrderBy("sort_order").
			OrderBy("id").
			Get(ctx)
		if err != nil {
			return err
		}

		normData := map[string]any{}
		if row.NormalizedData != nil {
			normData = maps.Clone(row.NormalizedData.V)
		}
		sensData := map[string]any{}
		if row.SensitiveData != nil {
			sensData = maps.Clone(row.SensitiveData.V)
		}

		beforeAudit := map[string]any{
			"normalized_data": maps.Clone(normData),
			"sensitive_data":  maps.Clone(sensData),
			"master_code":     row.MasterCode,
			"display_name":    row.DisplayName,
		}

		colsByKey := make(map[string]models.DataDictionaryColumn, len(cols))
		for _, c := range cols {
			colsByKey[c.ColumnKey] = c
		}
		for k, v := range updates {
			col, ok := colsByKey[k]
			if !ok {
				continue
			}
			if col.IsSensitive {
				sensData[k] = v
			} else {
				normData[k] = v
			}
		}

		normJSON := db.NewJSON(normData)
		row.NormalizedData = &normJSON
		var sensJSON *db.JSON[map[string]any]
		if len(sensData) > 0 {
			wrapped := db.NewJSON(sensData)
			sensJSON = &wrapped
			row.SensitiveData = sensJSON
		} else {
			row.SensitiveData = nil
		}

		masterCode, displayName := extractCodeAndName(batch.ID, &row, cols)

		var diffs []models.FieldDiff
		if row.ConflictMasterID != nil {
			if m, mErr := model.Find[models.MasterRecord](ctx, *row.ConflictMasterID); mErr == nil {
				diffs = buildFieldDiffs(cols, m, row)
			}
		} else if row.ConflictRowID != nil {
			if cr, crErr := model.Find[models.SubmissionRow](ctx, *row.ConflictRowID); crErr == nil {
				diffs = buildRowFieldDiffs(cols, cr, row)
			}
		}
		var diffJSON *db.JSON[[]models.FieldDiff]
		if len(diffs) > 0 {
			wrapped := db.NewJSON(diffs)
			diffJSON = &wrapped
		}

		if err := model.Update(ctx, &row, db.Values{
			"normalized_data": normJSON,
			"sensitive_data":  sensJSON,
			"master_code":     &masterCode,
			"display_name":    &displayName,
			"diff_summary":    diffJSON,
		}); err != nil {
			return err
		}

		afterAudit := map[string]any{
			"normalized_data": normData,
			"sensitive_data":  sensData,
			"master_code":     masterCode,
			"display_name":    displayName,
		}
		if err := RecordAudit(ctx, actor, "submission_row.corrected", "submission_row", &row.ID, beforeAudit, afterAudit, &trimmedReason); err != nil {
			return err
		}

		updated = row
		return nil
	})

	return updated, err
}

// MaskSubmissionRowForUser hides sensitive fields and diff values unless user.CanViewSensitive is true.
func MaskSubmissionRowForUser(row *models.SubmissionRow, user *models.User) {
	hasSens := row.SensitiveData != nil && len(row.SensitiveData.V) > 0
	if row.DiffSummary != nil {
		for _, d := range row.DiffSummary.V {
			if d.IsSensitive {
				hasSens = true
				break
			}
		}
	}
	row.HasSensitive = hasSens

	if user != nil && user.CanViewSensitive {
		return
	}

	row.SensitiveData = nil
	if row.HasSensitive && row.OCRExtractedText != nil {
		maskedText := sensitiveMaskLabel
		row.OCRExtractedText = &maskedText
	}
	if row.DiffSummary != nil {
		masked := make([]models.FieldDiff, len(row.DiffSummary.V))
		for i, d := range row.DiffSummary.V {
			if d.IsSensitive {
				if d.OldValue != nil {
					d.OldValue = sensitiveMaskLabel
				}
				if d.NewValue != nil {
					d.NewValue = sensitiveMaskLabel
				}
			}
			masked[i] = d
		}
		wrapped := db.NewJSON(masked)
		row.DiffSummary = &wrapped
	}
}

// MaskMasterForUser hides SensitiveAttributes unless user.CanViewSensitive is true.
func MaskMasterForUser(m *models.MasterRecord, user *models.User) {
	m.HasSensitive = m.SensitiveAttributes != nil && len(m.SensitiveAttributes.V) > 0
	if user != nil && user.CanViewSensitive {
		return
	}
	m.SensitiveAttributes = nil
}

// PublishSubmissionRow publishes a single clean/approved submission row to master_records.
func PublishSubmissionRow(ctx context.Context, actor *models.User, rowID int64) error {
	return db.Transaction(ctx, func(ctx context.Context) error {
		row, err := model.Find[models.SubmissionRow](ctx, rowID)
		if err != nil {
			return err
		}

		batch, err := model.Find[models.ImportBatch](ctx, row.BatchID)
		if err != nil {
			return err
		}

		cols, err := model.Query[models.DataDictionaryColumn]().
			WhereEq("template_id", batch.TemplateID).
			OrderBy("sort_order").
			OrderBy("id").
			Get(ctx)
		if err != nil {
			return err
		}

		skipped, err := publishRowInTx(ctx, actor, &row, &batch, cols)
		if err != nil {
			return err
		}
		if skipped != "" {
			return errors.New(skipped)
		}

		return refreshBatchPublishStats(ctx, &batch)
	})
}

// PublishCleanBatchRows publishes all clean/approved rows in batchID, skipping rows
// with missing parent dependencies or stale-write conflicts.
func PublishCleanBatchRows(ctx context.Context, actor *models.User, batchID int64) (publishedCount int, skippedReasons []string, err error) {
	err = db.Transaction(ctx, func(ctx context.Context) error {
		batch, err := model.Find[models.ImportBatch](ctx, batchID)
		if err != nil {
			return err
		}

		cols, err := model.Query[models.DataDictionaryColumn]().
			WhereEq("template_id", batch.TemplateID).
			OrderBy("sort_order").
			OrderBy("id").
			Get(ctx)
		if err != nil {
			return err
		}

		rows, err := model.Query[models.SubmissionRow]().
			WhereEq("batch_id", batch.ID).
			WhereIn("reconciliation_status", []string{models.ReconcileClean, models.ReconcileApproved}).
			OrderBy("row_number").
			Get(ctx)
		if err != nil {
			return err
		}

		for i := range rows {
			skipped, err := publishRowInTx(ctx, actor, &rows[i], &batch, cols)
			if err != nil {
				return err
			}
			if skipped != "" {
				skippedReasons = append(skippedReasons, skipped)
				continue
			}
			publishedCount++
		}

		return refreshBatchPublishStats(ctx, &batch)
	})

	return publishedCount, skippedReasons, err
}

func publishRowInTx(
	ctx context.Context,
	actor *models.User,
	row *models.SubmissionRow,
	batch *models.ImportBatch,
	cols []models.DataDictionaryColumn,
) (string, error) {
	if row.ReconciliationStatus != models.ReconcileClean && row.ReconciliationStatus != models.ReconcileApproved {
		return fmt.Sprintf("Baris #%d belum berstatus clean atau approved.", row.RowNumber), nil
	}

	normData := map[string]any{}
	if row.NormalizedData != nil {
		normData = maps.Clone(row.NormalizedData.V)
	}
	var sensData map[string]any
	if row.SensitiveData != nil && len(row.SensitiveData.V) > 0 {
		sensData = maps.Clone(row.SensitiveData.V)
	}

	type pendingRelation struct {
		targetID     int64
		relationType string
	}
	var relations []pendingRelation
	var parentMasterID *int64

	// Dependency-safe check (C.4): ensure referenced parent master_records are already published.
	for _, col := range cols {
		if col.RelationTarget == nil || *col.RelationTarget == "" {
			continue
		}
		val := lookupRowValue(normData, nil, col.ColumnKey)
		if val == "" {
			continue
		}
		target, err := model.Query[models.MasterRecord]().
			WhereEq("instansi_id", batch.InstansiID).
			WhereEq("entity_type", *col.RelationTarget).
			WhereEq("master_code", val).
			WhereEq("status", models.MasterPublished).
			First(ctx)
		if err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return fmt.Sprintf("Baris #%d: Menunggu data induk %s (%s) dipublikasikan terlebih dahulu.", row.RowNumber, *col.RelationTarget, val), nil
			}
			return "", err
		}
		if parentMasterID == nil {
			pid := target.ID
			parentMasterID = &pid
		}
		relations = append(relations, pendingRelation{
			targetID:     target.ID,
			relationType: "relates_to_" + *col.RelationTarget,
		})
	}

	masterCode, name := extractCodeAndName(batch.ID, row, cols)
	now := date.Now(ctx)
	var actorID *int64
	if actor != nil {
		actorID = &actor.ID
	}

	// Freshness re-check (C.4): avoid duplicate/stale overwrite on concurrent publishes.
	existing, err := model.Query[models.MasterRecord]().
		WhereEq("instansi_id", batch.InstansiID).
		WhereEq("entity_type", batch.EntityType).
		WhereEq("master_code", masterCode).
		First(ctx)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", err
	}

	var masterID int64
	if err == nil {
		if row.OperationType == "new" && row.ReconciliationStatus != models.ReconcileApproved {
			note := "Konflik terdeteksi saat publikasi: kode master sudah ada"
			if err := model.Update(ctx, row, db.Values{
				"reconciliation_status": models.ReconcileConflict,
				"conflict_master_id":    &existing.ID,
				"reviewer_note":         &note,
			}); err != nil {
				return "", err
			}
			return fmt.Sprintf("Baris #%d: Kode master %s sudah ada di master data (ditandai konflik).", row.RowNumber, masterCode), nil
		}

		mergedAttrs := maps.Clone(existing.Attributes.V)
		if mergedAttrs == nil {
			mergedAttrs = make(map[string]any, len(normData))
		}
		maps.Copy(mergedAttrs, normData)
		attrsJSON := db.NewJSON(mergedAttrs)

		var sensJSON *db.JSON[map[string]any]
		if existing.SensitiveAttributes != nil || len(sensData) > 0 {
			mergedSens := map[string]any{}
			if existing.SensitiveAttributes != nil {
				maps.Copy(mergedSens, existing.SensitiveAttributes.V)
			}
			maps.Copy(mergedSens, sensData)
			wrapped := db.NewJSON(mergedSens)
			sensJSON = &wrapped
		}

		if err := model.Update(ctx, &existing, db.Values{
			"owner_divisi_id":      &batch.DivisiID,
			"name":                 name,
			"attributes":           attrsJSON,
			"sensitive_attributes": sensJSON,
			"parent_master_id":     parentMasterID,
			"status":               models.MasterPublished,
			"source_submission_id": &row.ID,
			"published_by":         actorID,
			"published_at":         &now,
		}); err != nil {
			return "", err
		}
		masterID = existing.ID
	} else {
		var sensJSON *db.JSON[map[string]any]
		if len(sensData) > 0 {
			wrapped := db.NewJSON(sensData)
			sensJSON = &wrapped
		}
		master := models.MasterRecord{
			InstansiID:          batch.InstansiID,
			OwnerDivisiID:       &batch.DivisiID,
			EntityType:          batch.EntityType,
			MasterCode:          masterCode,
			Name:                name,
			Attributes:          db.NewJSON(normData),
			SensitiveAttributes: sensJSON,
			ParentMasterID:      parentMasterID,
			Status:              models.MasterPublished,
			SourceSubmissionID:  &row.ID,
			PublishedBy:         actorID,
			PublishedAt:         &now,
		}
		if err := model.Create(ctx, &master); err != nil {
			return "", err
		}
		masterID = master.ID
	}

	for _, rel := range relations {
		_, relErr := model.Query[models.MasterRelation]().
			WhereEq("source_master_id", masterID).
			WhereEq("target_master_id", rel.targetID).
			WhereEq("relation_type", rel.relationType).
			First(ctx)
		if errors.Is(relErr, sql.ErrNoRows) {
			if err := model.Create(ctx, &models.MasterRelation{
				SourceMasterID: masterID,
				TargetMasterID: rel.targetID,
				RelationType:   rel.relationType,
			}); err != nil {
				return "", err
			}
		} else if relErr != nil {
			return "", relErr
		}
	}

	if err := model.Update(ctx, row, db.Values{
		"reconciliation_status": models.ReconcilePublished,
		"published_master_id":   &masterID,
		"published_at":          &now,
	}); err != nil {
		return "", err
	}

	return "", RecordAudit(ctx, actor, "submission_row.published", "submission_row", &row.ID, nil, map[string]any{
		"master_id":   masterID,
		"master_code": masterCode,
		"entity_type": batch.EntityType,
	}, nil)
}

func refreshBatchPublishStats(ctx context.Context, batch *models.ImportBatch) error {
	publishedRows, err := model.Query[models.SubmissionRow]().
		WhereEq("batch_id", batch.ID).
		WhereEq("reconciliation_status", models.ReconcilePublished).
		Count(ctx)
	if err != nil {
		return err
	}

	status := batch.Status
	if batch.TotalRows > 0 && publishedRows >= batch.TotalRows {
		status = models.BatchPublished
	} else if publishedRows > 0 {
		status = models.BatchPartiallyPublished
	}

	return model.Update(ctx, batch, db.Values{
		"published_rows": publishedRows,
		"status":         status,
	})
}

func extractCodeAndName(batchID int64, row *models.SubmissionRow, cols []models.DataDictionaryColumn) (code string, name string) {
	var normData, sensData map[string]any
	if row.NormalizedData != nil {
		normData = row.NormalizedData.V
	}
	if row.SensitiveData != nil {
		sensData = row.SensitiveData.V
	}

	code = buildUniqueKey(normData, sensData, cols)
	if code == "" {
		code = fmt.Sprintf("ROW-%d-%d", batchID, row.RowNumber)
	}

	for _, col := range cols {
		key := strings.ToLower(col.ColumnKey)
		if strings.HasPrefix(key, "nama") || key == "name" {
			if v := lookupRowValue(normData, sensData, col.ColumnKey); v != "" {
				name = v
				break
			}
		}
	}
	if name == "" {
		name = code
	}
	return code, name
}

func buildFieldDiffs(cols []models.DataDictionaryColumn, existing models.MasterRecord, row models.SubmissionRow) []models.FieldDiff {
	var oldSens map[string]any
	if existing.SensitiveAttributes != nil {
		oldSens = existing.SensitiveAttributes.V
	}
	var newNorm, newSens map[string]any
	if row.NormalizedData != nil {
		newNorm = row.NormalizedData.V
	}
	if row.SensitiveData != nil {
		newSens = row.SensitiveData.V
	}
	return buildDiffsFromMaps(cols, existing.Attributes.V, oldSens, newNorm, newSens)
}

func buildRowFieldDiffs(cols []models.DataDictionaryColumn, prevRow, newRow models.SubmissionRow) []models.FieldDiff {
	var oldNorm, oldSens, newNorm, newSens map[string]any
	if prevRow.NormalizedData != nil {
		oldNorm = prevRow.NormalizedData.V
	}
	if prevRow.SensitiveData != nil {
		oldSens = prevRow.SensitiveData.V
	}
	if newRow.NormalizedData != nil {
		newNorm = newRow.NormalizedData.V
	}
	if newRow.SensitiveData != nil {
		newSens = newRow.SensitiveData.V
	}
	return buildDiffsFromMaps(cols, oldNorm, oldSens, newNorm, newSens)
}

func buildDiffsFromMaps(cols []models.DataDictionaryColumn, oldNorm, oldSens, newNorm, newSens map[string]any) []models.FieldDiff {
	var diffs []models.FieldDiff
	for _, col := range cols {
		var oldVal, newVal any
		if col.IsSensitive {
			oldVal = oldSens[col.ColumnKey]
			newVal = newSens[col.ColumnKey]
		} else {
			oldVal = oldNorm[col.ColumnKey]
			newVal = newNorm[col.ColumnKey]
		}

		if fmt.Sprint(oldVal) == fmt.Sprint(newVal) {
			continue
		}
		if oldVal == nil && newVal == nil {
			continue
		}

		diffs = append(diffs, models.FieldDiff{
			ColumnKey:   col.ColumnKey,
			Label:       col.DisplayLabel,
			OldValue:    oldVal,
			NewValue:    newVal,
			IsSensitive: col.IsSensitive,
		})
	}
	return diffs
}
