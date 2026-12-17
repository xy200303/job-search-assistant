package contract

import (
	"context"
	"sync"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sse"
)

type ConfirmTicket struct {
	ID        string
	TenantID  string
	UserID    string
	ToolName  string
	Status    string // approved | consumed | rejected
	ExpiresAt time.Time
}

// TicketGuard enforces one-time consumption, tenant/user binding, and expiry for write-operation tickets.
type TicketGuard struct {
	mu      sync.Mutex
	tickets map[string]*ConfirmTicket
}

func NewTicketGuard() *TicketGuard {
	return &TicketGuard{
		tickets: make(map[string]*ConfirmTicket),
	}
}

func (g *TicketGuard) IssueApproved(t ConfirmTicket) {
	g.mu.Lock()
	defer g.mu.Unlock()
	t.Status = "approved"
	cp := t
	g.tickets[t.ID] = &cp
}

func (g *TicketGuard) Consume(ticketID, tenantID, userID, toolName string, now time.Time) error {
	g.mu.Lock()
	defer g.mu.Unlock()
	t, ok := g.tickets[ticketID]
	if !ok {
		return errs.ErrTicketInvalid
	}
	if t.TenantID != tenantID || t.UserID != userID || t.ToolName != toolName {
		return errs.ErrTicketInvalid
	}
	if t.Status != "approved" || now.After(t.ExpiresAt) {
		return errs.ErrTicketInvalid
	}
	t.Status = "consumed"
	return nil
}

// Service manages WSS reverse tool invocation to authorized Electron desktop devices.
type Service interface {
	InvokeDesktopTool(ctx context.Context, tenantID, userID, deviceID string, frame sse.DesktopBridgeFrame) (map[string]any, error)
	OnlineDesktopCount() int64
}
