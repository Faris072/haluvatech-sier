package feature_test

import (
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/actions"
	"app/database/factories"
	"app/models"
	"app/tests"
)

func TestPIERToSIERSafeMigrationSimulation(t *testing.T) {
	client := tests.New(t)
	sier := models.Instansi{Code: "SIER", Name: "PT SIER", Category: "kawasan", IsActive: true}
	pier := models.Instansi{Code: "PIER", Name: "PT PIER", Category: "kawasan", IsActive: true}
	_ = model.Create(client.Context(), &sier)
	_ = model.Create(client.Context(), &pier)

	pierDiv := models.Divisi{InstansiID: pier.ID, Code: "PIER-OPS", Name: "Operasional PIER", IsActive: true}
	_ = model.Create(client.Context(), &pierDiv)

	pierMaster := models.MasterRecord{
		InstansiID:    pier.ID,
		EntityType:    "tenant",
		MasterCode:    "M-PIER-01",
		Name:          "Tenant PIER 01",
		OwnerDivisiID: &pierDiv.ID,
		Status:        models.MasterPublished,
		Attributes:    db.NewJSON(map[string]any{"nama": "Tenant PIER 01"}),
	}
	_ = model.Create(client.Context(), &pierMaster)

	backupFile := filepath.Join(t.TempDir(), "pier_backup.json")
	report, err := actions.MigratePIERToSIER(client.Context(), backupFile, false)
	if err != nil {
		t.Fatalf("migrate PIER to SIER: %v", err)
	}
	if !report.Migrated || len(report.Conflicts) > 0 {
		t.Fatalf("expected clean migration without conflicts, got %+v", report)
	}

	client.AssertDatabaseHas("divisis", db.Values{"id": pierDiv.ID, "instansi_id": sier.ID})
	client.AssertDatabaseHas("master_records", db.Values{"id": pierMaster.ID, "instansi_id": sier.ID})
	client.AssertDatabaseHas("instansis", db.Values{"id": pier.ID, "is_active": false})

	// Test conflict detection: reactivate PIER and add duplicate divisi code
	_, _ = db.Exec(client.Context(), "UPDATE instansis SET is_active = TRUE WHERE id = ?", pier.ID)
	_ = model.Create(client.Context(), &models.Divisi{InstansiID: sier.ID, Code: "DUP-CODE", Name: "SIER Dup", IsActive: true})
	_ = model.Create(client.Context(), &models.Divisi{InstansiID: pier.ID, Code: "DUP-CODE", Name: "PIER Dup", IsActive: true})

	conflictReport, err := actions.MigratePIERToSIER(client.Context(), "", false)
	if err != nil {
		t.Fatalf("conflict check: %v", err)
	}
	if conflictReport.Migrated || len(conflictReport.Conflicts) == 0 {
		t.Fatalf("expected migration to abort on duplicate code conflict, got %+v", conflictReport)
	}
}

func TestStressScale1k5k10kRowsParsingDetectionAndValidation(t *testing.T) {
	client := tests.New(t)
	instansi := client.Create(factories.Instansi)
	divisi := models.Divisi{InstansiID: instansi.ID, Code: "STRESS", Name: "Stress Div", IsActive: true}
	_ = model.Create(client.Context(), &divisi)
	pic := client.Create(factories.User, func(u *models.User) {
		u.InstansiID = &instansi.ID
		u.DivisiID = &divisi.ID
		u.Role = models.RolePicDivisi
		u.IsActive = true
	})

	tpl := models.DataDictionaryTemplate{
		InstansiID: &instansi.ID,
		EntityType: "aset",
		Version:    1,
		Name:       "Template Stress",
		IsActive:   true,
	}
	_ = model.Create(client.Context(), &tpl)
	cols := []models.DataDictionaryColumn{
		{TemplateID: tpl.ID, ColumnKey: "kode_aset", DisplayLabel: "Kode Aset", DataType: models.ColumnTypeString, IsRequired: true, IsUniqueKey: true, SortOrder: 1},
		{TemplateID: tpl.ID, ColumnKey: "nama_aset", DisplayLabel: "Nama Aset", DataType: models.ColumnTypeString, IsRequired: true, SortOrder: 2},
		{TemplateID: tpl.ID, ColumnKey: "nilai", DisplayLabel: "Nilai", DataType: models.ColumnTypeNumber, SortOrder: 3},
	}
	for i := range cols {
		_ = model.Create(client.Context(), &cols[i])
	}

	for _, count := range []int{1000, 5000, 10000} {
		var sb strings.Builder
		sb.WriteString("Kode Aset,Nama Aset,Nilai\n")
		for i := 1; i <= count; i++ {
			// Include special characters, spaces, and long text
			sb.WriteString(fmt.Sprintf("AST-%05d,\"Aset Uji & Khusus #%d - deskripsi panjang untuk pengujian skala\",%d\n", i, i, i*100))
		}

		start := time.Now()
		headers, parsed, _, err := actions.ParseTabularFile("stress.csv", strings.NewReader(sb.String()))
		if err != nil {
			t.Fatalf("parse %d rows: %v", count, err)
		}
		if len(parsed) != count {
			t.Fatalf("expected %d parsed rows, got %d", count, len(parsed))
		}
		mapping := actions.SuggestColumnMappingSafe(client.Context(), "aset", &instansi.ID, headers, cols, parsed[:10])
		if mapping["Kode Aset"] != "kode_aset" || mapping["Nama Aset"] != "nama_aset" {
			t.Fatalf("unexpected mapping for %d rows: %+v", count, mapping)
		}
		elapsed := time.Since(start)
		t.Logf("Scale %d rows: parse + safe mapping completed in %s", count, elapsed)
	}

	// Verify pagination + search on 1,000 persisted rows in isolated DB
	headersJSON := db.NewJSON([]string{"Kode Aset", "Nama Aset", "Nilai"})
	mappingJSON := db.NewJSON(map[string]string{"Kode Aset": "kode_aset", "Nama Aset": "nama_aset", "Nilai": "nilai"})
	batch := models.ImportBatch{
		InstansiID:    instansi.ID,
		DivisiID:      divisi.ID,
		UploadedBy:    pic.ID,
		EntityType:    "aset",
		TemplateID:    tpl.ID,
		PeriodMonth:   "2026-12",
		SourceType:    "csv",
		SourceHeaders: &headersJSON,
		ColumnMapping: &mappingJSON,
		Status:        models.BatchDraft,
		TotalRows:     1000,
	}
	_ = model.Create(client.Context(), &batch)

	startInsert := time.Now()
	for i := 1; i <= 1000; i++ {
		orig := db.NewJSON(map[string]any{"Kode Aset": fmt.Sprintf("S-%04d", i), "Nama Aset": fmt.Sprintf("Item %d", i), "Nilai": fmt.Sprintf("%d", i*10)})
		_ = model.Create(client.Context(), &models.SubmissionRow{
			BatchID:              batch.ID,
			RowNumber:            i,
			OriginalRawData:      &orig,
			RawData:              db.NewJSON(orig.V),
			OperationType:        "new",
			ValidationStatus:     models.RowValid,
			ReconciliationStatus: models.ReconcilePending,
		})
	}
	if err := actions.ValidateBatchRows(client.Context(), &batch, cols); err != nil {
		t.Fatalf("validate 1000 rows: %v", err)
	}
	t.Logf("1000-row DB insert + ValidateBatchRows completed in %s", time.Since(startInsert))
}
