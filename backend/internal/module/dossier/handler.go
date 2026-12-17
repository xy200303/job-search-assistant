package dossier

import (
	"fmt"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/filelink"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
)

type Handler struct {
	store    *database.Store
	access   *middleware.Access
	fileLink *filelink.Signer
}

func NewHandler(store *database.Store, access *middleware.Access, fl *filelink.Signer) *Handler {
	return &Handler{store: store, access: access, fileLink: fl}
}

func (h *Handler) ListDossiers(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	type dRow struct {
		ID            string  `gorm:"column:id"`
		FileID        *string `gorm:"column:file_id"`
		SessionID     *string `gorm:"column:session_id"`
		ProjectName   string  `gorm:"column:project_name"`
		SourceKind    string  `gorm:"column:source_kind"`
		FileName      string  `gorm:"column:file_name"`
		FileExt       string  `gorm:"column:file_ext"`
		SizeBytes     int64   `gorm:"column:size_bytes"`
		StorageDriver string  `gorm:"column:storage_driver"`
		CreatedAt     string  `gorm:"column:created_at"`
	}
	p, _ := middleware.GetPrincipal(c)
	var rows []dRow
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT d.id::text AS id, d.file_id::text AS file_id, d.session_id::text AS session_id,
		       COALESCE(p.name, '默认分组') AS project_name,
		       d.source_kind, d.file_name, d.file_ext, d.size_bytes, d.storage_driver,
		       to_char(d.created_at, 'YYYY-MM-DD HH24:MI') AS created_at
		FROM dossier_files d
		LEFT JOIN projects p ON p.id = d.project_id
		WHERE d.tenant_id = ? AND d.user_id = ?
		ORDER BY d.created_at DESC LIMIT 200
	`, tid, p.UserID).Scan(&rows).Error

	now := time.Now()
	out := make([]map[string]any, 0, len(rows))
	for _, r := range rows {
		fid := r.ID
		if r.FileID != nil && *r.FileID != "" {
			fid = *r.FileID
		}
		signedURL := h.fileLink.SignedAt(fid, now)
		out = append(out, map[string]any{
			"id":             r.ID,
			"file_id":        fid,
			"session_id":     r.SessionID,
			"project_name":   r.ProjectName,
			"source_kind":    r.SourceKind,
			"file_name":      r.FileName,
			"ext":            r.FileExt,
			"size_label":     formatBytes(r.SizeBytes),
			"storage_driver": r.StorageDriver,
			"signed_url":     signedURL,
			"created_at":     r.CreatedAt,
		})
	}
	response.OK(c, out)
}

func (h *Handler) DeleteDossier(c *gin.Context) {
	dossierID := strings.TrimSpace(c.Param("id"))
	p, _ := middleware.GetPrincipal(c)
	var rowTenant string
	_ = h.store.DB.WithContext(c.Request.Context()).Raw(`
		SELECT tenant_id::text FROM dossier_files WHERE id = ? AND user_id = ?
	`, dossierID, p.UserID).Scan(&rowTenant).Error
	if err := h.access.CheckRow(c, rowTenant); err != nil {
		response.Fail(c, err)
		return
	}
	_ = h.store.DB.WithContext(c.Request.Context()).Exec(`
		DELETE FROM dossier_files WHERE id = ? AND tenant_id = ?
	`, dossierID, rowTenant).Error
	response.OK(c, gin.H{"deleted": true})
}

func formatBytes(b int64) string {
	if b >= 1<<20 {
		return fmt.Sprintf("%.2f MB", float64(b)/(1<<20))
	}
	if b >= 1<<10 {
		return fmt.Sprintf("%d KB", b>>10)
	}
	return fmt.Sprintf("%d B", b)
}
