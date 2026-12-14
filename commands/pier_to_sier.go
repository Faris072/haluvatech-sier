package commands

import (
	"context"
	"fmt"
	"time"

	"go.laravel.com/console"

	"app/actions"
)

// PierToSier safely audits, backs up, and migrates dummy PIER data to SIER.
type PierToSier struct{}

func (*PierToSier) Name() string { return "instansi:pier-to-sier" }
func (*PierToSier) Description() string {
	return "Audit, backup, and safely migrate local dummy PIER relations to SIER"
}

func (*PierToSier) Run(ctx context.Context, c *console.Console) error {
	backupPath := fmt.Sprintf("storage/backups/pier_to_sier_%s.json", time.Now().Format("20060102_150405"))
	report, err := actions.MigratePIERToSIER(ctx, backupPath, false)
	if err != nil {
		return err
	}
	c.Line(fmt.Sprintf("Backup disimpan di: %s", report.BackupPath))
	if len(report.Conflicts) > 0 {
		for _, conflict := range report.Conflicts {
			c.Line("KONFLIK: " + conflict)
		}
		return fmt.Errorf("migrasi dibatalkan karena ditemukan %d konflik identitas", len(report.Conflicts))
	}
	c.Line(fmt.Sprintf("Migrasi PIER (#%d) -> SIER (#%d) selesai. Total relasi: %v", report.PIERInstansiID, report.SIERInstansiID, report.TableCounts))
	return nil
}
