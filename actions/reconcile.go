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

// ReconcileBatch compares valid rows in batch against published master_records
// using exact master_code matching and >= 0.80 fuzzy name matching.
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

	byCode := make(map[string]models.MasterRecord, len(masters))
	for _, m := range masters {
		byCode[strings.ToLower(m.MasterCode)] = m
	}

	rows, err := model.Query[models.SubmissionRow]().
		WhereEq("batch_id", batch.ID).
		WhereEq("validation_status", models.RowValid).
		OrderBy("row_number").
		Get(ctx)
	if err != nil {
		return err
	}

	for i := range rows {
		row := &rows[i]
		masterCode, name := extractCodeAndName(batch.ID, row, cols)

		var (
			opType     = "new"
			matchedID  *int64
			conflictID *int64
			recStatus  = models.ReconcileClean
			simScore   float64
			diffs      []models.FieldDiff
		)

		if existing, ok := byCode[strings.ToLower(masterCode)]; ok {
			opType = "update"
			matchedID = &existing.ID
			simScore = 1.0
			diffs = buildFieldDiffs(cols, existing, *row)
			if len(diffs) > 0 {
				recStatus = models.ReconcileConflict
				conflictID = &existing.ID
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
			"similarity_score":      &simScore,
			"diff_summary":          diffJSON,
		}); err != nil {
			return err
		}
	}

	return nil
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
	var normData, sensData map[string]any
	if row.NormalizedData != nil {
		normData = row.NormalizedData.V
	}
	if row.SensitiveData != nil {
		sensData = row.SensitiveData.V
	}

	var diffs []models.FieldDiff
	for _, col := range cols {
		var oldVal any
		if col.IsSensitive {
			if existing.SensitiveAttributes != nil {
				oldVal = existing.SensitiveAttributes.V[col.ColumnKey]
			}
		} else if existing.Attributes.V != nil {
			oldVal = existing.Attributes.V[col.ColumnKey]
		}

		var newVal any
		if col.IsSensitive {
			newVal = sensData[col.ColumnKey]
		} else {
			newVal = normData[col.ColumnKey]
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
