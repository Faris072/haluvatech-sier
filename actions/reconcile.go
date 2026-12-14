package actions

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"maps"
	"math"
	"slices"
	"strconv"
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
	valueMap, err := loadApprovedValueDictionary(ctx, batch.EntityType, batch.InstansiID)
	if err != nil {
		return err
	}
	if len(valueMap) == 0 {
		return nil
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

func formatUnregisteredRefNote(col models.DataDictionaryColumn, colKey, refTarget, relField, val string) string {
	fieldLabel := relField
	if fieldLabel == "" {
		fieldLabel = "code/name"
	}
	target := refTarget
	if target == "" {
		switch colKey {
		case "divisi", "kode_divisi":
			target = "divisi"
		case "kavling", "kode_kavling":
			target = "kavling"
		case "tenant", "kode_tenant":
			target = "tenant"
		}
	}
	switch target {
	case "divisi":
		return fmt.Sprintf("Kolom %s: Nilai %q tidak ditemukan di referensi Divisi (%s).", col.DisplayLabel, val, fieldLabel)
	case "kavling":
		return fmt.Sprintf("Kolom %s: Nilai %q tidak ditemukan di referensi Kavling (%s).", col.DisplayLabel, val, fieldLabel)
	case "tenant":
		return fmt.Sprintf("Kolom %s: Nilai %q tidak ditemukan di referensi Tenant (%s).", col.DisplayLabel, val, fieldLabel)
	default:
		return fmt.Sprintf("Kolom %s: Nilai %q tidak ditemukan di Master Data.", col.DisplayLabel, val)
	}
}

func isAutoUnregisteredRefNote(note *string) bool {
	if note == nil {
		return false
	}
	s := strings.TrimSpace(*note)
	return (strings.HasPrefix(s, "Kolom ") && strings.Contains(s, " tidak ditemukan di ")) ||
		strings.Contains(s, "Data Referensi")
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

	refCache, err := loadReferenceValidationCache(ctx, batch.InstansiID)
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
	pendingByRowSig := make(map[string]*pendingRowEntry, len(otherPendingRows))
	for i := range otherPendingRows {
		if otherPendingRows[i].hasRealCode {
			k := strings.ToLower(otherPendingRows[i].code)
			if _, exists := pendingByCode[k]; !exists {
				pendingByCode[k] = &otherPendingRows[i]
			}
		} else if otherPendingRows[i].rowSig != "" {
			if _, exists := pendingByRowSig[otherPendingRows[i].rowSig]; !exists {
				pendingByRowSig[otherPendingRows[i].rowSig] = &otherPendingRows[i]
			}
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
		row         *models.SubmissionRow
		code        string
		name        string
		hasRealCode bool
		hasRealName bool
		rowSig      string
	}
	seenByCode := make(map[string]seenEntry, len(rows))
	seenByRowSig := make(map[string]seenEntry, len(rows))
	seenList := make([]seenEntry, 0, len(rows))

	for i := range rows {
		row := &rows[i]
		if row.ReconciliationStatus == models.ReconcilePublished || row.ReconciliationStatus == models.ReconcileRejected {
			continue
		}
		id := extractRowIdentity(batch.ID, row, cols)
		masterCode := id.code
		name := id.displayName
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

		if existing, ok := byCode[codeKey]; id.hasRealCode && ok {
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
		} else if id.hasRealName {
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
		if id.hasRealCode {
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
			} else if id.hasRealName {
				var bestPrev *models.SubmissionRow
				var bestScore float64
				for _, prev := range seenList {
					if !prev.hasRealName {
						continue
					}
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
		} else if id.rowSig != "" {
			if prev, ok := seenByRowSig[id.rowSig]; ok {
				recStatus = models.ReconcileConflict
				conflictRowID = &prev.row.ID
				simScore = 1.0
				at := models.AnomalyIntraDuplicate
				anomalyType = &at
			}
		}

		// Inter-pending-batch duplicate / value anomaly check.
		if conflictRowID == nil {
			if id.hasRealCode {
				if other, ok := pendingByCode[codeKey]; ok {
					rowDiffs := buildRowFieldDiffs(cols, other.row, *row)
					if len(rowDiffs) > 0 {
						recStatus = models.ReconcileConflict
						conflictRowID = &other.row.ID
						simScore = 1.0
						if len(diffs) == 0 {
							diffs = rowDiffs
						}
						at := models.AnomalyValueAnomaly
						anomalyType = &at
					} else if other.divisiID == batch.DivisiID {
						recStatus = models.ReconcileConflict
						conflictRowID = &other.row.ID
						simScore = 1.0
						at := models.AnomalyInterDuplicate
						anomalyType = &at
					}
					// Different division with zero conflicting values = complementary partial data (allowed).
				} else if id.hasRealName {
					var bestOther *models.SubmissionRow
					var bestScore float64
					for j := range otherPendingRows {
						if !otherPendingRows[j].hasRealName {
							continue
						}
						if otherPendingRows[j].divisiID != batch.DivisiID && otherPendingRows[j].code != codeKey {
							continue
						}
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
			} else if id.rowSig != "" {
				if other, ok := pendingByRowSig[id.rowSig]; ok {
					recStatus = models.ReconcileConflict
					conflictRowID = &other.row.ID
					simScore = 1.0
					at := models.AnomalyInterDuplicate
					anomalyType = &at
				}
			}
		}

		// Unified Data Referensi check (divisi, kavling, tenant, or RelationTarget).
		var refNote *string
		refRes := validateRowReferences(batch, row, cols, refCache)
		tenantID = refRes.TenantID
		divisiID = refRes.DivisiID
		kavlingID = refRes.KavlingID
		if !refRes.Valid && anomalyType == nil {
			at := models.AnomalyUnregisteredRef
			anomalyType = &at
			recStatus = models.ReconcileConflict
			if len(refRes.Diffs) > 0 && len(diffs) == 0 {
				diffs = append(diffs, refRes.Diffs...)
			}
			if refRes.Message != "" {
				msg := refRes.Message
				refNote = &msg
			}
		}

		var diffJSON *db.JSON[[]models.FieldDiff]
		if len(diffs) > 0 {
			wrapped := db.NewJSON(diffs)
			diffJSON = &wrapped
		}

		updateVals := db.Values{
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
		}
		if refNote != nil {
			updateVals["reviewer_note"] = refNote
		} else if isAutoUnregisteredRefNote(row.ReviewerNote) {
			updateVals["reviewer_note"] = nil
		}
		if err := model.Update(ctx, row, updateVals); err != nil {
			return err
		}

		entry := seenEntry{
			row:         row,
			code:        masterCode,
			name:        name,
			hasRealCode: id.hasRealCode,
			hasRealName: id.hasRealName,
			rowSig:      id.rowSig,
		}
		if id.hasRealCode {
			if _, exists := seenByCode[codeKey]; !exists {
				seenByCode[codeKey] = entry
			}
		} else if id.rowSig != "" {
			if _, exists := seenByRowSig[id.rowSig]; !exists {
				seenByRowSig[id.rowSig] = entry
			}
		}
		seenList = append(seenList, entry)
	}

	return nil
}

type pendingRowEntry struct {
	row         models.SubmissionRow
	divisiID    int64
	code        string
	name        string
	hasRealCode bool
	hasRealName bool
	rowSig      string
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
	divisiByBatch := make(map[int64]int64, len(otherBatches))
	for i, b := range otherBatches {
		batchIDs[i] = b.ID
		divisiByBatch[b.ID] = b.DivisiID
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
		id := extractRowIdentity(otherRows[i].BatchID, &otherRows[i], cols)
		entries = append(entries, pendingRowEntry{
			row:         otherRows[i],
			divisiID:    divisiByBatch[otherRows[i].BatchID],
			code:        id.code,
			name:        id.displayName,
			hasRealCode: id.hasRealCode,
			hasRealName: id.hasRealName,
			rowSig:      id.rowSig,
		})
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
		if row.ReconciliationStatus == models.ReconcilePublished {
			return errors.New("data sudah diterbitkan dan tidak dapat dikoreksi ulang")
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

		fieldChanges := make([]TraceFieldChange, 0, len(updates))
		for k, v := range updates {
			col, ok := colsByKey[k]
			if !ok {
				continue
			}
			var oldVal any
			if col.IsSensitive {
				oldVal = sensData[k]
			} else {
				oldVal = normData[k]
			}
			// Skip no-op changes (business-equal or both empty)
			if (isEmptyAttrValue(oldVal) && isEmptyAttrValue(v)) ||
				(!isEmptyAttrValue(oldVal) && !isEmptyAttrValue(v) && valuesBusinessEqual(col, oldVal, v)) {
				continue
			}
			// Do not overwrite an existing non-empty value with blank whitespace
			if isEmptyAttrValue(v) && !isEmptyAttrValue(oldVal) {
				continue
			}
			strVal := ""
			isNumericInput := false
			switch n := v.(type) {
			case float64:
				strVal = strconv.FormatFloat(n, 'f', -1, 64)
				isNumericInput = true
			case float32:
				strVal = strconv.FormatFloat(float64(n), 'f', -1, 32)
				isNumericInput = true
			case int:
				strVal = strconv.Itoa(n)
				isNumericInput = true
			case int64:
				strVal = strconv.FormatInt(n, 10)
				isNumericInput = true
			default:
				if v != nil {
					strVal = strings.TrimSpace(fmt.Sprint(v))
				}
			}
			parsed, valErr := validateColumnValue(col, strVal)
			if valErr != "" {
				return errors.New(valErr)
			}
			if isNumericInput && col.DataType != models.ColumnTypeNumber && col.DataType != models.ColumnTypeBoolean {
				parsed = v
			}
			if col.IsSensitive {
				sensData[k] = parsed
			} else {
				normData[k] = parsed
			}
			fieldChanges = append(fieldChanges, TraceFieldChange{
				ColumnKey:   col.ColumnKey,
				Label:       col.DisplayLabel,
				OldValue:    oldVal,
				NewValue:    v,
				IsSensitive: col.IsSensitive,
			})
		}

		if len(fieldChanges) == 0 {
			return errors.New("tidak ada perubahan nilai untuk disimpan")
		}

		normJSON := db.NewJSON(normData)
		var sensJSON *db.JSON[map[string]any]
		if len(sensData) > 0 {
			wrapped := db.NewJSON(sensData)
			sensJSON = &wrapped
		}

		// Evaluate derived code/name/diffs/references on a copy so model.Update sees the real diff on &row.
		evalRow := row
		evalRow.NormalizedData = &normJSON
		evalRow.SensitiveData = sensJSON

		masterCode, displayName := extractCodeAndName(batch.ID, &evalRow, cols)

		var diffs []models.FieldDiff
		if row.ConflictMasterID != nil {
			if m, mErr := model.Find[models.MasterRecord](ctx, *row.ConflictMasterID); mErr == nil {
				diffs = buildFieldDiffs(cols, m, evalRow)
			}
		} else if row.ConflictRowID != nil {
			if cr, crErr := model.Find[models.SubmissionRow](ctx, *row.ConflictRowID); crErr == nil {
				diffs = buildRowFieldDiffs(cols, cr, evalRow)
			}
		}

		// Re-run Data Referensi validation after manual correction (without auto-publishing or clearing needs_evidence)
		updateVals := db.Values{
			"normalized_data": &normJSON,
			"sensitive_data":  sensJSON,
			"master_code":     &masterCode,
			"display_name":    &displayName,
		}
		if refCache, refErr := loadReferenceValidationCache(ctx, batch.InstansiID); refErr == nil {
			refRes := validateRowReferences(&batch, &evalRow, cols, refCache)
			updateVals["tenant_id"] = refRes.TenantID
			updateVals["divisi_id"] = refRes.DivisiID
			updateVals["kavling_id"] = refRes.KavlingID
			if !refRes.Valid {
				at := models.AnomalyUnregisteredRef
				updateVals["anomaly_type"] = &at
				if row.ReconciliationStatus != models.ReconcileNeedsEvidence && row.ReconciliationStatus != models.ReconcilePublished {
					updateVals["reconciliation_status"] = models.ReconcileConflict
				}
				if len(diffs) == 0 && len(refRes.Diffs) > 0 {
					diffs = append(diffs, refRes.Diffs...)
				}
			} else if row.AnomalyType != nil && *row.AnomalyType == models.AnomalyUnregisteredRef {
				if len(diffs) > 0 {
					at := models.AnomalyValueAnomaly
					updateVals["anomaly_type"] = &at
				} else {
					updateVals["anomaly_type"] = nil
					if row.ReconciliationStatus == models.ReconcileConflict {
						updateVals["reconciliation_status"] = models.ReconcileClean
					}
				}
			}
		}

		var diffJSON *db.JSON[[]models.FieldDiff]
		if len(diffs) > 0 {
			wrapped := db.NewJSON(diffs)
			diffJSON = &wrapped
		}
		updateVals["diff_summary"] = diffJSON

		if err := model.Update(ctx, &row, updateVals); err != nil {
			return err
		}

		afterAudit := map[string]any{
			"batch_id":        batch.ID,
			"divisi_id":       batch.DivisiID,
			"row_number":      row.RowNumber,
			"field_changes":   fieldChanges,
			"normalized_data": normData,
			"sensitive_data":  sensData,
			"master_code":     masterCode,
			"display_name":    displayName,
		}
		if err := RecordAudit(ctx, actor, "submission_row.corrected", "submission_row", &row.ID, beforeAudit, afterAudit, &trimmedReason); err != nil {
			return err
		}

		if err := ReconcileBatch(ctx, &batch); err != nil {
			return err
		}

		reconciled, err := model.Find[models.SubmissionRow](ctx, row.ID)
		if err != nil {
			return err
		}
		updated = reconciled
		return nil
	})

	return updated, err
}

// MaskSubmissionRowForUser hides sensitive fields and diff values unless user.CanViewSensitive is true.
func MaskSubmissionRowForUser(row *models.SubmissionRow, user *models.User) {
	MaskSubmissionRowWithColumns(row, user, nil, nil)
}

// MaskSubmissionRowWithColumns hides sensitive fields across original_raw_data, raw_data,
// normalized_data, sensitive_data, suggested_data, OCR text, and diff_summary unless authorized.
func MaskSubmissionRowWithColumns(
	row *models.SubmissionRow,
	user *models.User,
	cols []models.DataDictionaryColumn,
	mapping map[string]string,
) {
	sensKeys := make(map[string]bool)
	if row.SensitiveData != nil {
		for k := range row.SensitiveData.V {
			sensKeys[strings.ToLower(strings.TrimSpace(k))] = true
		}
	}
	if row.DiffSummary != nil {
		for _, d := range row.DiffSummary.V {
			if d.IsSensitive {
				sensKeys[strings.ToLower(strings.TrimSpace(d.ColumnKey))] = true
			}
		}
	}
	sensColKeys := make(map[string]bool)
	for _, c := range cols {
		if c.IsSensitive {
			sensColKeys[c.ColumnKey] = true
			sensKeys[strings.ToLower(strings.TrimSpace(c.ColumnKey))] = true
			sensKeys[strings.ToLower(strings.TrimSpace(c.DisplayLabel))] = true
		}
	}
	for rawH, targetK := range mapping {
		if sensColKeys[targetK] {
			sensKeys[strings.ToLower(strings.TrimSpace(rawH))] = true
		}
	}

	hasSens := len(sensKeys) > 0
	row.HasSensitive = hasSens

	if user != nil && user.CanViewSensitive {
		return
	}

	maskMapInPlace := func(src map[string]any) map[string]any {
		if len(src) == 0 || len(sensKeys) == 0 {
			return src
		}
		cloned := maps.Clone(src)
		for k, v := range cloned {
			if sensKeys[strings.ToLower(strings.TrimSpace(k))] && !isEmptyAttrValue(v) {
				cloned[k] = sensitiveMaskLabel
			}
		}
		return cloned
	}

	row.SensitiveData = nil
	if row.OriginalRawData != nil && len(row.OriginalRawData.V) > 0 {
		wrapped := db.NewJSON(maskMapInPlace(row.OriginalRawData.V))
		row.OriginalRawData = &wrapped
	}
	if len(row.RawData.V) > 0 {
		row.RawData = db.NewJSON(maskMapInPlace(row.RawData.V))
	}
	if row.NormalizedData != nil && len(row.NormalizedData.V) > 0 {
		wrapped := db.NewJSON(maskMapInPlace(row.NormalizedData.V))
		row.NormalizedData = &wrapped
	}
	if row.SuggestedData != nil && len(row.SuggestedData.V) > 0 && len(sensKeys) > 0 {
		clonedSug := maps.Clone(row.SuggestedData.V)
		for k, v := range clonedSug {
			if sensKeys[strings.ToLower(strings.TrimSpace(k))] && strings.TrimSpace(v) != "" {
				clonedSug[k] = sensitiveMaskLabel
			}
		}
		wrapped := db.NewJSON(clonedSug)
		row.SuggestedData = &wrapped
	}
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
			WhereIn("reconciliation_status", []string{models.ReconcileClean, models.ReconcileApproved, models.ReconcileConflict}).
			OrderBy("row_number").
			Get(ctx)
		if err != nil {
			return err
		}

		for i := range rows {
			if rows[i].ReconciliationStatus == models.ReconcileConflict &&
				(rows[i].AnomalyType == nil || *rows[i].AnomalyType != models.AnomalyUnregisteredRef) {
				continue
			}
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
	isRefOnlyConflict := row.ReconciliationStatus == models.ReconcileConflict &&
		row.AnomalyType != nil && *row.AnomalyType == models.AnomalyUnregisteredRef
	if row.ReconciliationStatus != models.ReconcileClean &&
		row.ReconciliationStatus != models.ReconcileApproved &&
		!isRefOnlyConflict {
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

	// Unified Data Referensi + parent MasterRecord dependency check.
	refCache, err := loadReferenceValidationCache(ctx, batch.InstansiID)
	if err != nil {
		return "", err
	}
	refRes := validateRowReferences(batch, row, cols, refCache)
	if !refRes.Valid {
		return fmt.Sprintf("Baris #%d: %s", row.RowNumber, refRes.Message), nil
	}
	relations := refRes.Relations
	parentMasterID := refRes.ParentMasterID

	// Dependency-safe check (C.4): when a row declares RelationTarget to another MasterRecord entity_type,
	// ensure the parent MasterRecord is published first.
	if parentMasterID == nil {
		for _, col := range cols {
			if col.RelationTarget == nil || strings.TrimSpace(*col.RelationTarget) == "" {
				continue
			}
			targetType := strings.TrimSpace(*col.RelationTarget)
			if targetType == batch.EntityType {
				continue
			}
			if _, isRef := ReferenceTableName(targetType); isRef {
				continue
			}
			val := strings.TrimSpace(lookupRowValue(normData, sensData, col.ColumnKey))
			if val == "" {
				continue
			}
			var foundParent *models.MasterRecord
			for i := range refCache.masters {
				m := &refCache.masters[i]
				if m.EntityType == targetType && strings.EqualFold(m.MasterCode, val) {
					foundParent = m
					break
				}
			}
			if foundParent == nil {
				return fmt.Sprintf("Baris #%d: Menunggu data induk %s (%s) dipublikasikan terlebih dahulu.", row.RowNumber, targetType, val), nil
			}
			pid := foundParent.ID
			parentMasterID = &pid
			relations = append(relations, pendingRelation{
				targetID:     foundParent.ID,
				relationType: "relates_to_" + targetType,
			})
		}
	}

	masterCode, explicitName, name := extractCodeAndNames(batch.ID, row, cols)
	now := date.Now(ctx)
	var actorID *int64
	if actor != nil {
		actorID = &actor.ID
	}

	// Freshness re-check (C.4): avoid duplicate/stale overwrite on concurrent publishes,
	// while allowing complementary non-conflicting partial data from another division.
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
			liveDiffs := buildFieldDiffs(cols, existing, *row)
			if len(liveDiffs) > 0 {
				note := "Konflik terdeteksi saat publikasi: nilai berbeda dengan data terbit yang sudah ada"
				diffWrapped := db.NewJSON(liveDiffs)
				if err := model.Update(ctx, row, db.Values{
					"reconciliation_status": models.ReconcileConflict,
					"conflict_master_id":    &existing.ID,
					"diff_summary":          &diffWrapped,
					"reviewer_note":         &note,
				}); err != nil {
					return "", err
				}
				return fmt.Sprintf("Baris #%d: Konflik nilai terdeteksi terhadap data terbit %s (ditandai konflik).", row.RowNumber, masterCode), nil
			}
		}

		mergedAttrs := mergeNonEmptyAttrs(existing.Attributes.V, normData)
		attrsJSON := db.NewJSON(mergedAttrs)

		var sensJSON *db.JSON[map[string]any]
		if existing.SensitiveAttributes != nil || len(sensData) > 0 {
			var existingSens map[string]any
			if existing.SensitiveAttributes != nil {
				existingSens = existing.SensitiveAttributes.V
			}
			mergedSens := mergeNonEmptyAttrs(existingSens, sensData)
			wrapped := db.NewJSON(mergedSens)
			sensJSON = &wrapped
		}

		// Preserve existing name if the incoming partial row did not provide an explicit name.
		finalName := existing.Name
		if explicitName != "" {
			finalName = explicitName
		} else if strings.TrimSpace(finalName) == "" {
			finalName = name
		}

		finalParentID := existing.ParentMasterID
		if parentMasterID != nil {
			finalParentID = parentMasterID
		}
		finalTenantID := existing.TenantID
		if refRes.TenantID != nil {
			finalTenantID = refRes.TenantID
		} else if row.TenantID != nil {
			finalTenantID = row.TenantID
		}
		finalKavlingID := existing.KavlingID
		if refRes.KavlingID != nil {
			finalKavlingID = refRes.KavlingID
		} else if row.KavlingID != nil {
			finalKavlingID = row.KavlingID
		}
		finalTemplateID := existing.TemplateID
		if batch.TemplateID > 0 {
			tid := batch.TemplateID
			finalTemplateID = &tid
		}

		if err := model.Update(ctx, &existing, db.Values{
			"owner_divisi_id":      &batch.DivisiID,
			"template_id":          finalTemplateID,
			"tenant_id":            finalTenantID,
			"kavling_id":           finalKavlingID,
			"name":                 finalName,
			"attributes":           attrsJSON,
			"sensitive_attributes": sensJSON,
			"parent_master_id":     finalParentID,
			"status":               models.MasterPublished,
			"source_submission_id": &row.ID,
			"published_by":         actorID,
			"published_at":         &now,
		}); err != nil {
			return "", err
		}
		masterID = existing.ID
	} else {
		cleanNorm := mergeNonEmptyAttrs(nil, normData)
		var sensJSON *db.JSON[map[string]any]
		if len(sensData) > 0 {
			cleanSens := mergeNonEmptyAttrs(nil, sensData)
			if len(cleanSens) > 0 {
				wrapped := db.NewJSON(cleanSens)
				sensJSON = &wrapped
			}
		}
		var tplPtr *int64
		if batch.TemplateID > 0 {
			tid := batch.TemplateID
			tplPtr = &tid
		}
		resolvedTenantID := refRes.TenantID
		if resolvedTenantID == nil {
			resolvedTenantID = row.TenantID
		}
		resolvedKavlingID := refRes.KavlingID
		if resolvedKavlingID == nil {
			resolvedKavlingID = row.KavlingID
		}
		master := models.MasterRecord{
			InstansiID:          batch.InstansiID,
			OwnerDivisiID:       &batch.DivisiID,
			TemplateID:          tplPtr,
			TenantID:            resolvedTenantID,
			KavlingID:           resolvedKavlingID,
			EntityType:          batch.EntityType,
			MasterCode:          masterCode,
			Name:                name,
			Attributes:          db.NewJSON(cleanNorm),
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

type rowIdentity struct {
	code         string
	explicitName string
	displayName  string
	hasRealCode  bool
	hasRealName  bool
	rowSig       string
}

func extractRowIdentity(batchID int64, row *models.SubmissionRow, cols []models.DataDictionaryColumn) rowIdentity {
	var normData, sensData map[string]any
	if row.NormalizedData != nil {
		normData = row.NormalizedData.V
	}
	if row.SensitiveData != nil {
		sensData = row.SensitiveData.V
	}

	code := buildUniqueKey(normData, sensData, cols)
	hasRealCode := code != ""
	if !hasRealCode {
		code = fmt.Sprintf("ROW-%d-%d", batchID, row.RowNumber)
	}

	var explicitName string
	var displayName string
	var hasRealName bool
	for _, col := range cols {
		key := strings.ToLower(col.ColumnKey)
		if strings.HasPrefix(key, "nama") || key == "name" {
			if v := lookupRowValue(normData, sensData, col.ColumnKey); v != "" {
				explicitName = v
				displayName = v
				hasRealName = true
				break
			}
		}
	}
	if !hasRealName {
		parts := make([]string, 0, 3)
		for _, col := range cols {
			if col.IsSensitive {
				continue
			}
			if v := lookupRowValue(normData, sensData, col.ColumnKey); v != "" {
				parts = append(parts, v)
				if len(parts) == 3 {
					break
				}
			}
		}
		if len(parts) > 0 {
			displayName = strings.Join(parts, " · ")
		} else {
			displayName = code
		}
	}

	var rowSig string
	if !hasRealCode {
		rowSig = canonicalRowSignature(normData, sensData, cols)
	}

	return rowIdentity{
		code:         code,
		explicitName: explicitName,
		displayName:  displayName,
		hasRealCode:  hasRealCode,
		hasRealName:  hasRealName,
		rowSig:       rowSig,
	}
}

func canonicalRowSignature(normData, sensData map[string]any, cols []models.DataDictionaryColumn) string {
	parts := make([]string, 0, len(cols))
	for _, col := range cols {
		v := lookupRowValue(normData, sensData, col.ColumnKey)
		if v == "" {
			continue
		}
		parts = append(parts, strings.ToLower(strings.TrimSpace(col.ColumnKey))+"="+strings.ToLower(strings.TrimSpace(v)))
	}
	slices.Sort(parts)
	return strings.Join(parts, "|")
}

func extractCodeAndName(batchID int64, row *models.SubmissionRow, cols []models.DataDictionaryColumn) (code string, name string) {
	id := extractRowIdentity(batchID, row, cols)
	return id.code, id.displayName
}

func extractCodeAndNames(batchID int64, row *models.SubmissionRow, cols []models.DataDictionaryColumn) (code string, explicitName string, displayName string) {
	id := extractRowIdentity(batchID, row, cols)
	return id.code, id.explicitName, id.displayName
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

		// Partial data rules (A, B, E, H, I): empty/missing value on either side is NOT a conflict.
		if isEmptyAttrValue(oldVal) || isEmptyAttrValue(newVal) {
			continue
		}
		// Rule C: business-equivalent values (e.g. 40000000 vs 40000000.0, bool, trimmed strings) are NOT a conflict.
		if valuesBusinessEqual(col, oldVal, newVal) {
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

// isEmptyAttrValue returns true only for nil or blank/whitespace strings.
// Numeric 0 and boolean false are treated as valid non-empty values.
func isEmptyAttrValue(v any) bool {
	if v == nil {
		return true
	}
	switch val := v.(type) {
	case string:
		return strings.TrimSpace(val) == ""
	case bool:
		return false
	case int, int8, int16, int32, int64, uint, uint8, uint16, uint32, uint64, float32, float64:
		return false
	default:
		return strings.TrimSpace(fmt.Sprint(v)) == ""
	}
}

func mergeNonEmptyAttrs(existing, incoming map[string]any) map[string]any {
	merged := make(map[string]any, len(existing)+len(incoming))
	for k, v := range existing {
		if !isEmptyAttrValue(v) {
			merged[k] = v
		}
	}
	for k, v := range incoming {
		if !isEmptyAttrValue(v) {
			merged[k] = v
		}
	}
	return merged
}

func valuesBusinessEqual(col models.DataDictionaryColumn, a, b any) bool {
	dt := strings.ToLower(strings.TrimSpace(col.DataType))
	switch dt {
	case "integer", "int", "float", "decimal", "number", "currency":
		fa, okA := parseNumericAttr(a)
		fb, okB := parseNumericAttr(b)
		if okA && okB {
			return math.Abs(fa-fb) < 1e-9
		}
	case "boolean", "bool":
		ba, okA := parseBoolAttr(a)
		bb, okB := parseBoolAttr(b)
		if okA && okB {
			return ba == bb
		}
	}
	return strings.TrimSpace(fmt.Sprint(a)) == strings.TrimSpace(fmt.Sprint(b))
}

func parseNumericAttr(v any) (float64, bool) {
	switch n := v.(type) {
	case int:
		return float64(n), true
	case int64:
		return float64(n), true
	case float64:
		return n, true
	case float32:
		return float64(n), true
	case string:
		cleaned := strings.TrimSpace(n)
		cleaned = strings.TrimPrefix(cleaned, "Rp")
		cleaned = strings.TrimPrefix(cleaned, "rp")
		cleaned = strings.TrimSpace(cleaned)
		cleaned = strings.ReplaceAll(cleaned, " ", "")
		if f, err := strconv.ParseFloat(cleaned, 64); err == nil {
			return f, true
		}
		// Indonesian format: 40.000.000 or 2.500,5
		if strings.Contains(cleaned, ".") && strings.Count(cleaned, ".") >= 1 && !strings.Contains(cleaned, ",") {
			parts := strings.Split(cleaned, ".")
			if len(parts) >= 2 && len(parts[len(parts)-1]) == 3 {
				if f, err := strconv.ParseFloat(strings.ReplaceAll(cleaned, ".", ""), 64); err == nil {
					return f, true
				}
			}
		}
		if strings.Contains(cleaned, ",") {
			indo := strings.ReplaceAll(strings.ReplaceAll(cleaned, ".", ""), ",", ".")
			if f, err := strconv.ParseFloat(indo, 64); err == nil {
				return f, true
			}
		}
	}
	return 0, false
}

func parseBoolAttr(v any) (bool, bool) {
	switch b := v.(type) {
	case bool:
		return b, true
	case string:
		switch strings.ToLower(strings.TrimSpace(b)) {
		case "true", "1", "ya", "yes":
			return true, true
		case "false", "0", "tidak", "no":
			return false, true
		}
	case int:
		return b != 0, true
	case float64:
		return b != 0, true
	}
	return false, false
}

type pendingRelation struct {
	targetID     int64
	relationType string
}

type referenceValidationCache struct {
	divisis  []models.Divisi
	kavlings []models.Kavling
	tenants  []models.Tenant
	masters  []models.MasterRecord
}

type referenceCheckResult struct {
	Valid          bool
	Status         string // "valid", "unregistered", "mismatch", "inactive"
	Message        string
	Diffs          []models.FieldDiff
	TenantID       *int64
	DivisiID       *int64
	KavlingID      *int64
	ParentMasterID *int64
	Relations      []pendingRelation
}

func loadReferenceValidationCache(ctx context.Context, instansiID int64) (referenceValidationCache, error) {
	divisis, err := model.Query[models.Divisi]().Get(ctx)
	if err != nil {
		return referenceValidationCache{}, err
	}
	kavlings, err := model.Query[models.Kavling]().Get(ctx)
	if err != nil {
		return referenceValidationCache{}, err
	}
	tenants, err := model.Query[models.Tenant]().Get(ctx)
	if err != nil {
		return referenceValidationCache{}, err
	}
	masters, err := model.Query[models.MasterRecord]().
		WhereEq("instansi_id", instansiID).
		WhereEq("status", models.MasterPublished).
		Get(ctx)
	if err != nil {
		return referenceValidationCache{}, err
	}
	return referenceValidationCache{
		divisis:  divisis,
		kavlings: kavlings,
		tenants:  tenants,
		masters:  masters,
	}, nil
}

func validateRowReferences(
	batch *models.ImportBatch,
	row *models.SubmissionRow,
	cols []models.DataDictionaryColumn,
	cache referenceValidationCache,
) referenceCheckResult {
	res := referenceCheckResult{Valid: true, Status: "valid"}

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
		// Skip self-identifying unique key when submitting new Tenant master records.
		if col.IsUniqueKey && colKey == "kode_tenant" && batch.EntityType == models.EntityTenant {
			continue
		}
		val := strings.TrimSpace(lookupRowValue(normData, sensData, col.ColumnKey))
		if val == "" {
			continue
		}
		lVal := strings.ToLower(val)
		refTarget := ""
		if col.RelationTarget != nil {
			refTarget = strings.ToLower(strings.TrimSpace(*col.RelationTarget))
		}

		foundActive := false
		foundInactive := false

		switch {
		case refTarget == "divisi" || colKey == "divisi" || colKey == "kode_divisi":
			for _, d := range cache.divisis {
				if d.InstansiID != batch.InstansiID {
					continue
				}
				if strings.ToLower(d.Code) == lVal || strings.ToLower(d.Name) == lVal {
					if !d.IsActive {
						foundInactive = true
						continue
					}
					id := d.ID
					res.DivisiID = &id
					foundActive = true
					if supplied := strings.TrimSpace(lookupRowValue(normData, sensData, "nama_divisi")); supplied != "" &&
						normalizeForDistance(supplied) != normalizeForDistance(d.Name) {
						res.Valid = false
						res.Status = "mismatch"
						res.Message = fmt.Sprintf("Nama divisi pada pengajuan (%s) berbeda dengan Data Referensi (%s). Periksa perbedaan sebelum melanjutkan.", supplied, d.Name)
						res.Diffs = append(res.Diffs, models.FieldDiff{
							ColumnKey: "nama_divisi",
							Label:     "Nama Divisi (Data Referensi)",
							OldValue:  d.Name,
							NewValue:  supplied,
						})
						return res
					}
					break
				}
			}
			if foundInactive && !foundActive {
				res.Valid = false
				res.Status = "inactive"
				res.Message = fmt.Sprintf("Divisi %s berstatus tidak aktif dalam Data Referensi. Hubungi Admin untuk memeriksa statusnya.", val)
				return res
			}

		case refTarget == "kavling" || colKey == "kavling" || colKey == "kode_kavling":
			var matchedKavling *models.Kavling
			ambiguousKavling := false
			for i := range cache.kavlings {
				k := cache.kavlings[i]
				if k.InstansiID != nil && *k.InstansiID != batch.InstansiID {
					continue
				}
				if strings.ToLower(k.Code) == lVal || (k.Name != nil && strings.ToLower(*k.Name) == lVal) {
					if !k.IsActive {
						foundInactive = true
						continue
					}
					if matchedKavling != nil && matchedKavling.ID != k.ID {
						ambiguousKavling = true
						break
					}
					copyK := k
					matchedKavling = &copyK
				}
			}
			if ambiguousKavling {
				res.Valid = false
				res.Status = "ambiguous"
				res.KavlingID = nil
				res.Message = fmt.Sprintf("Ditemukan lebih dari satu kandidat Kavling untuk '%s'. Gunakan kode kavling yang unik.", val)
				return res
			}
			if matchedKavling != nil {
				id := matchedKavling.ID
				res.KavlingID = &id
				foundActive = true
				if matchedKavling.Name != nil && strings.TrimSpace(*matchedKavling.Name) != "" {
					if supplied := strings.TrimSpace(lookupRowValue(normData, sensData, "nama_kavling")); supplied != "" &&
						normalizeForDistance(supplied) != normalizeForDistance(*matchedKavling.Name) {
						res.Valid = false
						res.Status = "mismatch"
						res.Message = fmt.Sprintf("Nama kavling pada pengajuan (%s) berbeda dengan Data Referensi (%s). Periksa perbedaan sebelum melanjutkan.", supplied, *matchedKavling.Name)
						res.Diffs = append(res.Diffs, models.FieldDiff{
							ColumnKey: "nama_kavling",
							Label:     "Nama Kavling (Data Referensi)",
							OldValue:  *matchedKavling.Name,
							NewValue:  supplied,
						})
						return res
					}
				}
			}
			if foundInactive && !foundActive {
				res.Valid = false
				res.Status = "inactive"
				res.Message = fmt.Sprintf("Kavling %s berstatus tidak aktif dalam Data Referensi. Hubungi Admin untuk memeriksa statusnya.", val)
				return res
			}

		case refTarget == "tenant" || colKey == "tenant" || colKey == "kode_tenant":
			var matchedTenant *models.Tenant
			ambiguousTenant := false
			for i := range cache.tenants {
				t := cache.tenants[i]
				if t.InstansiID != nil && *t.InstansiID != batch.InstansiID {
					continue
				}
				if (t.Code != nil && strings.ToLower(*t.Code) == lVal) || strings.ToLower(t.Name) == lVal {
					if !t.IsActive {
						foundInactive = true
						continue
					}
					if matchedTenant != nil && matchedTenant.ID != t.ID {
						ambiguousTenant = true
						break
					}
					copyT := t
					matchedTenant = &copyT
				}
			}
			if ambiguousTenant {
				res.Valid = false
				res.Status = "ambiguous"
				res.TenantID = nil
				res.Message = fmt.Sprintf("Ditemukan lebih dari satu kandidat Tenant untuk '%s'. Gunakan kode tenant yang unik.", val)
				return res
			}
			if matchedTenant != nil {
				id := matchedTenant.ID
				res.TenantID = &id
				foundActive = true
				if supplied := strings.TrimSpace(lookupRowValue(normData, sensData, "nama_tenant")); supplied != "" &&
					normalizeForDistance(supplied) != normalizeForDistance(matchedTenant.Name) {
					res.Valid = false
					res.Status = "mismatch"
					res.Message = fmt.Sprintf("Nama tenant pada pengajuan (%s) berbeda dengan Data Referensi (%s). Periksa perbedaan sebelum melanjutkan.", supplied, matchedTenant.Name)
					res.Diffs = append(res.Diffs, models.FieldDiff{
						ColumnKey: "nama_tenant",
						Label:     "Nama Tenant (Data Referensi)",
						OldValue:  matchedTenant.Name,
						NewValue:  supplied,
					})
					return res
				}
			}
			if foundInactive && !foundActive {
				res.Valid = false
				res.Status = "inactive"
				res.Message = fmt.Sprintf("Tenant %s berstatus tidak aktif dalam Data Referensi. Hubungi Admin untuk memeriksa statusnya.", val)
				return res
			}
		}

		// Also check published MasterRecords (for parent MasterRecord relations or legacy references).
		for _, m := range cache.masters {
			if refTarget != "" && m.EntityType != refTarget {
				continue
			}
			if strings.ToLower(m.MasterCode) == lVal || strings.ToLower(m.Name) == lVal {
				foundActive = true
				if refTarget != "" {
					if res.ParentMasterID == nil {
						pid := m.ID
						res.ParentMasterID = &pid
					}
					res.Relations = append(res.Relations, pendingRelation{
						targetID:     m.ID,
						relationType: "relates_to_" + refTarget,
					})
				}
				break
			}
		}

		if !foundActive {
			res.Valid = false
			res.Status = "unregistered"
			label := col.DisplayLabel
			if label == "" {
				label = col.ColumnKey
			}
			res.Message = fmt.Sprintf("%s %s belum terdaftar dalam Data Referensi. Periksa kembali kode atau mintalah konfirmasi kepada divisi pengirim.", label, val)
			return res
		}
	}

	return res
}

// ReverifyRowReferences re-runs Data Referensi validation for a single row after Admin updates
// reference tables, without requiring re-upload or losing notes/evidence/corrections.
func ReverifyRowReferences(ctx context.Context, actor *models.User, rowID int64) (valid bool, message string, err error) {
	err = db.Transaction(ctx, func(ctx context.Context) error {
		row, err := model.Find[models.SubmissionRow](ctx, rowID)
		if err != nil {
			return err
		}
		if row.ReconciliationStatus == models.ReconcilePublished {
			return errors.New("data sudah diterbitkan dan tidak dapat dikoreksi ulang")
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
		refCache, err := loadReferenceValidationCache(ctx, batch.InstansiID)
		if err != nil {
			return err
		}

		oldStatus := row.ReconciliationStatus
		refRes := validateRowReferences(&batch, &row, cols, refCache)
		valid = refRes.Valid

		updateVals := db.Values{
			"tenant_id":  refRes.TenantID,
			"divisi_id":  refRes.DivisiID,
			"kavling_id": refRes.KavlingID,
		}

		if !refRes.Valid {
			at := models.AnomalyUnregisteredRef
			updateVals["anomaly_type"] = &at
			updateVals["reconciliation_status"] = models.ReconcileConflict
			updateVals["reviewer_note"] = refRes.Message
			if len(refRes.Diffs) > 0 {
				wrapped := db.NewJSON(refRes.Diffs)
				updateVals["diff_summary"] = &wrapped
			} else {
				updateVals["diff_summary"] = nil
			}
			message = refRes.Message
		} else {
			// Reference is now valid. Re-check if any value conflict against an existing published master remains.
			masterCode, _ := extractCodeAndName(batch.ID, &row, cols)
			var remainingDiffs []models.FieldDiff
			if existing, findErr := model.Query[models.MasterRecord]().
				WhereEq("instansi_id", batch.InstansiID).
				WhereEq("entity_type", batch.EntityType).
				WhereEq("master_code", masterCode).
				WhereEq("status", models.MasterPublished).
				First(ctx); findErr == nil {
				remainingDiffs = buildFieldDiffs(cols, existing, row)
			}

			if len(remainingDiffs) > 0 {
				at := models.AnomalyValueAnomaly
				wrapped := db.NewJSON(remainingDiffs)
				updateVals["anomaly_type"] = &at
				updateVals["reconciliation_status"] = models.ReconcileConflict
				updateVals["diff_summary"] = &wrapped
				message = "Data Referensi sudah sesuai, namun masih terdapat perbedaan nilai yang perlu diputuskan PIC Master."
			} else {
				updateVals["anomaly_type"] = nil
				updateVals["diff_summary"] = nil
				if row.ReconciliationStatus == models.ReconcileNeedsEvidence {
					// Keep active evidence request until explicitly resolved by PIC Master.
					message = "Data Referensi sudah sesuai. Permintaan bukti tetap aktif hingga diselesaikan oleh PIC Master."
				} else {
					if row.ReconciliationStatus != models.ReconcilePublished && row.ReconciliationStatus != models.ReconcileApproved {
						updateVals["reconciliation_status"] = models.ReconcileClean
					}
					message = "Data sudah sesuai dengan referensi terbaru dan dapat dilanjutkan ke tahap berikutnya."
				}
			}
		}

		if err := model.Update(ctx, &row, updateVals); err != nil {
			return err
		}

		return RecordAudit(ctx, actor, "submission_row.references_reverified", "submission_row", &row.ID,
			map[string]any{"reconciliation_status": oldStatus},
			map[string]any{"reconciliation_status": updateVals["reconciliation_status"], "valid": valid},
			&message,
		)
	})
	return valid, message, err
}
