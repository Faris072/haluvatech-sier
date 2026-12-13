package actions

import (
	"bytes"
	"strings"
	"testing"

	"github.com/xuri/excelize/v2"
	"go.laravel.com/db"

	"app/models"
)

func TestWriteTemplateWithRulesXLSXAndParseXLSX(t *testing.T) {
	rel := "kavling"
	cols := []models.DataDictionaryColumn{
		{
			ColumnKey:      "kode_kavling",
			DisplayLabel:   "Kode Kavling",
			DataType:       models.ColumnTypeString,
			IsRequired:     true,
			IsUniqueKey:    true,
			RelationTarget: &rel,
			ValidationRules: &db.JSON[map[string]any]{V: map[string]any{
				"example":     "KVL-01",
				"description": "Kode unik kavling",
			}},
		},
		{
			ColumnKey:    "status_operasional",
			DisplayLabel: "Status Operasional",
			DataType:     models.ColumnTypeEnum,
			IsRequired:   true,
			ValidationRules: &db.JSON[map[string]any]{V: map[string]any{
				"enum_values": []string{"aktif", "nonaktif"},
				"example":     "aktif",
			}},
		},
		{
			ColumnKey:   "luas_m2",
			DisplayLabel: "Luas",
			DataType:    models.ColumnTypeNumber,
			IsSensitive: true,
			ValidationRules: &db.JSON[map[string]any]{V: map[string]any{
				"min":  1,
				"unit": "m2",
			}},
		},
	}

	refOptions := map[string][]string{
		"kavling": {"KVL-01", "KVL-02"},
	}

	payload, err := WriteTemplateWithRulesXLSX("tenant", cols, refOptions)
	if err != nil {
		t.Fatalf("WriteTemplateWithRulesXLSX failed: %v", err)
	}

	f, err := excelize.OpenReader(bytes.NewReader(payload))
	if err != nil {
		t.Fatalf("excelize.OpenReader failed: %v", err)
	}
	defer f.Close()

	if f.SheetCount != 3 {
		t.Fatalf("expected 3 sheets, got %d", f.SheetCount)
	}
	if s0 := f.GetSheetName(0); s0 != "tenant" {
		t.Fatalf("expected Sheet 0 'tenant', got %q", s0)
	}
	if s1 := f.GetSheetName(1); s1 != "Aturan Kolom" {
		t.Fatalf("expected Sheet 1 'Aturan Kolom', got %q", s1)
	}
	if s2 := f.GetSheetName(2); s2 != "Referensi" {
		t.Fatalf("expected Sheet 2 'Referensi', got %q", s2)
	}

	// Verify DisplayLabel headers on Sheet 0.
	sheet0Rows, err := f.GetRows("tenant")
	if err != nil {
		t.Fatalf("GetRows(tenant) failed: %v", err)
	}
	if len(sheet0Rows) != 1 || len(sheet0Rows[0]) != 3 ||
		sheet0Rows[0][0] != "Kode Kavling" ||
		sheet0Rows[0][1] != "Status Operasional" ||
		sheet0Rows[0][2] != "Luas" {
		t.Fatalf("unexpected Sheet 0 headers: %+v", sheet0Rows)
	}

	// Verify header comments on Sheet 0.
	comments, err := f.GetComments("tenant")
	if err != nil {
		t.Fatalf("GetComments failed: %v", err)
	}
	if len(comments) != 3 {
		t.Fatalf("expected 3 header comments, got %d", len(comments))
	}
	commentByCell := make(map[string]string, len(comments))
	for _, c := range comments {
		commentByCell[c.Cell] = c.Text
	}
	if !strings.Contains(commentByCell["A1"], "Kode: kode_kavling") ||
		!strings.Contains(commentByCell["A1"], "Referensi: kavling") ||
		!strings.Contains(commentByCell["A1"], "Kunci unik") {
		t.Fatalf("unexpected A1 comment: %q", commentByCell["A1"])
	}
	if !strings.Contains(commentByCell["B1"], "Pilihan: aktif, nonaktif") {
		t.Fatalf("unexpected B1 comment: %q", commentByCell["B1"])
	}
	if !strings.Contains(commentByCell["C1"], "Data sensitif") || !strings.Contains(commentByCell["C1"], "Opsional") {
		t.Fatalf("unexpected C1 comment: %q", commentByCell["C1"])
	}

	// Verify dropdown validations pointing to Referensi sheet.
	dvs, err := f.GetDataValidations("tenant")
	if err != nil {
		t.Fatalf("GetDataValidations failed: %v", err)
	}
	if len(dvs) != 2 {
		t.Fatalf("expected 2 dropdown validations, got %+v", dvs)
	}
	if dvs[0].Sqref != "A2:A1000" || dvs[0].Formula1 != "'Referensi'!$A$2:$A$3" {
		t.Fatalf("unexpected A2:A1000 validation: %+v", dvs[0])
	}
	if dvs[1].Sqref != "B2:B1000" || dvs[1].Formula1 != "'Referensi'!$B$2:$B$3" {
		t.Fatalf("unexpected B2:B1000 validation: %+v", dvs[1])
	}

	// Verify Referensi sheet contents.
	refRows, err := f.GetRows("Referensi")
	if err != nil {
		t.Fatalf("GetRows(Referensi) failed: %v", err)
	}
	if len(refRows) != 3 || refRows[0][0] != "kavling" || refRows[0][1] != "Status Operasional" ||
		refRows[1][0] != "KVL-01" || refRows[2][0] != "KVL-02" ||
		refRows[1][1] != "aktif" || refRows[2][1] != "nonaktif" {
		t.Fatalf("unexpected Referensi rows: %+v", refRows)
	}

	ruleRows, err := f.GetRows("Aturan Kolom")
	if err != nil {
		t.Fatalf("GetRows(Aturan Kolom) failed: %v", err)
	}
	if len(ruleRows) != 4 {
		t.Fatalf("expected 4 rows in Aturan Kolom (1 header + 3 cols), got %d", len(ruleRows))
	}
	if ruleRows[0][0] != "Urutan" || ruleRows[0][8] != "Pilihan / Aturan" || ruleRows[0][9] != "Contoh" {
		t.Fatalf("unexpected Aturan Kolom headers: %+v", ruleRows[0])
	}
	if ruleRows[1][1] != "kode_kavling" || ruleRows[1][4] != "Ya" || ruleRows[1][5] != "Ya" || ruleRows[1][7] != "kavling" || ruleRows[1][9] != "KVL-01" {
		t.Fatalf("unexpected rule row 1: %+v", ruleRows[1])
	}
	if ruleRows[2][1] != "status_operasional" || ruleRows[2][8] != "Pilihan: aktif, nonaktif" || ruleRows[2][9] != "aktif" {
		t.Fatalf("unexpected rule row 2: %+v", ruleRows[2])
	}

	// Add a data row on Sheet 0 and verify ParseXLSX parses Sheet 0 cleanly.
	if err := f.SetCellValue("tenant", "A2", "KVL-01"); err != nil {
		t.Fatalf("SetCellValue: %v", err)
	}
	if err := f.SetCellValue("tenant", "B2", "aktif"); err != nil {
		t.Fatalf("SetCellValue: %v", err)
	}
	buf, err := f.WriteToBuffer()
	if err != nil {
		t.Fatalf("WriteToBuffer: %v", err)
	}

	headers, parsedRows, err := ParseXLSX(bytes.NewReader(buf.Bytes()))
	if err != nil {
		t.Fatalf("ParseXLSX failed: %v", err)
	}
	if len(headers) != 3 || headers[0] != "Kode Kavling" || headers[1] != "Status Operasional" || headers[2] != "Luas" {
		t.Fatalf("unexpected parsed headers: %+v", headers)
	}
	if len(parsedRows) != 1 || parsedRows[0]["Kode Kavling"] != "KVL-01" || parsedRows[0]["Status Operasional"] != "aktif" {
		t.Fatalf("unexpected parsed rows: %+v", parsedRows)
	}
}
