package scheduler_test

import (
	"testing"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/scheduler"
)

func TestNextRunAfterStandardCron(t *testing.T) {
	loc := time.FixedZone("CST", 8*3600)
	base := time.Date(2026, 12, 1, 7, 30, 0, 0, loc) // Tuesday 2026-12-01 07:30

	// 1. Daily 08:30 -> same day 08:30
	next1, err := scheduler.NextRunAfter("30 8 * * *", "Asia/Shanghai", base)
	if err != nil {
		t.Fatalf("NextRunAfter daily failed: %v", err)
	}
	if next1.Format("2006-01-02 15:04") != "2026-12-01 08:30" {
		t.Fatalf("expected 2026-12-01 08:30, got %s", next1.Format("2006-01-02 15:04"))
	}

	// 2. Every Monday 09:00 (`0 9 * * 1`) after Tuesday 2026-12-01 -> Monday 2026-12-07 09:00
	next2, err := scheduler.NextRunAfter("0 9 * * 1", "Asia/Shanghai", base)
	if err != nil {
		t.Fatalf("NextRunAfter weekly failed: %v", err)
	}
	if next2.Format("2006-01-02 15:04") != "2026-12-07 09:00" {
		t.Fatalf("expected 2026-12-07 09:00, got %s", next2.Format("2006-01-02 15:04"))
	}

	// 3. Step expression `*/15 * * * *` after 07:30 -> 07:45
	next3, err := scheduler.NextRunAfter("*/15 * * * *", "Asia/Shanghai", base)
	if err != nil {
		t.Fatalf("NextRunAfter step failed: %v", err)
	}
	if next3.Format("15:04") != "07:45" {
		t.Fatalf("expected 07:45, got %s", next3.Format("15:04"))
	}

	// 4. Invalid Cron must return error
	if _, err := scheduler.NextRunAfter("invalid cron", "Asia/Shanghai", base); err == nil {
		t.Fatal("expected invalid cron expression to return error")
	}
}
