package agent

import (
	"fmt"
	"net/http"
	"strings"
	"time"

	"encoding/json"
	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Handler is the pure HTTP/SSE transport adapter for the Agent bounded context.
type Handler struct {
	store  *Store
	svc    *Service
	tools  *toolhub.Runtime
	access *middleware.Access
}

func NewHandler(store *Store, svc *Service, tools *toolhub.Runtime, access *middleware.Access) *Handler {
	return &Handler{
		store:  store,
		svc:    svc,
		tools:  tools,
		access: access,
	}
}

func (h *Handler) ListProjects(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	p, _ := middleware.GetPrincipal(c)
	response.OK(c, h.store.ListProjects(c.Request.Context(), tid, p.UserID, false))
}

func (h *Handler) CreateProject(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	p, _ := middleware.GetPrincipal(c)
	var req struct {
		Name           string  `json:"name" binding:"required"`
		Description    string  `json:"description"`
		LocalMountPath *string `json:"local_mount_path"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	mount := ""
	if req.LocalMountPath != nil {
		mount = strings.TrimSpace(*req.LocalMountPath)
	}
	id, err := h.store.CreateProject(c.Request.Context(), tid, p.UserID, req.Name, req.Description, mount)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, gin.H{"id": id, "name": strings.TrimSpace(req.Name), "local_mount_path": mount})
}

func (h *Handler) UpdateProject(c *gin.Context) {
	p, _ := middleware.GetPrincipal(c)
	projID := c.Param("id")

	rowTenant := h.store.ProjectTenant(c.Request.Context(), projID, p.UserID, false)
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	var req struct {
		Name           string  `json:"name" binding:"required"`
		LocalMountPath *string `json:"local_mount_path"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	mount := ""
	if req.LocalMountPath != nil {
		mount = strings.TrimSpace(*req.LocalMountPath)
	}
	_ = h.store.UpdateProject(c.Request.Context(), projID, req.Name, mount)
	response.OK(c, gin.H{"updated": true})
}

func (h *Handler) ListSessions(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	p, _ := middleware.GetPrincipal(c)
	response.OK(c, h.store.ListSessionsWithMessages(c.Request.Context(), tid, p.UserID, false))
}

func (h *Handler) PatchSession(c *gin.Context) {
	p, _ := middleware.GetPrincipal(c)
	sessID := c.Param("id")

	rowTenant := h.store.SessionTenant(c.Request.Context(), sessID, p.UserID, false)
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	var req struct {
		Title         *string `json:"title"`
		Pinned        *bool   `json:"pinned"`
		BoundLocalDir any     `json:"bound_local_dir"`
		UpdateBound   bool    `json:"update_bound"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	h.store.PatchSession(c.Request.Context(), sessID, req.Title, req.Pinned, req.UpdateBound, req.BoundLocalDir)
	response.OK(c, gin.H{"updated": true})
}

func (h *Handler) DeleteSession(c *gin.Context) {
	p, _ := middleware.GetPrincipal(c)
	sessID := c.Param("id")

	rowTenant := h.store.SessionTenant(c.Request.Context(), sessID, p.UserID, false)
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	if err := h.store.DeleteSession(c.Request.Context(), sessID); err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, gin.H{"deleted": true})
}

// ResolveAction handles interactive write-operation confirmation & `assistant_ask_user` replies (`POST /api/v1/sessions/:id/actions/:action_id/resolve`).
func (h *Handler) ResolveAction(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	p, _ := middleware.GetPrincipal(c)
	sessID := c.Param("id")
	actionID := c.Param("action_id")

	var req struct {
		Kind      string            `json:"kind"`      // confirm | ask
		Decision  string            `json:"decision"`  // approved | rejected
		Remember  bool              `json:"remember"`  // session-scoped grant
		Note      string            `json:"note"`      // user rejection guidance
		Cancelled bool              `json:"cancelled"` // ask skipped
		Answers   map[string]string `json:"answers"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}

	if req.Kind == "ask" || strings.HasPrefix(actionID, "ask_") {
		if err := h.tools.ResolveAsk(tid, p.UserID, actionID, toolhub.AskDecision{
			Cancelled: req.Cancelled,
			Answers:   req.Answers,
		}); err != nil {
			response.Fail(c, err)
			return
		}
		response.OK(c, gin.H{"resolved": true})
		return
	}

	if err := h.tools.ResolveConfirm(c.Request.Context(), tid, p.UserID, sessID, actionID, toolhub.ConfirmDecision{
		Approved: req.Decision == "approved",
		Remember: req.Remember,
		Note:     req.Note,
	}); err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, gin.H{"resolved": true})
}

// StreamResponses streams OpenAI Responses SSE frames with write-deadline clearance & 15s keep-alive heartbeats.
func (h *Handler) StreamResponses(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	p, _ := middleware.GetPrincipal(c)

	var req struct {
		SessionID     string           `json:"session_id"`
		ProjectID     string           `json:"project_id"`
		ModelCode     string           `json:"model"`
		Prompt        string           `json:"input"`
		Locale        string           `json:"locale"`
		PermMode      string           `json:"perm_mode"`
		MaxTokens     int              `json:"max_output_tokens"`
		BoundLocalDir any              `json:"bound_local_dir"`
		Attachments   []TurnAttachment `json:"attachments"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || (strings.TrimSpace(req.Prompt) == "" && len(req.Attachments) == 0) {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "请输入对话指令或上传附件", nil))
		return
	}

	traceID := c.GetHeader("X-Request-Id")
	if traceID == "" {
		traceID = "trc_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:12]
	}

	clientKind := "web"
	if cl, ok := middleware.GetSessionClaims(c); ok && strings.TrimSpace(cl.Channel) != "" {
		clientKind = strings.TrimSpace(cl.Channel)
	}

	streamSess, err := h.svc.StartStreamTurn(c.Request.Context(), StreamTurnRequest{
		TraceID:       traceID,
		TenantID:      tid,
		ClientKind:    clientKind,
		Principal:     p,
		SessionID:     req.SessionID,
		ProjectID:     req.ProjectID,
		ModelCode:     req.ModelCode,
		Prompt:        req.Prompt,
		Locale:        req.Locale,
		PermMode:      req.PermMode,
		MaxTokens:     req.MaxTokens,
		BoundLocalDir: req.BoundLocalDir,
		Attachments:   req.Attachments,
	})
	if err != nil {
		response.Fail(c, err)
		return
	}
	defer streamSess.Cancel()

	writer := c.Writer
	writer.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	writer.Header().Set("Cache-Control", "no-cache")
	writer.Header().Set("Connection", "keep-alive")
	writer.Header().Set("X-Accel-Buffering", "no")
	writer.WriteHeader(http.StatusOK)

	// Clear server-level write deadline so multi-step ReAct + 180s human confirmation never get severed!
	_ = http.NewResponseController(writer).SetWriteDeadline(time.Time{})
	flusher, ok := writer.(http.Flusher)
	if !ok {
		streamSess.Cancel()
		return
	}
	flusher.Flush()

	heartbeat := time.NewTicker(15 * time.Second)
	defer heartbeat.Stop()

	for {
		select {
		case frame, open := <-streamSess.Events:
			if !open {
				return
			}
			raw, err := json.Marshal(frame)
			if err != nil {
				continue
			}
			if _, wErr := fmt.Fprintf(writer, "data: %s\n\n", raw); wErr != nil {
				streamSess.Cancel()
				return
			}
			flusher.Flush()
		case <-heartbeat.C:
			if _, wErr := fmt.Fprint(writer, ": heartbeat\n\n"); wErr != nil {
				streamSess.Cancel()
				return
			}
			flusher.Flush()
		case <-c.Request.Context().Done():
			streamSess.Cancel()
			return
		}
	}
}
