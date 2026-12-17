package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/engine"
	toolcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/filelink"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sse"
	"github.com/google/uuid"
)

// PersistedToolStep is stored inside `agent_messages.items_json` (`type = "thought_steps"`).
type PersistedToolStep struct {
	ID            string                   `json:"id"`
	Source        string                   `json:"source"`
	ToolName      string                   `json:"toolName"`
	Title         string                   `json:"title"`
	Args          string                   `json:"args,omitempty"`
	Detail        string                   `json:"detail"`
	DurationMs    int64                    `json:"durationMs"`
	Failed        bool                     `json:"failed,omitempty"`
	ProducedFiles []sse.ClientProducedFile `json:"producedFiles,omitempty"`
}

// TurnAttachment represents a user-uploaded workspace file attached to a message.
// Note: `SignedURL` is omitted from DB JSON (`json:"signed_url,omitempty"` cleared before insert)
// and dynamically minted via `filelink.Signer` on read.
type TurnAttachment struct {
	FileID    string `json:"file_id,omitempty"`
	Path      string `json:"path,omitempty"`
	Name      string `json:"name"`
	Ext       string `json:"ext"`
	MimeType  string `json:"mime_type,omitempty"`
	SizeBytes int64  `json:"size_bytes"`
	SizeLabel string `json:"size_label"`
	SignedURL string `json:"signed_url,omitempty"`
}

// Store encapsulates PostgreSQL persistence for projects, sessions, and messages (Repository layer).
type Store struct {
	db       *database.Store
	fileLink *filelink.Signer
}

func NewStore(db *database.Store, fl *filelink.Signer) *Store {
	return &Store{db: db, fileLink: fl}
}

type ProjectRow struct {
	ID             string  `json:"id" gorm:"column:id"`
	Name           string  `json:"name" gorm:"column:name"`
	Description    string  `json:"description" gorm:"column:description"`
	LocalMountPath *string `json:"local_mount_path" gorm:"column:local_mount_path"`
	UpdatedAt      string  `json:"updated_at" gorm:"column:updated_at"`
}

func (s *Store) ListProjects(ctx context.Context, tenantID, userID string, isSuperAdmin bool) []ProjectRow {
	var list []ProjectRow
	_ = s.db.DB.WithContext(ctx).Raw(`
		SELECT id::text AS id, name, COALESCE(description, '') AS description,
		       local_mount_path, to_char(updated_at, 'MM-DD HH24:MI') AS updated_at
		FROM projects
		WHERE tenant_id = ? AND (user_id = ? OR ?)
		ORDER BY updated_at DESC
	`, tenantID, userID, isSuperAdmin).Scan(&list).Error
	if list == nil {
		list = []ProjectRow{}
	}
	return list
}

func (s *Store) CreateProject(ctx context.Context, tenantID, userID, name, desc, mount string) (string, error) {
	id := uuid.NewString()
	err := s.db.DB.WithContext(ctx).Exec(`
		INSERT INTO projects (id, tenant_id, user_id, name, description, local_mount_path)
		VALUES (?, ?, ?, ?, ?, NULLIF(?, ''))
	`, id, tenantID, userID, strings.TrimSpace(name), strings.TrimSpace(desc), strings.TrimSpace(mount)).Error
	return id, err
}

func (s *Store) ProjectTenant(ctx context.Context, projID, userID string, isSuperAdmin bool) string {
	var rowTenant string
	_ = s.db.DB.WithContext(ctx).Raw(`
		SELECT tenant_id::text FROM projects WHERE id = ? AND (user_id = ? OR ?)
	`, projID, userID, isSuperAdmin).Scan(&rowTenant).Error
	return rowTenant
}

func (s *Store) UpdateProject(ctx context.Context, projID, name, mount string) error {
	return s.db.DB.WithContext(ctx).Exec(`
		UPDATE projects SET name = ?, local_mount_path = NULLIF(?, ''), updated_at = NOW() WHERE id = ?
	`, strings.TrimSpace(name), strings.TrimSpace(mount), projID).Error
}

func (s *Store) SessionTenant(ctx context.Context, sessID, userID string, isSuperAdmin bool) string {
	var rowTenant string
	_ = s.db.DB.WithContext(ctx).Raw(`
		SELECT tenant_id::text FROM agent_sessions WHERE id = ? AND (user_id = ? OR ?)
	`, sessID, userID, isSuperAdmin).Scan(&rowTenant).Error
	return rowTenant
}

func (s *Store) PatchSession(ctx context.Context, sessID string, title *string, pinned *bool, updateBound bool, boundDir any) {
	db := s.db.DB.WithContext(ctx)
	if title != nil {
		_ = db.Exec(`UPDATE agent_sessions SET title = ? WHERE id = ?`, strings.TrimSpace(*title), sessID).Error
	}
	if pinned != nil {
		_ = db.Exec(`UPDATE agent_sessions SET pinned = ? WHERE id = ?`, *pinned, sessID).Error
	}
	if updateBound {
		if boundDir == nil {
			_ = db.Exec(`UPDATE agent_sessions SET bound_local_dir_json = NULL WHERE id = ?`, sessID).Error
		} else {
			b, _ := json.Marshal(boundDir)
			_ = db.Exec(`UPDATE agent_sessions SET bound_local_dir_json = ?::jsonb WHERE id = ?`, string(b), sessID).Error
		}
	}
}

func (s *Store) DeleteSession(ctx context.Context, sessID string) error {
	db := s.db.DB.WithContext(ctx)
	_ = db.Exec(`DELETE FROM agent_messages WHERE session_id = ?`, sessID).Error
	return db.Exec(`DELETE FROM agent_sessions WHERE id = ?`, sessID).Error
}

// ResolveTenantAutomationUser picks the primary active user in a tenant when a system-level event triggers triage.
func (s *Store) ResolveTenantAutomationUser(ctx context.Context, tenantID string) string {
	if s == nil || s.db == nil || s.db.DB == nil {
		return ""
	}
	var uid string
	_ = s.db.DB.WithContext(ctx).Raw(`
		SELECT id::text FROM users
		WHERE tenant_id = ? AND status = 'active'
		ORDER BY created_at ASC LIMIT 1
	`, tenantID).Scan(&uid).Error
	return uid
}

// CreateAutomatedSession pre-creates an `agent_sessions` row tagged with `source_kind` ('scheduler' | 'event').
func (s *Store) CreateAutomatedSession(ctx context.Context, tenantID, userID, projectID, sourceKind, title string) (string, error) {
	sessID := uuid.NewString()
	kind := strings.TrimSpace(sourceKind)
	if kind == "" {
		kind = "scheduler"
	}
	cleanTitle := truncateRunes(strings.TrimSpace(title), 42)
	if cleanTitle == "" {
		cleanTitle = "自动化研判任务"
	}
	cleanProj := strings.TrimSpace(projectID)
	if cleanProj == "__default__" {
		cleanProj = ""
	}
	err := s.db.DB.WithContext(ctx).Exec(`
		INSERT INTO agent_sessions (id, tenant_id, user_id, project_id, title, source_kind)
		VALUES (?, ?, ?, NULLIF(?, '')::uuid, ?, ?)
	`, sessID, tenantID, userID, cleanProj, cleanTitle, kind).Error
	return sessID, err
}

func (s *Store) hydrateSignedFileItems(
	tenantID, sessOwnerUserID string,
	archivedByFileID map[string]string,
	items []map[string]any,
	now time.Time,
) {
	if s.fileLink == nil {
		return
	}
	for _, it := range items {
		t, _ := it["type"].(string)
		switch t {
		case "attachments":
			rawFiles, ok := it["files"].([]any)
			if !ok {
				continue
			}
			for _, rf := range rawFiles {
				fm, ok := rf.(map[string]any)
				if !ok {
					continue
				}
				if fid, _ := fm["file_id"].(string); fid != "" {
					fm["signed_url"] = s.fileLink.SignedAt(fid, now)
				} else if p, _ := fm["path"].(string); p != "" && sessOwnerUserID != "" {
					fm["signed_url"] = s.fileLink.SignedSandboxAt(tenantID, sessOwnerUserID, p, now)
				}
			}

		case "deliverables":
			rawFiles, ok := it["files"].([]any)
			if !ok {
				continue
			}
			for _, rf := range rawFiles {
				fm, ok := rf.(map[string]any)
				if !ok {
					continue
				}
				if fid, _ := fm["file_id"].(string); fid != "" {
					fm["signed_url"] = s.fileLink.SignedAt(fid, now)
					if did := archivedByFileID[fid]; did != "" {
						fm["dossier_id"] = did
					}
				}
			}

		case "thought_steps":
			rawSteps, ok := it["steps"].([]any)
			if !ok || sessOwnerUserID == "" {
				continue
			}
			for _, rs := range rawSteps {
				sm, ok := rs.(map[string]any)
				if !ok {
					continue
				}
				s.signStepProducedFiles(tenantID, sessOwnerUserID, sm, now)
			}

		case "tool_step":
			if sessOwnerUserID == "" {
				continue
			}
			if sm, ok := it["step"].(map[string]any); ok {
				s.signStepProducedFiles(tenantID, sessOwnerUserID, sm, now)
			}
		}
	}
}

func (s *Store) signStepProducedFiles(tenantID, sessOwnerUserID string, sm map[string]any, now time.Time) {
	rawProduced, ok := sm["producedFiles"].([]any)
	if !ok {
		return
	}
	for _, rp := range rawProduced {
		pm, ok := rp.(map[string]any)
		if !ok {
			continue
		}
		if p, _ := pm["path"].(string); p != "" {
			pm["signed_url"] = s.fileLink.SignedSandboxAt(tenantID, sessOwnerUserID, p, now)
		}
	}
}

func (s *Store) ListSessionsWithMessages(ctx context.Context, tenantID, userID string, isSuperAdmin bool) []map[string]any {
	type sessRow struct {
		ID            string  `gorm:"column:id"`
		OwnerUserID   string  `gorm:"column:owner_user_id"`
		ProjectID     *string `gorm:"column:project_id"`
		Title         string  `gorm:"column:title"`
		Pinned        bool    `gorm:"column:pinned"`
		SourceKind    string  `gorm:"column:source_kind"`
		BoundLocalRaw string  `gorm:"column:bound_local_raw"`
		PendingRaw    string  `gorm:"column:pending_raw"`
		UpdatedAt     string  `gorm:"column:updated_at"`
	}
	var rows []sessRow
	_ = s.db.DB.WithContext(ctx).Raw(`
		SELECT id::text AS id, user_id::text AS owner_user_id, project_id::text AS project_id, title, pinned, source_kind,
		       COALESCE(bound_local_dir_json::text, '') AS bound_local_raw,
		       COALESCE(pending_queue_json::text, '[]') AS pending_raw,
		       to_char(last_message_at, 'MM-DD HH24:MI') AS updated_at
		FROM agent_sessions
		WHERE tenant_id = ? AND (user_id = ? OR ?)
		ORDER BY pinned DESC, last_message_at DESC
		LIMIT 100
	`, tenantID, userID, isSuperAdmin).Scan(&rows).Error

	now := time.Now()
	msgMap := make(map[string][]map[string]any)
	if len(rows) > 0 {
		ids := make([]string, 0, len(rows))
		ownerBySession := make(map[string]string, len(rows))
		for _, r := range rows {
			ids = append(ids, r.ID)
			ownerBySession[r.ID] = r.OwnerUserID
		}

		archivedByFileID := make(map[string]string)
		type archRow struct {
			FileID    string `gorm:"column:file_id"`
			DossierID string `gorm:"column:dossier_id"`
		}
		var archRows []archRow
		_ = s.db.DB.WithContext(ctx).Raw(`
			SELECT file_id::text AS file_id, id::text AS dossier_id
			FROM dossier_files
			WHERE tenant_id = ? AND file_id IS NOT NULL
		`, tenantID).Scan(&archRows).Error
		for _, ar := range archRows {
			archivedByFileID[ar.FileID] = ar.DossierID
		}

		type mRow struct {
			ID        string `gorm:"column:id"`
			SessionID string `gorm:"column:session_id"`
			Role      string `gorm:"column:role"`
			ItemsRaw  string `gorm:"column:items_raw"`
			UsageRaw  string `gorm:"column:usage_raw"`
			CreatedAt string `gorm:"column:created_at"`
		}
		var mRows []mRow
		_ = s.db.DB.WithContext(ctx).Raw(`
			SELECT id::text AS id, session_id::text AS session_id, role,
			       items_json::text AS items_raw, COALESCE(usage_json::text, '{}') AS usage_raw,
			       to_char(created_at, 'HH24:MI') AS created_at
			FROM agent_messages
			WHERE session_id IN ?
			ORDER BY seq ASC
		`, ids).Scan(&mRows).Error
		for _, m := range mRows {
			var items []map[string]any
			_ = json.Unmarshal([]byte(m.ItemsRaw), &items)
			s.hydrateSignedFileItems(tenantID, ownerBySession[m.SessionID], archivedByFileID, items, now)
			var usage map[string]any
			_ = json.Unmarshal([]byte(m.UsageRaw), &usage)
			msgMap[m.SessionID] = append(msgMap[m.SessionID], map[string]any{
				"id":         m.ID,
				"role":       m.Role,
				"items":      items,
				"usage":      usage,
				"created_at": m.CreatedAt,
			})
		}
	}

	out := make([]map[string]any, 0, len(rows))
	for _, r := range rows {
		var boundDir any
		if r.BoundLocalRaw != "" {
			_ = json.Unmarshal([]byte(r.BoundLocalRaw), &boundDir)
		}
		var pending []any
		_ = json.Unmarshal([]byte(r.PendingRaw), &pending)
		if pending == nil {
			pending = []any{}
		}
		turns := msgMap[r.ID]
		if turns == nil {
			turns = []map[string]any{}
		}
		out = append(out, map[string]any{
			"id":              r.ID,
			"project_id":      r.ProjectID,
			"title":           r.Title,
			"pinned":          r.Pinned,
			"source_kind":     r.SourceKind,
			"bound_local_dir": boundDir,
			"pending_queue":   pending,
			"updated_at":      r.UpdatedAt,
			"messages":        turns,
		})
	}
	return out
}

// BeginTurn validates or creates the session, loads recent history (excluding reasoning text to save tokens),
// and persists the incoming user message + attachment metadata in minimal round-trips for low TTFT.
func (s *Store) BeginTurn(
	ctx context.Context,
	tenantID, userID, reqSessionID, projectID, prompt string,
	boundLocalDir any,
	attachments []TurnAttachment,
	userImages []string,
) (sessionID string, nextAssistantSeq int, history []engine.HistoryMessage, err error) {
	db := s.db.DB.WithContext(ctx)
	sessID := strings.TrimSpace(reqSessionID)
	var maxSeq int
	if id := strings.TrimSpace(projectID); id != "" && id != "__default__" && s.ProjectTenant(ctx, id, userID, false) != tenantID {
		return "", 0, nil, errs.ErrForbidden
	}

	if sessID != "" {
		var meta struct {
			TenantID string `gorm:"column:tenant_id"`
			MaxSeq   int    `gorm:"column:max_seq"`
		}
		_ = db.Raw(`
			SELECT s.tenant_id::text AS tenant_id,
			       COALESCE((SELECT MAX(seq) FROM agent_messages m WHERE m.session_id = s.id), 0) AS max_seq
			FROM agent_sessions s
			WHERE s.id = ? AND s.user_id = ? AND s.tenant_id = ?
		`, sessID, userID, tenantID).Scan(&meta).Error
		if meta.TenantID != "" && meta.TenantID != tenantID {
			return "", 0, nil, errs.ErrTenantMismatch
		}
		if meta.TenantID == "" {
			return "", 0, nil, errs.ErrForbidden
		} else {
			maxSeq = meta.MaxSeq
		}
	}

	if sessID == "" {
		sessID = uuid.NewString()
		title := truncateRunes(strings.TrimSpace(prompt), 28)
		if title == "" && len(attachments) > 0 {
			title = truncateRunes(attachments[0].Name, 28)
		}
		var boundJSON *string
		if boundLocalDir != nil {
			b, _ := json.Marshal(boundLocalDir)
			str := string(b)
			boundJSON = &str
		}
		cleanProj := strings.TrimSpace(projectID)
		if cleanProj == "__default__" {
			cleanProj = ""
		}
		_ = db.Exec(`
			INSERT INTO agent_sessions (id, tenant_id, user_id, project_id, title, source_kind, bound_local_dir_json)
			VALUES (?, ?, ?, NULLIF(?, '')::uuid, ?, 'chat', ?::jsonb)
		`, sessID, tenantID, userID, cleanProj, title, boundJSON).Error
	} else if maxSeq > 0 {
		type histRow struct {
			Role     string `gorm:"column:role"`
			ItemsRaw string `gorm:"column:items_raw"`
		}
		var histRows []histRow
		_ = db.Raw(`
			SELECT role, items_json::text AS items_raw
			FROM agent_messages
			WHERE session_id = ?
			ORDER BY seq DESC
			LIMIT 10
		`, sessID).Scan(&histRows).Error

		history = make([]engine.HistoryMessage, 0, len(histRows)+1)
		for i := len(histRows) - 1; i >= 0; i-- {
			var items []map[string]any
			_ = json.Unmarshal([]byte(histRows[i].ItemsRaw), &items)
			var txt strings.Builder
			for _, it := range items {
				itemType, _ := it["type"].(string)
				// Only replay input_text / output_text / attachments manifest; NEVER replay old reasoning!
				if itemType == "input_text" || itemType == "output_text" || itemType == "" {
					if t, ok := it["text"].(string); ok && strings.TrimSpace(t) != "" {
						if txt.Len() > 0 {
							txt.WriteString("\n\n")
						}
						txt.WriteString(t)
					}
				} else if itemType == "attachments" {
					if rawFiles, ok := it["files"].([]any); ok && len(rawFiles) > 0 {
						txt.WriteString("\n[历史上传文件：")
						for idx, rf := range rawFiles {
							if fm, ok := rf.(map[string]any); ok {
								p, _ := fm["path"].(string)
								n, _ := fm["name"].(string)
								if idx > 0 {
									txt.WriteString(", ")
								}
								if p != "" {
									txt.WriteString(p)
								} else {
									txt.WriteString(n)
								}
							}
						}
						txt.WriteString("]")
					}
				}
			}
			if txt.Len() > 0 {
				history = append(history, engine.HistoryMessage{
					Role:    histRows[i].Role,
					Content: txt.String(),
				})
			}
		}
	}

	modelPrompt := prompt
	if len(attachments) > 0 {
		var manifest strings.Builder
		manifest.WriteString(prompt)
		manifest.WriteString("\n\n[本轮用户上传文件清单（已同步至沙箱工作区 files/ 目录）]")
		for _, att := range attachments {
			sbPath := att.Path
			if sbPath == "" {
				sbPath = "files/" + att.Name
			}
			if att.FileID != "" {
				manifest.WriteString(fmt.Sprintf("\n- 路径: `%s` | 文件名: `%s` | 大小: %s | file_id: `%s`", sbPath, att.Name, att.SizeLabel, att.FileID))
			} else {
				manifest.WriteString(fmt.Sprintf("\n- 路径: `%s` | 文件名: `%s` | 大小: %s", sbPath, att.Name, att.SizeLabel))
			}
		}
		modelPrompt = manifest.String()
	}

	history = append(history, engine.HistoryMessage{
		Role:    "user",
		Content: modelPrompt,
		Images:  userImages,
	})

	userItems := []map[string]any{
		{"type": "input_text", "text": prompt},
	}
	if len(attachments) > 0 {
		cleanAtts := make([]TurnAttachment, len(attachments))
		for i, a := range attachments {
			a.SignedURL = "" // Never persist signed URLs into PostgreSQL
			cleanAtts[i] = a
		}
		userItems = append(userItems, map[string]any{
			"type":  "attachments",
			"files": cleanAtts,
		})
	}
	userItemsBytes, _ := json.Marshal(userItems)
	_ = db.Exec(`
		INSERT INTO agent_messages (id, tenant_id, session_id, seq, role, status, items_json)
		VALUES (?, ?, ?, ?, 'user', 'completed', ?::jsonb)
	`, uuid.NewString(), tenantID, sessID, maxSeq+1, string(userItemsBytes)).Error

	return sessID, maxSeq + 2, history, nil
}

func (s *Store) SaveAssistantTurn(
	ctx context.Context,
	tenantID, sessID string,
	seq int,
	status string,
	timelineItems []map[string]any,
	deliverables []toolcontract.DeliverableNotice,
	replyText string,
	promptTokens, completionTokens int,
) string {
	items := make([]map[string]any, 0, len(timelineItems)+2)
	items = append(items, timelineItems...)
	if len(items) == 0 && strings.TrimSpace(replyText) != "" {
		items = append(items, map[string]any{
			"type": "output_text",
			"text": replyText,
		})
	}
	if len(deliverables) > 0 {
		cleanDelivs := make([]toolcontract.DeliverableNotice, len(deliverables))
		for i, d := range deliverables {
			d.SignedURL = "" // Never persist signed URLs into PostgreSQL
			cleanDelivs[i] = d
		}
		items = append(items, map[string]any{
			"type":  "deliverables",
			"files": cleanDelivs,
		})
	}

	itemsBytes, _ := json.Marshal(items)
	usageBytes, _ := json.Marshal(map[string]any{
		"prompt_tokens":     promptTokens,
		"completion_tokens": completionTokens,
		"total_tokens":      promptTokens + completionTokens,
	})

	db := s.db.DB.WithContext(ctx)
	_ = db.Exec(`
		INSERT INTO agent_messages (id, tenant_id, session_id, seq, role, status, items_json, usage_json)
		VALUES (?, ?, ?, ?, 'assistant', ?, ?::jsonb, ?::jsonb)
	`, uuid.NewString(), tenantID, sessID, seq, status, string(itemsBytes), string(usageBytes)).Error
	_ = db.Exec(`UPDATE agent_sessions SET last_message_at = NOW() WHERE id = ?`, sessID).Error

	var balance string
	_ = db.Raw(`
		SELECT COALESCE(ROUND(balance_points, 2)::text, '0.00')
		FROM tenant_wallets WHERE tenant_id = ?
	`, tenantID).Scan(&balance).Error
	return balance
}

func truncateRunes(s string, maxLen int) string {
	r := []rune(s)
	if len(r) <= maxLen {
		return s
	}
	return string(r[:maxLen]) + "…"
}

// sessionAttachment limits original-file imports to user uploads in this chat.
func (s *Store) sessionAttachment(ctx context.Context, tenant, user, session, path string) (string, int64) {
	var row struct {
		Name string
		Size int64
	}
	err := s.db.DB.WithContext(ctx).Raw(`
 SELECT file->>'name' AS name,(file->>'size_bytes')::bigint AS size
 FROM agent_sessions s JOIN agent_messages m ON m.session_id=s.id AND m.tenant_id=s.tenant_id
 CROSS JOIN LATERAL jsonb_array_elements(m.items_json) item
 CROSS JOIN LATERAL jsonb_array_elements(item->'files') file
 WHERE s.tenant_id=? AND s.user_id=? AND s.id=? AND m.role='user'
 AND item->>'type'='attachments' AND file->>'path'=? ORDER BY m.seq DESC LIMIT 1
 `, tenant, user, session, path).Scan(&row).Error
	if err != nil {
		return "", 0
	}
	return row.Name, row.Size
}
