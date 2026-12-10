package commands

import (
	"context"
	"fmt"

	"go.laravel.com/console"
	"go.laravel.com/date"

	"app/handlers/recap"
)

// CheckPeriods checks incomplete periods for the current month and generates division reminders.
type CheckPeriods struct{}

func (*CheckPeriods) Name() string { return "periods:check" }
func (*CheckPeriods) Description() string {
	return "Check incomplete periods and generate division reminders"
}

func (*CheckPeriods) Run(ctx context.Context, c *console.Console) error {
	currentMonth := date.Now(ctx).Format("2006-01")
	created, err := recap.GeneratePeriodReminders(ctx, currentMonth, nil, nil)
	if err != nil {
		return err
	}

	c.Line(fmt.Sprintf("Periode %s: %d pengingat dibuat.", currentMonth, created))
	return nil
}
