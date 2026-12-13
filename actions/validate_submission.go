package actions

import (
	"context"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/models"
)

// ValidateBatchRows validates every row in batch against cols inside a transaction,
// splitting normalized_data vs sensitive_data and updating batch row counters.
func ValidateBatchRows(ctx context.Context, batch *models.ImportBatch, cols []models.DataDictionaryColumn) error {
	return db.Transaction(ctx, func(ctx context.Context) error {
		rows, err := model.Query[models.SubmissionRow]().
			WhereEq("batch_id", batch.ID).
			OrderBy("row_number").
			Get(ctx)
		if err != nil {
			return err
		}

		colToSource := make(map[string]string, len(cols))
		if batch.ColumnMapping != nil {
			for src, target := range batch.ColumnMapping.V {
				if _, exists := colToSource[target]; !exists {
					colToSource[target] = src
				}
			}
		}

		seenUniqueKeys := make(map[string]int, len(rows))
		validCount := 0
		flaggedCount := 0

		for i := range rows {
			row := &rows[i]
			normData := make(map[string]any)
			sensData := make(map[string]any)
			var errs []string

			for _, col := range cols {
				rawVal := extractRawColumnValue(row.RawData.V, col.ColumnKey, colToSource)
				if rawVal == "" {
					if col.IsRequired {
						errs = append(errs, fmt.Sprintf("Kolom %s wajib diisi", col.DisplayLabel))
					}
					continue
				}

				parsed, valErr := validateColumnValue(col, rawVal)
				if valErr != "" {
					errs = append(errs, valErr)
					continue
				}

				if col.IsSensitive {
					sensData[col.ColumnKey] = parsed
				} else {
					normData[col.ColumnKey] = parsed
				}
			}

			if ukey := buildUniqueKey(normData, sensData, cols); ukey != "" {
				if firstRowNum, exists := seenUniqueKeys[ukey]; exists {
					errs = append(errs, fmt.Sprintf("Duplikat kunci unik dalam batch (sama dengan baris %d)", firstRowNum))
				} else {
					seenUniqueKeys[ukey] = row.RowNumber
				}
			}

			valStatus := models.RowValid
			var valErrors *db.JSON[[]string]
			if len(errs) > 0 {
				valStatus = models.RowFlagged
				wrapped := db.NewJSON(errs)
				valErrors = &wrapped
				flaggedCount++
			} else {
				validCount++
			}

			normJSON := db.NewJSON(normData)
			var sensJSON *db.JSON[map[string]any]
			if len(sensData) > 0 {
				wrapped := db.NewJSON(sensData)
				sensJSON = &wrapped
			}

			if err := model.Update(ctx, row, db.Values{
				"normalized_data":   &normJSON,
				"sensitive_data":    sensJSON,
				"validation_status": valStatus,
				"validation_errors": valErrors,
			}); err != nil {
				return err
			}
		}

		return model.Update(ctx, batch, db.Values{
			"total_rows":   len(rows),
			"valid_rows":   validCount,
			"flagged_rows": flaggedCount,
		})
	})
}

func extractRawColumnValue(raw map[string]any, colKey string, colToSource map[string]string) string {
	if srcKey, ok := colToSource[colKey]; ok {
		if v, exists := raw[srcKey]; exists && v != nil {
			return strings.TrimSpace(fmt.Sprint(v))
		}
	}
	if v, exists := raw[colKey]; exists && v != nil {
		return strings.TrimSpace(fmt.Sprint(v))
	}
	return ""
}

func validateColumnValue(col models.DataDictionaryColumn, raw string) (any, string) {
	switch col.DataType {
	case models.ColumnTypeNumber:
		num, err := strconv.ParseFloat(raw, 64)
		if err != nil {
			return nil, fmt.Sprintf("Kolom %s harus berupa angka", col.DisplayLabel)
		}
		if col.ValidationRules != nil {
			if minVal, ok := asFloat(col.ValidationRules.V["min"]); ok && num < minVal {
				return nil, fmt.Sprintf("Kolom %s minimal %v", col.DisplayLabel, minVal)
			}
			if maxVal, ok := asFloat(col.ValidationRules.V["max"]); ok && num > maxVal {
				return nil, fmt.Sprintf("Kolom %s maksimal %v", col.DisplayLabel, maxVal)
			}
		}
		return num, ""

	case models.ColumnTypeDate:
		if _, err := time.Parse("2006-01-02", raw); err != nil {
			return nil, fmt.Sprintf("Kolom %s harus berformat tanggal YYYY-MM-DD", col.DisplayLabel)
		}
		return raw, ""

	case models.ColumnTypeBoolean:
		switch strings.ToLower(raw) {
		case "true", "1", "ya", "yes":
			return true, ""
		case "false", "0", "tidak", "no":
			return false, ""
		default:
			return nil, fmt.Sprintf("Kolom %s harus berupa boolean (ya/tidak, true/false, 1/0)", col.DisplayLabel)
		}

	case models.ColumnTypeEnum:
		allowed := extractEnumValues(col.ValidationRules)
		if len(allowed) > 0 && !slices.Contains(allowed, raw) {
			return nil, fmt.Sprintf("Kolom %s harus salah satu dari: %s", col.DisplayLabel, strings.Join(allowed, ", "))
		}
		return raw, ""

	default:
		return raw, ""
	}
}

func asFloat(v any) (float64, bool) {
	switch n := v.(type) {
	case float64:
		return n, true
	case int:
		return float64(n), true
	case int64:
		return float64(n), true
	default:
		return 0, false
	}
}

func extractEnumValues(rules *db.JSON[map[string]any]) []string {
	if rules == nil {
		return nil
	}
	raw, ok := rules.V["enum_values"]
	if !ok || raw == nil {
		return nil
	}
	switch vals := raw.(type) {
	case []string:
		return vals
	case []any:
		out := make([]string, 0, len(vals))
		for _, v := range vals {
			if s := strings.TrimSpace(fmt.Sprint(v)); s != "" {
				out = append(out, s)
			}
		}
		return out
	default:
		return nil
	}
}

func buildUniqueKey(normData, sensData map[string]any, cols []models.DataDictionaryColumn) string {
	var parts []string
	uniqueKeyCount := 0
	for _, col := range cols {
		if !col.IsUniqueKey {
			continue
		}
		uniqueKeyCount++
		val := lookupRowValue(normData, sensData, col.ColumnKey)
		if val != "" {
			parts = append(parts, val)
		}
	}
	// Composite unique keys must have all required key components populated;
	// an incomplete composite key must never collide with another object.
	if uniqueKeyCount > 1 && len(parts) < uniqueKeyCount {
		return ""
	}
	return strings.Join(parts, "-")
}

func lookupRowValue(normData, sensData map[string]any, key string) string {
	if v, ok := normData[key]; ok && v != nil {
		return strings.TrimSpace(fmt.Sprint(v))
	}
	if v, ok := sensData[key]; ok && v != nil {
		return strings.TrimSpace(fmt.Sprint(v))
	}
	return ""
}
