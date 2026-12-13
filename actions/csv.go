package actions

import (
	"bytes"
	"context"
	"encoding/csv"
	"errors"
	"io"
	"strings"

	"go.laravel.com/model"

	"app/models"
)

// ParseCSV reads UTF-8 CSV data (stripping BOM if present), auto-detects comma
// vs semicolon delimiters, trims headers/values, and skips completely empty rows.
func ParseCSV(r io.Reader) (headers []string, rows []map[string]string, err error) {
	raw, err := io.ReadAll(r)
	if err != nil {
		return nil, nil, err
	}

	raw = bytes.TrimPrefix(raw, []byte("\xef\xbb\xbf"))
	if len(bytes.TrimSpace(raw)) == 0 {
		return nil, nil, errors.New("file CSV kosong")
	}

	delimiter := detectCSVDelimiter(raw)
	reader := csv.NewReader(bytes.NewReader(raw))
	reader.Comma = delimiter
	reader.TrimLeadingSpace = true
	reader.FieldsPerRecord = -1

	records, err := reader.ReadAll()
	if err != nil {
		return nil, nil, err
	}
	if len(records) == 0 {
		return nil, nil, errors.New("header CSV tidak ditemukan")
	}

	headers = make([]string, len(records[0]))
	for i, h := range records[0] {
		headers[i] = strings.TrimSpace(h)
	}

	for _, rec := range records[1:] {
		rowMap := make(map[string]string, len(headers))
		nonEmpty := false
		for i, h := range headers {
			if h == "" {
				continue
			}
			val := ""
			if i < len(rec) {
				val = strings.TrimSpace(rec[i])
			}
			if val != "" {
				nonEmpty = true
			}
			rowMap[h] = val
		}
		if nonEmpty {
			rows = append(rows, rowMap)
		}
	}

	return headers, rows, nil
}

func detectCSVDelimiter(raw []byte) rune {
	firstLine := raw
	if idx := bytes.IndexByte(raw, '\n'); idx >= 0 {
		firstLine = raw[:idx]
	}

	commaCols := countCSVColumns(firstLine, ',')
	semiCols := countCSVColumns(firstLine, ';')
	if semiCols > commaCols && semiCols > 1 {
		return ';'
	}
	return ','
}

func countCSVColumns(line []byte, delim rune) int {
	r := csv.NewReader(bytes.NewReader(line))
	r.Comma = delim
	r.FieldsPerRecord = -1
	rec, err := r.Read()
	if err != nil {
		return 0
	}
	return len(rec)
}

// SuggestColumnMapping returns only the mappings that need no user decision:
// exact matches and Kamus hits. Typo and abbreviation fixes wait for the user.
func SuggestColumnMapping(
	ctx context.Context,
	entityType string,
	instansiID *int64,
	headers []string,
	cols []models.DataDictionaryColumn,
) map[string]string {
	mapping := make(map[string]string, len(headers))
	for _, d := range DetectColumns(ctx, entityType, instansiID, headers, cols) {
		if d.AutoApply && d.ColumnKey != "" {
			mapping[d.Header] = d.ColumnKey
		}
	}
	return mapping
}

// SuggestColumnMappingUnique maps CSV headers to unique dictionary column_key values (1-to-1)
// using DetectColumns auto-applied exact and Kamus matches.
func SuggestColumnMappingUnique(
	ctx context.Context,
	entityType string,
	instansiID *int64,
	headers []string,
	cols []models.DataDictionaryColumn,
) map[string]string {
	mapping := make(map[string]string, len(headers))
	usedTargets := make(map[string]bool, len(cols))
	for _, d := range DetectColumns(ctx, entityType, instansiID, headers, cols) {
		if d.AutoApply && d.ColumnKey != "" && !usedTargets[d.ColumnKey] {
			mapping[d.Header] = d.ColumnKey
			usedTargets[d.ColumnKey] = true
		}
	}
	return mapping
}

func loadApprovedSuggestions(
	ctx context.Context,
	entityType string,
	instansiID *int64,
	validCols map[string]bool,
) map[string]string {
	q := model.Query[models.SuggestionDictionary]().
		WhereEq("entity_type", entityType).
		WhereEq("scope", models.SuggestionScopeColumn).
		WhereEq("status", models.SuggestionApproved)

	if instansiID != nil {
		q = q.WhereGroup(func(b *model.Builder[models.SuggestionDictionary]) *model.Builder[models.SuggestionDictionary] {
			return b.WhereEq("instansi_id", *instansiID).OrWhereRaw("instansi_id IS NULL")
		})
	} else {
		q = q.WhereNull("instansi_id")
	}

	suggestions, err := q.OrderBy("id").Get(ctx)
	if err != nil {
		return map[string]string{}
	}

	bySuggestion := make(map[string]string, len(suggestions))
	indexSuggestion := func(s models.SuggestionDictionary) {
		if !validCols[s.TargetColumnKey] {
			return
		}
		for _, term := range s.EffectiveRawTerms() {
			if norm := NormalizeTerm(term); norm != "" {
				bySuggestion[norm] = s.TargetColumnKey
			}
		}
	}

	// Global suggestions first so instansi-specific entries override them.
	for _, s := range suggestions {
		if s.InstansiID == nil {
			indexSuggestion(s)
		}
	}
	for _, s := range suggestions {
		if s.InstansiID != nil {
			indexSuggestion(s)
		}
	}

	return bySuggestion
}

// LoadEntityTypes returns all distinct entity_type values from templates merged with defaults.
func LoadEntityTypes(ctx context.Context) ([]string, error) {
	seen := make(map[string]bool, len(models.DefaultEntityTypes))
	out := make([]string, 0, len(models.DefaultEntityTypes))
	for _, et := range models.DefaultEntityTypes {
		if !seen[et] {
			seen[et] = true
			out = append(out, et)
		}
	}

	templates, err := model.Query[models.DataDictionaryTemplate]().
		OrderBy("entity_type").
		Get(ctx)
	if err != nil {
		return out, err
	}
	for _, tpl := range templates {
		et := strings.TrimSpace(tpl.EntityType)
		if et != "" && !seen[et] {
			seen[et] = true
			out = append(out, et)
		}
	}
	return out, nil
}
