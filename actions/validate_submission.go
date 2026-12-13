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

		refs, err := loadBatchReferenceTables(ctx, cols)
		if err != nil {
			return err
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

				if refErr := validateReferenceValue(ctx, refs, batch.InstansiID, col, rawVal); refErr != "" {
					errs = append(errs, refErr)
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

// RelationFieldOption describes a selectable reference column for template configuration.
type RelationFieldOption struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

type referenceTargetMeta struct {
	table string
	label string
}

var referenceTargets = map[string]referenceTargetMeta{
	"divisi":  {table: "divisis", label: "Divisi"},
	"tenant":  {table: "tenants", label: "Tenant"},
	"kavling": {table: "kavlings", label: "Kavling"},
}

// ReferenceTableName returns the database table name for a known relation target.
func ReferenceTableName(target string) (string, bool) {
	meta, ok := referenceTargets[strings.ToLower(strings.TrimSpace(target))]
	if !ok {
		return "", false
	}
	return meta.table, true
}

// LoadReferenceTableColumns introspects all columns of the reference master tables
// (divisis, tenants, kavlings) and returns them ordered with code/name/id first.
func LoadReferenceTableColumns(ctx context.Context) map[string][]RelationFieldOption {
	out := make(map[string][]RelationFieldOption, len(referenceTargets))
	for target, meta := range referenceTargets {
		cols := introspectTableColumns(ctx, meta.table)
		if len(cols) == 0 {
			cols = []string{"code", "name", "id"}
		}
		out[target] = buildOrderedFieldOptions(meta.label, cols)
	}
	return out
}

func introspectTableColumns(ctx context.Context, table string) []string {
	cols, err := db.Select[string](
		ctx,
		"SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ? ORDER BY ordinal_position",
		table,
	)
	if err == nil && len(cols) > 0 {
		return dedupeNonEmptyStrings(cols)
	}

	type sqliteTableInfo struct {
		Name string `db:"name"`
	}
	rows, pragmaErr := db.Select[sqliteTableInfo](ctx, "PRAGMA table_info("+table+")")
	if pragmaErr != nil || len(rows) == 0 {
		return nil
	}
	names := make([]string, 0, len(rows))
	for _, r := range rows {
		names = append(names, r.Name)
	}
	return dedupeNonEmptyStrings(names)
}

func dedupeNonEmptyStrings(in []string) []string {
	seen := make(map[string]struct{}, len(in))
	out := make([]string, 0, len(in))
	for _, item := range in {
		trimmed := strings.TrimSpace(item)
		if trimmed == "" {
			continue
		}
		if _, ok := seen[trimmed]; ok {
			continue
		}
		seen[trimmed] = struct{}{}
		out = append(out, trimmed)
	}
	return out
}

func buildOrderedFieldOptions(entityLabel string, cols []string) []RelationFieldOption {
	present := make(map[string]bool, len(cols))
	for _, c := range cols {
		present[c] = true
	}

	priority := []string{"code", "name", "id"}
	opts := make([]RelationFieldOption, 0, len(cols))
	added := make(map[string]bool, len(cols))

	for _, key := range priority {
		if present[key] {
			opts = append(opts, RelationFieldOption{
				Value: key,
				Label: formatColumnLabel(entityLabel, key),
			})
			added[key] = true
		}
	}
	for _, col := range cols {
		if added[col] {
			continue
		}
		opts = append(opts, RelationFieldOption{
			Value: col,
			Label: formatColumnLabel(entityLabel, col),
		})
	}
	return opts
}

func formatColumnLabel(entityLabel, colName string) string {
	switch colName {
	case "code":
		return fmt.Sprintf("Kode %s (code)", entityLabel)
	case "name":
		return fmt.Sprintf("Nama %s (name)", entityLabel)
	case "id":
		return fmt.Sprintf("ID %s (id)", entityLabel)
	}
	parts := strings.Split(colName, "_")
	for i, p := range parts {
		if p == "" {
			continue
		}
		if strings.EqualFold(p, "id") {
			parts[i] = "ID"
			continue
		}
		parts[i] = strings.ToUpper(p[:1]) + strings.ToLower(p[1:])
	}
	return fmt.Sprintf("%s (%s)", strings.Join(parts, " "), colName)
}

// RelationField returns the configured reference field or "" if unset.
func RelationField(col models.DataDictionaryColumn) string {
	if col.ValidationRules == nil {
		return ""
	}
	raw, ok := col.ValidationRules.V["relation_field"]
	if !ok || raw == nil {
		return ""
	}
	return strings.ToLower(strings.TrimSpace(fmt.Sprint(raw)))
}

type batchReferenceTables struct {
	divisis        []models.Divisi
	tenants        []models.Tenant
	kavlings       []models.Kavling
	allowedColumns map[string]map[string]bool
}

func loadBatchReferenceTables(ctx context.Context, cols []models.DataDictionaryColumn) (batchReferenceTables, error) {
	var refs batchReferenceTables
	needed := make(map[string]bool)
	needDynamicCols := false
	for _, col := range cols {
		if col.RelationTarget == nil {
			continue
		}
		if rel := strings.ToLower(strings.TrimSpace(*col.RelationTarget)); rel != "" {
			needed[rel] = true
			relField := RelationField(col)
			if relField != "" && relField != "id" && relField != "code" && relField != "name" {
				needDynamicCols = true
			}
		}
	}
	if needDynamicCols {
		refOpts := LoadReferenceTableColumns(ctx)
		refs.allowedColumns = make(map[string]map[string]bool, len(refOpts))
		for target, opts := range refOpts {
			colSet := make(map[string]bool, len(opts))
			for _, opt := range opts {
				colSet[opt.Value] = true
			}
			refs.allowedColumns[target] = colSet
		}
	}
	if needed["divisi"] {
		rows, err := model.Query[models.Divisi]().WhereEq("is_active", true).Get(ctx)
		if err != nil {
			return refs, err
		}
		refs.divisis = rows
	}
	if needed["tenant"] {
		rows, err := model.Query[models.Tenant]().WhereEq("is_active", true).Get(ctx)
		if err != nil {
			return refs, err
		}
		refs.tenants = rows
	}
	if needed["kavling"] {
		rows, err := model.Query[models.Kavling]().WhereEq("is_active", true).Get(ctx)
		if err != nil {
			return refs, err
		}
		refs.kavlings = rows
	}
	return refs, nil
}

func validateReferenceValue(ctx context.Context, refs batchReferenceTables, instansiID int64, col models.DataDictionaryColumn, val string) string {
	if col.RelationTarget == nil {
		return ""
	}
	relTarget := strings.ToLower(strings.TrimSpace(*col.RelationTarget))
	if relTarget == "" {
		return ""
	}
	relField := RelationField(col)
	fieldLabel := relField
	if fieldLabel == "" {
		fieldLabel = "code/name"
	}

	refErrMsg := func(targetLabel string) string {
		return fmt.Sprintf("Kolom %s: Nilai %q tidak ditemukan di referensi %s (%s).", col.DisplayLabel, val, targetLabel, fieldLabel)
	}

	if relField == "" || relField == "id" || relField == "code" || relField == "name" {
		switch relTarget {
		case "divisi":
			if _, ok := MatchDivisi(refs.divisis, instansiID, relField, val); !ok {
				return refErrMsg("Divisi")
			}
		case "tenant":
			if _, ok := MatchTenant(refs.tenants, instansiID, relField, val); !ok {
				return refErrMsg("Tenant")
			}
		case "kavling":
			if _, ok := MatchKavling(refs.kavlings, instansiID, relField, val); !ok {
				return refErrMsg("Kavling")
			}
		}
		return ""
	}

	meta, ok := referenceTargets[relTarget]
	if !ok {
		return ""
	}
	if !refs.allowedColumns[relTarget][relField] {
		return refErrMsg(meta.label)
	}
	matched, err := matchDynamicReferenceColumn(ctx, relTarget, meta.table, relField, instansiID, val)
	if err != nil || !matched {
		return refErrMsg(meta.label)
	}
	return ""
}

func matchDynamicReferenceColumn(ctx context.Context, relTarget, table, colName string, instansiID int64, val string) (bool, error) {
	trimmed := strings.TrimSpace(val)
	if trimmed == "" {
		return false, nil
	}
	scopeClause := "AND (instansi_id IS NULL OR instansi_id = ?)"
	if relTarget == "divisi" {
		scopeClause = "AND instansi_id = ?"
	}
	query := fmt.Sprintf(
		"SELECT 1 FROM %s WHERE is_active = ? AND LOWER(CAST(%s AS TEXT)) = LOWER(?) %s LIMIT 1",
		table, colName, scopeClause,
	)
	rows, err := db.Select[int](ctx, query, true, trimmed, instansiID)
	if err != nil {
		return false, err
	}
	return len(rows) > 0, nil
}

// MatchDivisi finds an active Divisi matching val against relField ("id", "code", "name", or code/name if unset).
func MatchDivisi(divisis []models.Divisi, instansiID int64, relField, val string) (int64, bool) {
	lVal := strings.ToLower(strings.TrimSpace(val))
	for _, d := range divisis {
		if d.InstansiID != instansiID {
			continue
		}
		if matchFieldValue(relField, strconv.FormatInt(d.ID, 10), d.Code, d.Name, lVal) {
			return d.ID, true
		}
	}
	return 0, false
}

// MatchKavling finds an active Kavling matching val against relField ("id", "code", "name", or code/name if unset).
func MatchKavling(kavlings []models.Kavling, instansiID int64, relField, val string) (int64, bool) {
	lVal := strings.ToLower(strings.TrimSpace(val))
	for _, k := range kavlings {
		if k.InstansiID != nil && *k.InstansiID != instansiID {
			continue
		}
		name := ""
		if k.Name != nil {
			name = *k.Name
		}
		if matchFieldValue(relField, strconv.FormatInt(k.ID, 10), k.Code, name, lVal) {
			return k.ID, true
		}
	}
	return 0, false
}

// MatchTenant finds an active Tenant matching val against relField ("id", "code", "name", or code/name if unset).
func MatchTenant(tenants []models.Tenant, instansiID int64, relField, val string) (int64, bool) {
	lVal := strings.ToLower(strings.TrimSpace(val))
	for _, t := range tenants {
		if t.InstansiID != nil && *t.InstansiID != instansiID {
			continue
		}
		code := ""
		if t.Code != nil {
			code = *t.Code
		}
		if matchFieldValue(relField, strconv.FormatInt(t.ID, 10), code, t.Name, lVal) {
			return t.ID, true
		}
	}
	return 0, false
}

func matchFieldValue(relField, idStr, code, name, lowerVal string) bool {
	switch relField {
	case "id":
		return idStr == lowerVal
	case "code":
		return code != "" && strings.ToLower(code) == lowerVal
	case "name":
		return name != "" && strings.ToLower(name) == lowerVal
	default:
		return (code != "" && strings.ToLower(code) == lowerVal) || (name != "" && strings.ToLower(name) == lowerVal)
	}
}
