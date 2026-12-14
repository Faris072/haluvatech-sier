package actions

import (
	"errors"
	"fmt"
	"io"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/xuri/excelize/v2"
	"go.laravel.com/db"

	"app/models"
)

// ParseTabularFile dispatches .xlsx uploads to ParseXLSX and everything else to ParseCSV.
func ParseTabularFile(fileName string, r io.Reader) (headers []string, rows []map[string]string, sourceType string, err error) {
	if strings.EqualFold(filepath.Ext(strings.TrimSpace(fileName)), ".xlsx") {
		headers, rows, err = ParseXLSX(r)
		return headers, rows, "xlsx", err
	}

	headers, rows, err = ParseCSV(r)
	return headers, rows, "csv", err
}

// ParseXLSX reads the first sheet of an XLSX stream, trims headers and cells,
// and skips completely empty rows.
func ParseXLSX(r io.Reader) (headers []string, rows []map[string]string, err error) {
	f, err := excelize.OpenReader(r)
	if err != nil {
		return nil, nil, err
	}
	defer f.Close()

	sheet := f.GetSheetName(0)
	if sheet == "" {
		return nil, nil, errors.New("sheet XLSX tidak ditemukan")
	}

	records, err := f.GetRows(sheet)
	if err != nil {
		return nil, nil, err
	}
	if len(records) == 0 {
		return nil, nil, errors.New("header XLSX tidak ditemukan")
	}

	headerIdx := findHeaderRowIndex(records)
	headers = make([]string, len(records[headerIdx]))
	for i, h := range records[headerIdx] {
		headers[i] = strings.TrimSpace(h)
	}

	for _, rec := range records[headerIdx+1:] {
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

// WriteRecapXLSX writes a recap workbook with a "Rekap" sheet containing
// metadata rows, a blank separator row, table headers, and data rows.
func WriteRecapXLSX(w io.Writer, metadata [][]string, tableHeaders []string, tableRows [][]string) error {
	f := excelize.NewFile()
	defer f.Close()

	const sheetName = "Rekap"
	if defaultSheet := f.GetSheetName(0); defaultSheet != "" && defaultSheet != sheetName {
		if err := f.SetSheetName(defaultSheet, sheetName); err != nil {
			return err
		}
	}

	rowNum := 1
	for _, meta := range metadata {
		if err := writeExcelRow(f, sheetName, rowNum, meta); err != nil {
			return err
		}
		rowNum++
	}

	if len(metadata) > 0 {
		rowNum++
	}

	if len(tableHeaders) > 0 {
		if err := writeExcelRow(f, sheetName, rowNum, tableHeaders); err != nil {
			return err
		}
		rowNum++
	}

	for _, row := range tableRows {
		if err := writeExcelRow(f, sheetName, rowNum, row); err != nil {
			return err
		}
		rowNum++
	}

	return f.Write(w)
}

// WriteTemplateXLSX generates an XLSX template workbook containing the given headers on row 1.
func WriteTemplateXLSX(sheetName string, headers []string) ([]byte, error) {
	f := excelize.NewFile()
	defer f.Close()

	cleanSheet := normalizeExcelSheetName(sheetName, "Template")

	if defaultSheet := f.GetSheetName(0); defaultSheet != "" && defaultSheet != cleanSheet {
		if err := f.SetSheetName(defaultSheet, cleanSheet); err != nil {
			return nil, err
		}
	}

	if len(headers) > 0 {
		if err := writeExcelRow(f, cleanSheet, 1, headers); err != nil {
			return nil, err
		}
	}

	buf, err := f.WriteToBuffer()
	if err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// WriteTemplateWithRulesXLSX generates an XLSX template workbook with display_label
// headers, header comments, and dropdown validations on Sheet 0, a summary of
// column rules on "Aturan Kolom", and dropdown source lists on "Referensi".
func WriteTemplateWithRulesXLSX(sheetName string, cols []models.DataDictionaryColumn, refOptions map[string][]string) ([]byte, error) {
	f := excelize.NewFile()
	defer f.Close()

	cleanSheet := normalizeExcelSheetName(sheetName, "Template")
	if defaultSheet := f.GetSheetName(0); defaultSheet != "" && defaultSheet != cleanSheet {
		if err := f.SetSheetName(defaultSheet, cleanSheet); err != nil {
			return nil, err
		}
	}

	headers := make([]string, len(cols))
	for i, col := range cols {
		h := strings.TrimSpace(col.DisplayLabel)
		if h == "" {
			h = col.ColumnKey
		}
		headers[i] = h
	}
	if len(headers) > 0 {
		if err := writeExcelRow(f, cleanSheet, 1, headers); err != nil {
			return nil, err
		}

		headerStyle, err := f.NewStyle(&excelize.Style{
			Font: &excelize.Font{Bold: true, Color: "#0F172A"},
			Fill: excelize.Fill{Type: "pattern", Color: []string{"#ECFDF5"}, Pattern: 1},
			Border: []excelize.Border{
				{Type: "left", Color: "#CBD5E1", Style: 1},
				{Type: "right", Color: "#CBD5E1", Style: 1},
				{Type: "top", Color: "#CBD5E1", Style: 1},
				{Type: "bottom", Color: "#CBD5E1", Style: 1},
			},
		})
		if err != nil {
			return nil, err
		}

		lastCol, err := excelize.ColumnNumberToName(len(headers))
		if err != nil {
			return nil, err
		}
		if err := f.SetCellStyle(cleanSheet, "A1", lastCol+"1", headerStyle); err != nil {
			return nil, err
		}

		for i, col := range cols {
			colName, err := excelize.ColumnNumberToName(i + 1)
			if err != nil {
				return nil, err
			}
			width := float64(max(len(headers[i])+6, 18))
			if err := f.SetColWidth(cleanSheet, colName, colName, width); err != nil {
				return nil, err
			}
			if err := f.AddComment(cleanSheet, excelize.Comment{
				Cell:   colName + "1",
				Author: "SIER",
				Text:   buildHeaderComment(col),
				Width:  260,
				Height: 120,
			}); err != nil {
				return nil, err
			}
		}
	}

	const rulesSheet = "Aturan Kolom"
	if _, err := f.NewSheet(rulesSheet); err != nil {
		return nil, err
	}
	rulesHeaders := []string{
		"Urutan", "Kode Kolom", "Nama Kolom", "Tipe Data",
		"Wajib Diisi", "Kunci Unik", "Sensitif", "Referensi Master",
		"Pilihan / Aturan", "Contoh",
	}
	if err := writeExcelRow(f, rulesSheet, 1, rulesHeaders); err != nil {
		return nil, err
	}

	for i, col := range cols {
		relTarget := "-"
		if col.RelationTarget != nil && strings.TrimSpace(*col.RelationTarget) != "" {
			relTarget = strings.TrimSpace(*col.RelationTarget)
		}
		row := []string{
			strconv.Itoa(i + 1),
			col.ColumnKey,
			col.DisplayLabel,
			string(col.DataType),
			boolToYaTidak(col.IsRequired),
			boolToYaTidak(col.IsUniqueKey),
			boolToYaTidak(col.IsSensitive),
			relTarget,
			formatColumnRulesSummary(col),
			ruleString(col.ValidationRules, "example"),
		}
		if err := writeExcelRow(f, rulesSheet, i+2, row); err != nil {
			return nil, err
		}
	}

	if err := applyTemplateDropdowns(f, cleanSheet, cols, refOptions); err != nil {
		return nil, err
	}

	f.SetActiveSheet(0)

	buf, err := f.WriteToBuffer()
	if err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func buildHeaderComment(col models.DataDictionaryColumn) string {
	status := "Opsional"
	if col.IsRequired {
		status = "Wajib diisi"
	}
	var flags []string
	if col.IsUniqueKey {
		flags = append(flags, "Kunci unik")
	}
	if col.IsSensitive {
		flags = append(flags, "Data sensitif")
	}
	if len(flags) > 0 {
		status += " (" + strings.Join(flags, ", ") + ")"
	}

	lines := []string{
		"Kode: " + col.ColumnKey,
		"Tipe: " + string(col.DataType),
		"Status: " + status,
	}
	if col.RelationTarget != nil && strings.TrimSpace(*col.RelationTarget) != "" {
		lines = append(lines, "Referensi: "+strings.TrimSpace(*col.RelationTarget))
	}
	if enumVals := extractEnumValues(col.ValidationRules); len(enumVals) > 0 {
		lines = append(lines, "Pilihan: "+strings.Join(enumVals, ", "))
	}
	return strings.Join(lines, "\n")
}

func applyTemplateDropdowns(f *excelize.File, targetSheet string, cols []models.DataDictionaryColumn, refOptions map[string][]string) error {
	type refList struct {
		key     string
		label   string
		options []string
	}
	var lists []refList
	colSqrefKey := make(map[int]string)
	seenKeys := make(map[string]bool)

	for i, col := range cols {
		var key, label string
		var opts []string

		if enumVals := extractEnumValues(col.ValidationRules); len(enumVals) > 0 {
			key = "enum:" + col.ColumnKey
			label = strings.TrimSpace(col.DisplayLabel)
			if label == "" {
				label = col.ColumnKey
			}
			opts = enumVals
		} else if col.RelationTarget != nil && strings.TrimSpace(*col.RelationTarget) != "" {
			rel := strings.ToLower(strings.TrimSpace(*col.RelationTarget))
			if relOpts := refOptions[rel]; len(relOpts) > 0 {
				key = "rel:" + rel
				label = rel
				opts = relOpts
			}
		}

		if len(opts) == 0 {
			continue
		}
		colSqrefKey[i] = key
		if !seenKeys[key] {
			seenKeys[key] = true
			lists = append(lists, refList{key: key, label: label, options: opts})
		}
	}

	if len(lists) == 0 {
		return nil
	}

	const refSheet = "Referensi"
	if _, err := f.NewSheet(refSheet); err != nil {
		return err
	}

	keyToRange := make(map[string]string, len(lists))
	for idx, item := range lists {
		refColName, err := excelize.ColumnNumberToName(idx + 1)
		if err != nil {
			return err
		}
		if err := f.SetCellValue(refSheet, refColName+"1", item.label); err != nil {
			return err
		}
		for rIdx, opt := range item.options {
			cell := fmt.Sprintf("%s%d", refColName, rIdx+2)
			if err := f.SetCellValue(refSheet, cell, opt); err != nil {
				return err
			}
		}
		keyToRange[item.key] = fmt.Sprintf("'%s'!$%s$2:$%s$%d", refSheet, refColName, refColName, len(item.options)+1)
	}

	for colIdx := range cols {
		key, ok := colSqrefKey[colIdx]
		if !ok {
			continue
		}
		colName, err := excelize.ColumnNumberToName(colIdx + 1)
		if err != nil {
			return err
		}
		dv := excelize.NewDataValidation(true)
		dv.Sqref = fmt.Sprintf("%s2:%s1000", colName, colName)
		dv.SetSqrefDropList(keyToRange[key])
		if err := f.AddDataValidation(targetSheet, dv); err != nil {
			return err
		}
	}

	return nil
}

func normalizeExcelSheetName(sheetName, fallback string) string {
	clean := strings.TrimSpace(sheetName)
	if clean == "" {
		clean = fallback
	}
	if len(clean) > 31 {
		clean = clean[:31]
	}
	return clean
}

func boolToYaTidak(v bool) string {
	if v {
		return "Ya"
	}
	return "Tidak"
}

func ruleString(rules *db.JSON[map[string]any], key string) string {
	if rules == nil {
		return ""
	}
	raw, ok := rules.V[key]
	if !ok || raw == nil {
		return ""
	}
	return strings.TrimSpace(fmt.Sprint(raw))
}

func formatColumnRulesSummary(col models.DataDictionaryColumn) string {
	var parts []string
	if enumVals := extractEnumValues(col.ValidationRules); len(enumVals) > 0 {
		parts = append(parts, "Pilihan: "+strings.Join(enumVals, ", "))
	}
	if col.ValidationRules != nil {
		if minVal, ok := asFloat(col.ValidationRules.V["min"]); ok {
			parts = append(parts, fmt.Sprintf("Min: %g", minVal))
		}
		if maxVal, ok := asFloat(col.ValidationRules.V["max"]); ok {
			parts = append(parts, fmt.Sprintf("Max: %g", maxVal))
		}
		if unit := ruleString(col.ValidationRules, "unit"); unit != "" {
			parts = append(parts, "Satuan: "+unit)
		}
		if desc := ruleString(col.ValidationRules, "description"); desc != "" {
			parts = append(parts, desc)
		}
	}
	if len(parts) == 0 {
		return "-"
	}
	return strings.Join(parts, "; ")
}

func findHeaderRowIndex(records [][]string) int {
	limit := min(len(records), 6)
	firstNonEmpty := -1
	for i := 0; i < limit; i++ {
		if countNonEmptyCells(records[i]) > 0 {
			firstNonEmpty = i
			break
		}
	}
	if firstNonEmpty == -1 {
		return 0
	}
	if countNonEmptyCells(records[firstNonEmpty]) <= 2 {
		for i := firstNonEmpty + 1; i < limit; i++ {
			if countNonEmptyCells(records[i]) >= 3 {
				return i
			}
		}
	}
	return firstNonEmpty
}

func countNonEmptyCells(row []string) int {
	n := 0
	for _, cell := range row {
		if strings.TrimSpace(cell) != "" {
			n++
		}
	}
	return n
}

func writeExcelRow(f *excelize.File, sheet string, rowNum int, cols []string) error {
	for colIdx, val := range cols {
		cell, err := excelize.CoordinatesToCellName(colIdx+1, rowNum)
		if err != nil {
			return err
		}
		if err := f.SetCellValue(sheet, cell, val); err != nil {
			return err
		}
	}
	return nil
}
