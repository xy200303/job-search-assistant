package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	agentcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/contract"
	filecontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/file/contract"
	toolcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub/contract"
	"github.com/google/uuid"
)

var _ agentcontract.AutomationRunner = (*Service)(nil)

var unsafeFilenameChars = regexp.MustCompile(`[\\/:*?"<>|\r\n\t]+`)

// RunAutomatedTurn executes a non-interactive background turn (Scheduler / Proactive Event)
// using the single Eino ADK cloud engine, anti-overdraft billing, and optional Dossier archiving.
func (s *Service) RunAutomatedTurn(ctx context.Context, in agentcontract.AutomatedTurnInput) (*agentcontract.AutomatedTurnResult, error) {
	if strings.TrimSpace(in.TenantID) == "" {
		return nil, fmt.Errorf("missing tenant_id")
	}
	userID := strings.TrimSpace(in.UserID)
	if userID == "" {
		userID = s.store.ResolveTenantAutomationUser(ctx, in.TenantID)
	}
	if userID == "" {
		return nil, fmt.Errorf("当前租户无可用激活账号执行自动化研判")
	}

	traceID := strings.TrimSpace(in.TraceID)
	if traceID == "" {
		traceID = "trc_auto_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:12]
	}

	sessID, err := s.store.CreateAutomatedSession(ctx, in.TenantID, userID, in.ProjectID, in.SourceKind, in.Title)
	if err != nil {
		return nil, err
	}

	principal := &middleware.Principal{
		UserID:   userID,
		TenantID: in.TenantID,
		Permissions: map[string]struct{}{
			"workspace.chat.invoke":    {},
			"workspace.connector.read": {},
			"workspace.dossier.read":   {},
			"workspace.project.read":   {},
		},
	}

	turnCtx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()

	clientKind := strings.TrimSpace(in.SourceKind)
	if clientKind == "" {
		clientKind = "scheduler"
	}

	turnSess, err := s.StartStreamTurn(turnCtx, StreamTurnRequest{
		TraceID:    traceID,
		TenantID:   in.TenantID,
		ClientKind: clientKind,
		Principal:  principal,
		SessionID: sessID,
		ProjectID: in.ProjectID,
		Prompt:    in.Prompt,
		Locale:    "zh-CN",
		PermMode:  "readonly",
		MaxTokens: 2048,
	})
	if err != nil {
		return nil, err
	}

	var (
		replyBuf         strings.Builder
		deliveredFileIDs []string
		finalStatus      = "completed"
	)
	for frame := range turnSess.Events {
		switch frame.Type {
		case "response.output_text.delta":
			replyBuf.WriteString(frame.Delta)
		case "response.file_delivery.added", "response.deliverable.ready":
			if d, ok := frame.Deliverable.(toolcontract.DeliverableNotice); ok && d.FileID != "" {
				deliveredFileIDs = append(deliveredFileIDs, d.FileID)
			}
		case "response.completed":
			var meta struct {
				Status string `json:"status"`
			}
			if json.Unmarshal([]byte(frame.Delta), &meta) == nil && meta.Status != "" {
				finalStatus = meta.Status
			}
		}
	}

	replyText := strings.TrimSpace(replyBuf.String())
	var dossierIDs []string
	if in.SaveToDossier && s.files != nil && finalStatus == "completed" {
		for _, fid := range deliveredFileIDs {
			arch, aErr := s.files.ArchiveToDossier(ctx, filecontract.ArchiveDossierInput{
				TenantID:  in.TenantID,
				UserID:    userID,
				ProjectID: in.ProjectID,
				SessionID: sessID,
				FileID:    fid,
			})
			if aErr == nil && arch != nil && arch.ID != "" {
				dossierIDs = append(dossierIDs, arch.ID)
			}
		}
		// If the model produced a Markdown report without calling `assistant_send_file`, archive the report as `.md`
		if len(dossierIDs) == 0 && replyText != "" {
			cleanBase := strings.TrimSpace(unsafeFilenameChars.ReplaceAllString(in.Title, "_"))
			if cleanBase == "" {
				cleanBase = "自动化简报"
			}
			cleanBase = truncateRunes(cleanBase, 32)
			fname := fmt.Sprintf("%s_%s.md", cleanBase, time.Now().Format("20060102_1504"))
			saved, sErr := s.files.SaveFile(ctx, filecontract.SaveInput{
				TenantID:         in.TenantID,
				UserID:           userID,
				ProjectID:        in.ProjectID,
				SessionID:        sessID,
				Scene:            "dossier",
				SourceKind:       in.SourceKind,
				FileName:         fname,
				MimeType:         "text/markdown; charset=utf-8",
				Data:             []byte(replyText),
				PromoteToDossier: true,
			})
			if sErr == nil && saved != nil && saved.DossierID != "" {
				dossierIDs = append(dossierIDs, saved.DossierID)
			}
		}
	}

	if dossierIDs == nil {
		dossierIDs = []string{}
	}
	return &agentcontract.AutomatedTurnResult{
		SessionID:    sessID,
		Status:       finalStatus,
		ReplyText:    replyText,
		ReplySummary: truncateRunes(strings.ReplaceAll(replyText, "\n", " "), 180),
		DossierIDs:   dossierIDs,
	}, nil
}
