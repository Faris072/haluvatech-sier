package actions

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"go.laravel.com/db"
	"go.laravel.com/model"

	"app/models"
)

// DefaultSIERInstansiID resolves the active SIER instansi ID dynamically from the database,
// falling back to the first active instansi without hardcoding numeric IDs.
func DefaultSIERInstansiID(ctx context.Context) (int64, error) {
	all, err := model.Query[models.Instansi]().OrderBy("id").Get(ctx)
	if err != nil {
		return 0, err
	}
	for _, ins := range all {
		if strings.EqualFold(strings.TrimSpace(ins.Code), "SIER") && ins.IsActive {
			return ins.ID, nil
		}
	}
	for _, ins := range all {
		if strings.EqualFold(strings.TrimSpace(ins.Code), "SIER") {
			return ins.ID, nil
		}
	}
	for _, ins := range all {
		if ins.IsActive {
			return ins.ID, nil
		}
	}
	if len(all) > 0 {
		return all[0].ID, nil
	}
	return 0, errors.New("kawasan default SIER tidak ditemukan di database")
}

type PIERMigrationReport struct {
	SIERInstansiID int64            `json:"sier_instansi_id"`
	PIERInstansiID int64            `json:"pier_instansi_id"`
	DryRun         bool             `json:"dry_run"`
	BackupPath     string           `json:"backup_path,omitempty"`
	TableCounts    map[string]int64 `json:"table_counts"`
	Conflicts      []string         `json:"conflicts"`
	Migrated       bool             `json:"migrated"`
}

// MigratePIERToSIER safely audits, backs up, checks identity conflicts, and migrates
// local dummy PIER references to SIER inside a single transaction.
func MigratePIERToSIER(ctx context.Context, backupPath string, dryRun bool) (*PIERMigrationReport, error) {
	all, err := model.Query[models.Instansi]().OrderBy("id").Get(ctx)
	if err != nil {
		return nil, err
	}
	var sier, pier *models.Instansi
	for i := range all {
		code := strings.ToUpper(strings.TrimSpace(all[i].Code))
		if code == "SIER" && sier == nil {
			sier = &all[i]
		} else if code == "PIER" && pier == nil {
			pier = &all[i]
		}
	}
	if sier == nil {
		return nil, errors.New("instansi SIER tidak ditemukan")
	}
	if pier == nil {
		return &PIERMigrationReport{
			SIERInstansiID: sier.ID,
			DryRun:         dryRun,
			TableCounts:    map[string]int64{},
			Conflicts:      nil,
			Migrated:       false,
		}, nil
	}

	report := &PIERMigrationReport{
		SIERInstansiID: sier.ID,
		PIERInstansiID: pier.ID,
		DryRun:         dryRun,
		TableCounts:    make(map[string]int64),
	}

	tables := []string{
		"divisis",
		"users",
		"data_dictionary_templates",
		"import_batches",
		"master_records",
		"suggestion_dictionary",
		"period_reminders",
		"tenants",
		"kavlings",
	}
	for _, tbl := range tables {
		cnt, err := db.SelectOne[int64](ctx, fmt.Sprintf("SELECT COUNT(*) FROM %s WHERE instansi_id = ?", tbl), pier.ID)
		if err != nil {
			return nil, fmt.Errorf("audit %s: %w", tbl, err)
		}
		report.TableCounts[tbl] = cnt
	}

	// Check identity conflicts before any mutation.
	sierDivs, _ := model.Query[models.Divisi]().WhereEq("instansi_id", sier.ID).Get(ctx)
	pierDivs, _ := model.Query[models.Divisi]().WhereEq("instansi_id", pier.ID).Get(ctx)
	sierDivCodes := make(map[string]bool, len(sierDivs))
	for _, d := range sierDivs {
		sierDivCodes[strings.ToUpper(strings.TrimSpace(d.Code))] = true
	}
	for _, d := range pierDivs {
		if sierDivCodes[strings.ToUpper(strings.TrimSpace(d.Code))] {
			report.Conflicts = append(report.Conflicts, fmt.Sprintf("Divisi kode '%s' sudah ada pada SIER dan PIER", d.Code))
		}
	}

	sierMasters, _ := model.Query[models.MasterRecord]().WhereEq("instansi_id", sier.ID).Get(ctx)
	pierMasters, _ := model.Query[models.MasterRecord]().WhereEq("instansi_id", pier.ID).Get(ctx)
	sierMasterKeys := make(map[string]bool, len(sierMasters))
	for _, m := range sierMasters {
		sierMasterKeys[m.EntityType+"|"+strings.ToUpper(strings.TrimSpace(m.MasterCode))] = true
	}
	for _, m := range pierMasters {
		key := m.EntityType + "|" + strings.ToUpper(strings.TrimSpace(m.MasterCode))
		if sierMasterKeys[key] {
			report.Conflicts = append(report.Conflicts, fmt.Sprintf("MasterRecord (%s: %s) sudah ada pada SIER dan PIER", m.EntityType, m.MasterCode))
		}
	}

	if backupPath != "" {
		backupPayload := map[string]any{
			"exported_at":      time.Now().UTC(),
			"sier_instansi_id": sier.ID,
			"pier_instansi_id": pier.ID,
			"table_counts":     report.TableCounts,
			"pier_divisis":     pierDivs,
			"pier_masters":     pierMasters,
			"conflicts":        report.Conflicts,
		}
		if err := os.MkdirAll(filepath.Dir(backupPath), 0o755); err != nil {
			return nil, err
		}
		encoded, err := json.MarshalIndent(backupPayload, "", "  ")
		if err != nil {
			return nil, err
		}
		if err := os.WriteFile(backupPath, encoded, 0o600); err != nil {
			return nil, err
		}
		report.BackupPath = backupPath
	}

	if dryRun || len(report.Conflicts) > 0 {
		return report, nil
	}

	err = db.Transaction(ctx, func(txCtx context.Context) error {
		for _, tbl := range tables {
			if _, err := db.Exec(txCtx, fmt.Sprintf("UPDATE %s SET instansi_id = ? WHERE instansi_id = ?", tbl), sier.ID, pier.ID); err != nil {
				return fmt.Errorf("migrate %s: %w", tbl, err)
			}
		}
		if _, err := db.Exec(txCtx, "UPDATE instansis SET is_active = FALSE WHERE id = ?", pier.ID); err != nil {
			return err
		}
		note := "Migrasi aman data dummy PIER ke SIER"
		return RecordAudit(txCtx, nil, "instansi.pier_migrated_to_sier", "instansi", &pier.ID,
			map[string]any{"instansi_id": pier.ID},
			map[string]any{"instansi_id": sier.ID, "table_counts": report.TableCounts},
			&note,
		)
	})
	if err != nil {
		return nil, err
	}

	report.Migrated = true
	return report, nil
}
