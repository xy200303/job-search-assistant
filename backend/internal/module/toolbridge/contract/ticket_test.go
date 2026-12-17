package contract_test

import (
	"testing"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/toolbridge/contract"
)

func TestConfirmTicketOneTimeAndCrossUserAntiReplay(t *testing.T) {
	guard := contract.NewTicketGuard()
	now := time.Now()

	guard.IssueApproved(contract.ConfirmTicket{
		ID:        "tkt_01",
		TenantID:  "tenant-a",
		UserID:    "user-a",
		ToolName:  "pc_write_report",
		ExpiresAt: now.Add(5 * time.Minute),
	})

	// Cross-user consumption must be rejected.
	if err := guard.Consume("tkt_01", "tenant-a", "user-b", "pc_write_report", now); err == nil {
		t.Fatal("expected cross-user ticket consumption to fail")
	}

	// Expired consumption must be rejected.
	if err := guard.Consume("tkt_01", "tenant-a", "user-a", "pc_write_report", now.Add(6*time.Minute)); err == nil {
		t.Fatal("expected expired ticket consumption to fail")
	}

	// Valid first consumption must pass.
	if err := guard.Consume("tkt_01", "tenant-a", "user-a", "pc_write_report", now); err != nil {
		t.Fatalf("expected valid ticket consumption to pass, got %v", err)
	}

	// Replay consumption of already consumed ticket must fail.
	if err := guard.Consume("tkt_01", "tenant-a", "user-a", "pc_write_report", now); err == nil {
		t.Fatal("expected replayed ticket consumption to fail")
	}
}
