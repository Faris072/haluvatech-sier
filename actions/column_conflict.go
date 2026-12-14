package actions

import (
	"context"
	"fmt"
	"maps"
	"slices"
	"strings"

	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/models"
)

type MappingConflictSample struct {
	RowNumber   int            `json:"row_number"`
	Values      map[string]any `json:"values"`
	MergedValue any            `json:"merged_value,omitempty"`
}

type MappingHeaderConflict struct {
	ColumnKey    string                  `json:"column_key"`
	DisplayLabel string                  `json:"display_label"`
	Headers      []string                `json:"headers"`
	ConflictKind string                  `json:"conflict_kind"` // "differs" | "partial_empty" | "identical"
	Title        string                  `json:"title"`
	Description  string                  `json:"description"`
	Samples      []MappingConflictSample `json:"samples"`
}

// DetectMappingHeaderConflicts detects when multiple source headers in a single file
// match the same standard dictionary column (via exact, Kamus, normalization, or similarity)
// and classifies whether their values differ, are partially empty, or are identical.
func DetectMappingHeaderConflicts(
	detections []ColumnDetection,
	cols []models.DataDictionaryColumn,
	rows []models.SubmissionRow,
	canViewSensitive bool,
) []MappingHeaderConflict {
	colByKey := make(map[string]models.DataDictionaryColumn, len(cols))
	for _, c := range cols {
		colByKey[c.ColumnKey] = c
	}

	headersByTarget := make(map[string][]string)
	for _, d := range detections {
		if d.ColumnKey == "" {
			continue
		}
		if !slices.Contains(headersByTarget[d.ColumnKey], d.Header) {
			headersByTarget[d.ColumnKey] = append(headersByTarget[d.ColumnKey], d.Header)
		}
	}

	var conflicts []MappingHeaderConflict
	for targetKey, hdrs := range headersByTarget {
		if len(hdrs) < 2 {
			continue
		}
		col, hasCol := colByKey[targetKey]
		label := targetKey
		isSens := false
		if hasCol {
			label = col.DisplayLabel
			isSens = col.IsSensitive
		}

		hasDiffNonEmpty := false
		hasPartialEmpty := false
		samples := make([]MappingConflictSample, 0, 3)

		for _, r := range rows {
			rawMap := r.RawData.V
			if r.OriginalRawData != nil && len(r.OriginalRawData.V) > 0 {
				rawMap = r.OriginalRawData.V
			}

			nonEmptySet := make(map[string]struct{})
			emptyCount := 0
			nonEmptyCount := 0
			sampleVals := make(map[string]any, len(hdrs))

			for _, h := range hdrs {
				val := rawMap[h]
				str := strings.TrimSpace(fmt.Sprint(val))
				if val == nil || str == "" || str == "<nil>" {
					emptyCount++
					sampleVals[h] = nil
				} else {
					nonEmptyCount++
					nonEmptySet[str] = struct{}{}
					if isSens && !canViewSensitive {
						sampleVals[h] = sensitiveMaskLabel
					} else {
						sampleVals[h] = val
					}
				}
			}

			if len(nonEmptySet) > 1 {
				hasDiffNonEmpty = true
			} else if nonEmptyCount > 0 && emptyCount > 0 {
				hasPartialEmpty = true
			}

			if len(samples) < 3 {
				var mergedVal any
				if len(nonEmptySet) == 1 {
					for k := range nonEmptySet {
						mergedVal = k
						if isSens && !canViewSensitive {
							mergedVal = sensitiveMaskLabel
						}
					}
				} else if len(nonEmptySet) > 1 {
					mergedVal = "Perlu pilih manual"
				}
				samples = append(samples, MappingConflictSample{
					RowNumber:   r.RowNumber,
					Values:      sampleVals,
					MergedValue: mergedVal,
				})
			}
		}

		kind := "identical"
		title := fmt.Sprintf("Dua kolom mengarah ke %s", label)
		if len(hdrs) > 2 {
			title = fmt.Sprintf("%d kolom mengarah ke %s", len(hdrs), label)
		}
		joined := strings.Join(hdrs, " dan ")
		desc := fmt.Sprintf("Kolom %s dikenali sebagai %s dengan isi nilai yang identik. Pilih satu kolom untuk digunakan.", joined, label)
		if hasDiffNonEmpty {
			kind = "differs"
			desc = fmt.Sprintf("Kolom %s dikenali sebagai %s, tetapi memiliki nilai berbeda. Pilih kolom yang akan digunakan sebelum melanjutkan.", joined, label)
		} else if hasPartialEmpty {
			kind = "partial_empty"
			desc = fmt.Sprintf("Kolom %s dikenali sebagai %s, dengan sebagian nilai kosong pada salah satu kolom. Pilih kolom yang akan digunakan agar data tidak hilang.", joined, label)
		}

		conflicts = append(conflicts, MappingHeaderConflict{
			ColumnKey:    targetKey,
			DisplayLabel: label,
			Headers:      hdrs,
			ConflictKind: kind,
			Title:        title,
			Description:  desc,
			Samples:      samples,
		})
	}

	slices.SortFunc(conflicts, func(a, b MappingHeaderConflict) int {
		return strings.Compare(a.ColumnKey, b.ColumnKey)
	})
	return conflicts
}

// SuggestColumnMappingSafe avoids auto-picking one of multiple conflicting headers
// when their row values differ or are partially empty, requiring explicit user choice.
func SuggestColumnMappingSafe(
	ctx context.Context,
	entityType string,
	instansiID *int64,
	headers []string,
	cols []models.DataDictionaryColumn,
	parsedRows []map[string]string,
) map[string]string {
	detections := DetectColumns(ctx, entityType, instansiID, headers, cols)

	simRows := make([]models.SubmissionRow, len(parsedRows))
	for i, pm := range parsedRows {
		raw := make(map[string]any, len(pm))
		for k, v := range pm {
			raw[k] = v
		}
		simRows[i] = models.SubmissionRow{
			RowNumber: i + 1,
			RawData:   db.NewJSON(raw),
		}
	}

	conflicts := DetectMappingHeaderConflicts(detections, cols, simRows, true)
	blockedTargets := make(map[string]bool)
	for _, c := range conflicts {
		if c.ConflictKind == "differs" || c.ConflictKind == "partial_empty" {
			blockedTargets[c.ColumnKey] = true
		}
	}

	mapping := make(map[string]string, len(headers))
	usedTargets := make(map[string]bool, len(cols))
	for _, d := range detections {
		if !d.AutoApply || d.ColumnKey == "" || usedTargets[d.ColumnKey] || blockedTargets[d.ColumnKey] {
			continue
		}
		mapping[d.Header] = d.ColumnKey
		usedTargets[d.ColumnKey] = true
	}
	return mapping
}

// MergeConflictingHeadersIntoBatch merges non-conflicting values from multiple headers
// targeting the same standard column into the primary header in raw_data (preserving original_raw_data).
// Rejects if any row contains two different non-empty values across those headers.
func MergeConflictingHeadersIntoBatch(
	ctx context.Context,
	actor *models.User,
	batch *models.ImportBatch,
	targetKey string,
	displayLabel string,
	primaryHeader string,
	headers []string,
) error {
	rows, err := model.Query[models.SubmissionRow]().
		WhereEq("batch_id", batch.ID).
		OrderBy("row_number").
		OrderBy("id").
		Get(ctx)
	if err != nil {
		return err
	}

	for i := range rows {
		row := &rows[i]
		rawMap := maps.Clone(row.RawData.V)
		if rawMap == nil {
			rawMap = make(map[string]any)
		}

		nonEmptyByHeader := make(map[string]string)
		uniqueVals := make(map[string]struct{})
		for _, h := range headers {
			val := rawMap[h]
			str := strings.TrimSpace(fmt.Sprint(val))
			if val != nil && str != "" && str != "<nil>" {
				nonEmptyByHeader[h] = str
				uniqueVals[str] = struct{}{}
			}
		}

		if len(uniqueVals) > 1 {
			return fmt.Errorf(
				"Baris #%d memiliki nilai berbeda pada kolom %s untuk %s. Pilih salah satu kolom atau samakan nilainya terlebih dahulu",
				row.RowNumber, strings.Join(headers, " dan "), displayLabel,
			)
		}

		if len(uniqueVals) == 1 {
			var chosenVal string
			for v := range uniqueVals {
				chosenVal = v
			}
			oldPrimary := rawMap[primaryHeader]
			if strings.TrimSpace(fmt.Sprint(oldPrimary)) != chosenVal {
				rawMap[primaryHeader] = chosenVal
				if err := model.Update(ctx, row, db.Values{
					"raw_data": db.NewJSON(rawMap),
				}); err != nil {
					return err
				}
				note := fmt.Sprintf("Menggabungkan nilai kolom %s ke %s (%s)", strings.Join(headers, " + "), primaryHeader, displayLabel)
				_ = RecordAudit(ctx, actor, "submission_row.division_updated", "submission_row", &row.ID, nil, map[string]any{
					"stage": "Penyesuaian PIC Divisi (Draf)",
					"field_changes": []map[string]any{
						{
							"column_key": targetKey,
							"label":      displayLabel,
							"old_value":  oldPrimary,
							"new_value":  chosenVal,
						},
					},
				}, &note)
			}
		}
	}

	return nil
}
