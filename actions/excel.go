package actions

import (
	"errors"
	"io"
	"path/filepath"
	"strings"

	"github.com/xuri/excelize/v2"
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

	cleanSheet := strings.TrimSpace(sheetName)
	if cleanSheet == "" {
		cleanSheet = "Template"
	}
	if len(cleanSheet) > 31 {
		cleanSheet = cleanSheet[:31]
	}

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
