package scheduler

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	agentcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/contract"
	assistantcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/assistant/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/async"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/metrics"
	"github.com/google/uuid"
)

type TaskRunDTO struct {
	ID              string   `json:"id"`
	TaskID          string   `json:"task_id"`
	SessionID       *string  `json:"session_id,omitempty"`
	Status          string   `json:"status"`
	SummaryText     string   `json:"summary_text"`
	DeliveredWechat bool     `json:"delivered_wechat"`
	DossierFileIDs  []string `json:"dossier_file_ids"`
	ErrorMessage    string   `json:"error_message,omitempty"`
	StartedAt       string   `json:"started_at"`
	FinishedAt      string   `json:"finished_at,omitempty"`
	DurationSec     int      `json:"duration_sec"`
}

type Service struct {
	store     *database.Store
	runner    agentcontract.AutomationRunner
	assistant assistantcontract.Service
	startOnce sync.Once
}

func NewService(
	store *database.Store,
	runner agentcontract.AutomationRunner,
	assistant assistantcontract.Service,
) *Service {
	return &Service{
		store:     store,
		runner:    runner,
		assistant: assistant,
	}
}

// Start launches the background Cron scheduler loop (safe to call once on server boot).
func (s *Service) Start(ctx context.Context) {
	if s == nil || s.store == nil || s.store.DB == nil {
		return
	}
	s.startOnce.Do(func() {
		async.Go(ctx, "scheduler.cronLoop", func(loopCtx context.Context) {
			// Normalize any NULL `next_run_at` on enabled tasks at startup
			s.backfillNextRun(loopCtx)

			ticker := time.NewTicker(30 * time.Second)
			defer ticker.Stop()
			for {
				select {
				case <-loopCtx.Done():
					return
				case <-ticker.C:
					s.pollAndDispatchDueTasks(loopCtx)
				}
			}
		})
	})
}

func (s *Service) backfillNextRun(ctx context.Context) {
	type row struct {
		ID       string `gorm:"column:id"`
		CronExpr string `gorm:"column:cron_expr"`
		Timezone string `gorm:"column:timezone"`
	}
	var rows []row
	_ = s.store.DB.WithContext(ctx).Raw(`
		SELECT id::text AS id, cron_expr, timezone
		FROM scheduled_tasks
		WHERE enabled = TRUE AND next_run_at IS NULL
		LIMIT 50
	`, ).Scan(&rows).Error
	now := time.Now()
	for _, r := range rows {
		if next, err := NextRunAfter(r.CronExpr, r.Timezone, now); err == nil {
			_ = s.store.DB.WithContext(ctx).Exec(`
				UPDATE scheduled_tasks SET next_run_at = ? WHERE id = ?
			`, next, r.ID).Error
		}
	}
}

func (s *Service) pollAndDispatchDueTasks(ctx context.Context) {
	type dueRow struct {
		ID       string `gorm:"column:id"`
		TenantID string `gorm:"column:tenant_id"`
		CronExpr string `gorm:"column:cron_expr"`
		Timezone string `gorm:"column:timezone"`
	}
	var due []dueRow
	_ = s.store.DB.WithContext(ctx).Raw(`
		SELECT id::text AS id, tenant_id::text AS tenant_id, cron_expr, timezone
		FROM scheduled_tasks
		WHERE enabled = TRUE AND next_run_at IS NOT NULL AND next_run_at <= NOW()
		ORDER BY next_run_at ASC
		LIMIT 5
	`).Scan(&due).Error

	now := time.Now()
	for _, item := range due {
		next, err := NextRunAfter(item.CronExpr, item.Timezone, now)
		if err != nil {
			next = now.Add(24 * time.Hour)
		}
		res := s.store.DB.WithContext(ctx).Exec(`
			UPDATE scheduled_tasks
			SET next_run_at = ?
			WHERE id = ? AND enabled = TRUE AND next_run_at <= NOW()
		`, next, item.ID)
		if res.Error != nil || res.RowsAffected == 0 {
			continue
		}
		taskID := item.ID
		tenantID := item.TenantID
		async.Go(ctx, "scheduler.execDueTask", func(runCtx context.Context) {
			if _, execErr := s.ExecuteTask(runCtx, tenantID, taskID); execErr != nil {
				slog.Warn("scheduled task execution failed",
					slog.String("task_id", taskID),
					slog.String("error", execErr.Error()),
				)
			}
		})
	}
}

// ExecuteTask runs a scheduled task immediately (used by both Cron ticker and manual `POST .../run`).
func (s *Service) ExecuteTask(ctx context.Context, tenantID, taskID string) (*TaskRunDTO, error) {
	if s.store == nil || s.store.DB == nil {
		return nil, fmt.Errorf("database unavailable")
	}
	type taskRow struct {
		ID            string  `gorm:"column:id"`
		TenantID      string  `gorm:"column:tenant_id"`
		UserID        string  `gorm:"column:user_id"`
		ProjectID     *string `gorm:"column:project_id"`
		Name          string  `gorm:"column:name"`
		CronExpr      string  `gorm:"column:cron_expr"`
		Timezone      string  `gorm:"column:timezone"`
		Prompt        string  `gorm:"column:prompt"`
		DeliverWechat bool    `gorm:"column:deliver_to_wechat"`
		SaveDossier   bool    `gorm:"column:save_to_dossier"`
	}
	var task taskRow
	db := s.store.DB.WithContext(ctx)
	_ = db.Raw(`
		SELECT id::text AS id, tenant_id::text AS tenant_id, user_id::text AS user_id,
		       project_id::text AS project_id, name, cron_expr, timezone, prompt,
		       deliver_to_wechat, save_to_dossier
		FROM scheduled_tasks
		WHERE id = ? AND tenant_id = ?
		LIMIT 1
	`, taskID, tenantID).Scan(&task).Error
	if task.ID == "" {
		return nil, errs.New(http.StatusNotFound, 40401, "err.not_found", "定时任务不存在", nil)
	}
	if s.runner == nil {
		return nil, errs.New(http.StatusServiceUnavailable, 50301, "err.unavailable", "智能体调度执行引擎未就绪", nil)
	}

	runID := uuid.NewString()
	startedAt := time.Now()
	_ = db.Exec(`
		INSERT INTO scheduled_task_runs (id, tenant_id, task_id, status, started_at)
		VALUES (?, ?, ?, 'running', ?)
	`, runID, task.TenantID, task.ID, startedAt).Error
	_ = db.Exec(`
		UPDATE scheduled_tasks SET last_run_at = ? WHERE id = ? AND tenant_id = ?
	`, startedAt, task.ID, task.TenantID).Error

	projID := ""
	if task.ProjectID != nil {
		projID = *task.ProjectID
	}

	turnRes, turnErr := s.runner.RunAutomatedTurn(ctx, agentcontract.AutomatedTurnInput{
		TenantID:      task.TenantID,
		UserID:        task.UserID,
		ProjectID:     projID,
		SourceKind:    "scheduler",
		Title:         "[定时] " + task.Name,
		Prompt:        task.Prompt,
		SaveToDossier: task.SaveDossier,
	})

	finishedAt := time.Now()
	status := "succeeded"
	var sessIDPtr *string
	var summaryText, errMsg string
	dossierIDs := []string{}
	deliveredWX := false

	if turnErr != nil {
		status = "failed"
		errMsg = turnErr.Error()
	} else if turnRes != nil {
		if turnRes.SessionID != "" {
			sid := turnRes.SessionID
			sessIDPtr = &sid
		}
		summaryText = turnRes.ReplySummary
		dossierIDs = turnRes.DossierIDs
		if turnRes.Status == "failed" {
			status = "failed"
			if errMsg == "" {
				errMsg = summaryText
			}
		} else if task.DeliverWechat && s.assistant != nil && strings.TrimSpace(turnRes.ReplyText) != "" {
			pushed, _ := s.assistant.Notify(ctx, assistantcontract.NotifyInput{
				TenantID:     task.TenantID,
				UserID:       task.UserID,
				Title:        "定时任务简报 · " + task.Name,
				Tag:          "定时任务",
				Category:     "report",
				MarkdownBody: turnRes.ReplyText,
			})
			deliveredWX = pushed > 0
		}
	}

	saveDB := s.store.DB.WithContext(context.WithoutCancel(ctx))
	metrics.Default.IncSchedulerRun(status == "succeeded")
	_ = saveDB.Exec(`
		UPDATE scheduled_task_runs
		SET session_id = NULLIF(?, '')::uuid,
		    status = ?,
		    summary_text = ?,
		    delivered_wechat = ?,
		    dossier_file_ids = ?::uuid[],
		    error_message = NULLIF(?, ''),
		    finished_at = ?
		WHERE id = ? AND tenant_id = ?
	`, derefStr(sessIDPtr), status, summaryText, deliveredWX, formatPGUUIDArray(dossierIDs), errMsg, finishedAt, runID, task.TenantID).Error

	return &TaskRunDTO{
		ID:              runID,
		TaskID:          task.ID,
		SessionID:       sessIDPtr,
		Status:          status,
		SummaryText:     summaryText,
		DeliveredWechat: deliveredWX,
		DossierFileIDs:  dossierIDs,
		ErrorMessage:    errMsg,
		StartedAt:       startedAt.Format("2006-01-02 15:04:05"),
		FinishedAt:      finishedAt.Format("2006-01-02 15:04:05"),
		DurationSec:     max(1, int(finishedAt.Sub(startedAt).Seconds())),
	}, nil
}

func (s *Service) ListRuns(ctx context.Context, tenantID, taskID string) ([]TaskRunDTO, error) {
	if s.store == nil || s.store.DB == nil {
		return []TaskRunDTO{}, nil
	}
	type runRow struct {
		ID              string     `gorm:"column:id"`
		TaskID          string     `gorm:"column:task_id"`
		SessionID       *string    `gorm:"column:session_id"`
		Status          string     `gorm:"column:status"`
		SummaryText     string     `gorm:"column:summary_text"`
		DeliveredWechat bool       `gorm:"column:delivered_wechat"`
		DossierRaw      string     `gorm:"column:dossier_raw"`
		ErrorMessage    *string    `gorm:"column:error_message"`
		StartedAt       time.Time  `gorm:"column:started_at"`
		FinishedAt      *time.Time `gorm:"column:finished_at"`
	}
	var rows []runRow
	_ = s.store.DB.WithContext(ctx).Raw(`
		SELECT id::text AS id, task_id::text AS task_id, session_id::text AS session_id,
		       status, COALESCE(summary_text, '') AS summary_text, delivered_wechat,
		       COALESCE(array_to_json(dossier_file_ids)::text, '[]') AS dossier_raw,
		       error_message, started_at, finished_at
		FROM scheduled_task_runs
		WHERE tenant_id = ? AND task_id = ?
		ORDER BY started_at DESC
		LIMIT 30
	`, tenantID, taskID).Scan(&rows).Error

	out := make([]TaskRunDTO, 0, len(rows))
	for _, r := range rows {
		var dids []string
		_ = json.Unmarshal([]byte(r.DossierRaw), &dids)
		if dids == nil {
			dids = []string{}
		}
		var finStr string
		durSec := 0
		if r.FinishedAt != nil {
			finStr = r.FinishedAt.Format("2006-01-02 15:04:05")
			durSec = max(1, int(r.FinishedAt.Sub(r.StartedAt).Seconds()))
		}
		out = append(out, TaskRunDTO{
			ID:              r.ID,
			TaskID:          r.TaskID,
			SessionID:       r.SessionID,
			Status:          r.Status,
			SummaryText:     r.SummaryText,
			DeliveredWechat: r.DeliveredWechat,
			DossierFileIDs:  dids,
			ErrorMessage:    derefStr(r.ErrorMessage),
			StartedAt:       r.StartedAt.Format("2006-01-02 15:04:05"),
			FinishedAt:      finStr,
			DurationSec:     durSec,
		})
	}
	return out, nil
}

func formatPGUUIDArray(ids []string) string {
	if len(ids) == 0 {
		return "{}"
	}
	clean := make([]string, 0, len(ids))
	for _, id := range ids {
		if _, err := uuid.Parse(strings.TrimSpace(id)); err == nil {
			clean = append(clean, strings.TrimSpace(id))
		}
	}
	return "{" + strings.Join(clean, ",") + "}"
}

func derefStr(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}
