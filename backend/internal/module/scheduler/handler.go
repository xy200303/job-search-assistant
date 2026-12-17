package scheduler

import (
	"net/http"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type Handler struct {
	store  *database.Store
	svc    *Service
	access *middleware.Access
}

func NewHandler(store *database.Store, svc *Service, access *middleware.Access) *Handler {
	return &Handler{store: store, svc: svc, access: access}
}

func (h *Handler) ListTasks(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	p, _ := middleware.GetPrincipal(c)
	type taskDTO struct {
		ID            string `json:"id" gorm:"column:id"`
		Name          string `json:"name" gorm:"column:name"`
		CronExpr      string `json:"cron_expr" gorm:"column:cron_expr"`
		Prompt        string `json:"prompt" gorm:"column:prompt"`
		DeliverWechat bool   `json:"deliver_wechat" gorm:"column:deliver_wechat"`
		SaveDossier   bool   `json:"save_dossier" gorm:"column:save_dossier"`
		Enabled       bool   `json:"enabled" gorm:"column:enabled"`
		LastRun       string `json:"last_run" gorm:"column:last_run"`
		NextRun       string `json:"next_run" gorm:"column:next_run"`
	}
	var list []taskDTO
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT id::text AS id, name, cron_expr, prompt,
		       deliver_to_wechat AS deliver_wechat, save_to_dossier AS save_dossier, enabled,
		       COALESCE(to_char(last_run_at, 'YYYY-MM-DD HH24:MI'), '') AS last_run,
		       COALESCE(to_char(next_run_at, 'YYYY-MM-DD HH24:MI'), '-') AS next_run
		FROM scheduled_tasks
		WHERE tenant_id = ? AND (user_id = ? OR ?)
		ORDER BY created_at DESC
	`, tid, p.UserID, p.IsSuperAdmin).Scan(&list).Error
	if list == nil {
		list = []taskDTO{}
	}
	response.OK(c, list)
}

func (h *Handler) CreateTask(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	p, _ := middleware.GetPrincipal(c)
	var req struct {
		Name          string `json:"name" binding:"required"`
		CronExpr      string `json:"cron_expr" binding:"required"`
		Timezone      string `json:"timezone"`
		Prompt        string `json:"prompt" binding:"required"`
		DeliverWechat bool   `json:"deliver_wechat"`
		SaveDossier   bool   `json:"save_dossier"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	tz := strings.TrimSpace(req.Timezone)
	if tz == "" {
		tz = "Asia/Shanghai"
	}
	nextRun, cErr := NextRunAfter(req.CronExpr, tz, time.Now())
	if cErr != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.cron.invalid", cErr.Error(), nil))
		return
	}

	id := uuid.NewString()
	if err := h.store.DB.WithContext(c.Request.Context()).Exec(`
		INSERT INTO scheduled_tasks (id, tenant_id, user_id, name, cron_expr, timezone, prompt, deliver_to_wechat, save_to_dossier, enabled, next_run_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE, ?)
	`, id, tid, p.UserID, strings.TrimSpace(req.Name), strings.TrimSpace(req.CronExpr), tz, strings.TrimSpace(req.Prompt), req.DeliverWechat, req.SaveDossier, nextRun).Error; err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, gin.H{"id": id, "next_run": nextRun.Format("2006-01-02 15:04")})
}

func (h *Handler) ToggleTask(c *gin.Context) {
	taskID := strings.TrimSpace(c.Param("id"))
	var meta struct {
		TenantID string `gorm:"column:tenant_id"`
		CronExpr string `gorm:"column:cron_expr"`
		Timezone string `gorm:"column:timezone"`
	}
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT tenant_id::text AS tenant_id, cron_expr, timezone FROM scheduled_tasks WHERE id = ?
	`, taskID).Scan(&meta).Error
	if err := h.access.CheckRow(c, meta.TenantID); err != nil {
		response.Fail(c, err)
		return
	}
	var req struct {
		Enabled bool `json:"enabled"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", err.Error(), nil))
		return
	}
	var nextRunStr string
	if req.Enabled {
		nextRun, cErr := NextRunAfter(meta.CronExpr, meta.Timezone, time.Now())
		if cErr != nil {
			nextRun = time.Now().Add(24 * time.Hour)
		}
		nextRunStr = nextRun.Format("2006-01-02 15:04")
		_ = h.store.DB.WithContext(c.Request.Context()).Exec(`
			UPDATE scheduled_tasks SET enabled = TRUE, next_run_at = ? WHERE id = ?
		`, nextRun, taskID).Error
	} else {
		_ = h.store.DB.WithContext(c.Request.Context()).Exec(`
			UPDATE scheduled_tasks SET enabled = FALSE WHERE id = ?
		`, taskID).Error
	}
	response.OK(c, gin.H{"enabled": req.Enabled, "next_run": nextRunStr})
}

func (h *Handler) DeleteTask(c *gin.Context) {
	taskID := strings.TrimSpace(c.Param("id"))
	var rowTenant string
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`SELECT tenant_id::text FROM scheduled_tasks WHERE id = ?`, taskID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	_ = h.store.DB.WithContext(c.Request.Context()).Exec(`DELETE FROM scheduled_tasks WHERE id = ? AND tenant_id = ?`, taskID, rowTenant).Error
	response.OK(c, gin.H{"deleted": true})
}

func (h *Handler) RunTaskNow(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	taskID := strings.TrimSpace(c.Param("id"))
	var rowTenant string
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`SELECT tenant_id::text FROM scheduled_tasks WHERE id = ?`, taskID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	if h.svc == nil {
		response.Fail(c, errs.New(http.StatusServiceUnavailable, 50301, "err.unavailable", "定时调度引擎未就绪", nil))
		return
	}
	runDTO, rErr := h.svc.ExecuteTask(c.Request.Context(), tid, taskID)
	if rErr != nil {
		response.Fail(c, rErr)
		return
	}
	response.OK(c, runDTO)
}

func (h *Handler) ListTaskRuns(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	taskID := strings.TrimSpace(c.Param("id"))
	var rowTenant string
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`SELECT tenant_id::text FROM scheduled_tasks WHERE id = ?`, taskID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	if h.svc == nil {
		response.OK(c, []TaskRunDTO{})
		return
	}
	runs, _ := h.svc.ListRuns(c.Request.Context(), tid, taskID)
	response.OK(c, runs)
}
