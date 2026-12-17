package toolhub

import (
	"sync"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"github.com/google/uuid"
)

const interactiveTimeout = 180 * time.Second

type ConfirmDecision struct {
	Approved bool
	Remember bool
	Note     string
}

type pendingConfirmEntry struct {
	id       string
	tenantID string
	userID   string
	toolCode string
	ch       chan ConfirmDecision
}

// PendingConfirmRegistry coordinates in-flight write-tool human approvals across HTTP/SSE.
type PendingConfirmRegistry struct {
	mu    sync.Mutex
	items map[string]*pendingConfirmEntry
}

func NewPendingConfirmRegistry() *PendingConfirmRegistry {
	return &PendingConfirmRegistry{items: make(map[string]*pendingConfirmEntry)}
}

func (r *PendingConfirmRegistry) Create(tenantID, userID, toolCode string) (string, <-chan ConfirmDecision) {
	r.mu.Lock()
	defer r.mu.Unlock()
	id := uuid.NewString()
	ch := make(chan ConfirmDecision, 1)
	r.items[id] = &pendingConfirmEntry{
		id:       id,
		tenantID: tenantID,
		userID:   userID,
		toolCode: toolCode,
		ch:       ch,
	}
	return id, ch
}

func (r *PendingConfirmRegistry) Discard(id string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.items, id)
}

func (r *PendingConfirmRegistry) Resolve(id, tenantID, userID string, dec ConfirmDecision) (string, error) {
	r.mu.Lock()
	entry, ok := r.items[id]
	if ok && entry.tenantID == tenantID && entry.userID == userID {
		delete(r.items, id)
	} else {
		entry = nil
	}
	r.mu.Unlock()

	if entry == nil {
		return "", errs.ErrTicketInvalid
	}
	select {
	case entry.ch <- dec:
	default:
	}
	return entry.toolCode, nil
}

// SessionGrants remembers in-session "allow similar write actions in this session" approvals.
type SessionGrants struct {
	mu      sync.RWMutex
	allowed map[string]bool // key: tenantID + ":" + userID + ":" + sessionID + ":" + toolCode
}

func NewSessionGrants() *SessionGrants {
	return &SessionGrants{allowed: make(map[string]bool)}
}

func (g *SessionGrants) Allow(tenantID, userID, sessionID, toolCode string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.allowed[tenantID+":"+userID+":"+sessionID+":"+toolCode] = true
}

func (g *SessionGrants) IsAllowed(tenantID, userID, sessionID, toolCode string) bool {
	g.mu.RLock()
	defer g.mu.RUnlock()
	return g.allowed[tenantID+":"+userID+":"+sessionID+":"+toolCode]
}

type AskDecision struct {
	Cancelled bool
	Answers   map[string]string
}

type pendingAskEntry struct {
	id       string
	tenantID string
	userID   string
	ch       chan AskDecision
}

// AskRegistry coordinates interactive `assistant_ask_user` prompts.
type AskRegistry struct {
	mu    sync.Mutex
	items map[string]*pendingAskEntry
}

func NewAskRegistry() *AskRegistry {
	return &AskRegistry{items: make(map[string]*pendingAskEntry)}
}

func (r *AskRegistry) Create(tenantID, userID string) (string, <-chan AskDecision) {
	r.mu.Lock()
	defer r.mu.Unlock()
	id := "ask_" + uuid.NewString()[:12]
	ch := make(chan AskDecision, 1)
	r.items[id] = &pendingAskEntry{
		id:       id,
		tenantID: tenantID,
		userID:   userID,
		ch:       ch,
	}
	return id, ch
}

func (r *AskRegistry) Discard(id string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.items, id)
}

func (r *AskRegistry) Resolve(id, tenantID, userID string, dec AskDecision) error {
	r.mu.Lock()
	entry, ok := r.items[id]
	if ok && entry.tenantID == tenantID && entry.userID == userID {
		delete(r.items, id)
	} else {
		entry = nil
	}
	r.mu.Unlock()
	if entry == nil {
		return errs.New(404, 40400, "err.not_found", "提问已过期或不存在", nil)
	}
	select {
	case entry.ch <- dec:
	default:
	}
	return nil
}
