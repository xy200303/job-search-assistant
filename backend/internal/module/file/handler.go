package file

import (
	"bytes"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	filecontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/file/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/filelink"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
)

const maxWorkspaceUploadBytes = 20 << 20 // 20 MB aligned with Runbox attachment cap

type Handler struct {
	svc      *Service
	access   *middleware.Access
	fileLink *filelink.Signer
}

func NewHandler(svc *Service, access *middleware.Access, fl *filelink.Signer) *Handler {
	return &Handler{
		svc:      svc,
		access:   access,
		fileLink: fl,
	}
}

// Upload handles authenticated workspace file uploads (`POST /api/v1/files/upload`),
// persisting into `upload_files` and automatically syncing into the user's Runbox `files/` directory.
func (h *Handler) Upload(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	p, ok := middleware.GetPrincipal(c)
	if !ok {
		response.Fail(c, errs.ErrUnauthorized)
		return
	}

	hdr, err := c.FormFile("file")
	if err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "请选择要上传的文件", nil))
		return
	}
	if hdr.Size > maxWorkspaceUploadBytes {
		response.Fail(c, errs.New(http.StatusRequestEntityTooLarge, 41301, "err.file.too_large", "单文件大小不能超过 20MB", nil))
		return
	}

	rc, err := hdr.Open()
	if err != nil {
		response.Fail(c, errs.New(http.StatusInternalServerError, 50001, "err.internal", "读取上传文件失败", nil))
		return
	}
	defer rc.Close()

	data, err := io.ReadAll(io.LimitReader(rc, maxWorkspaceUploadBytes+1))
	if err != nil || int64(len(data)) > maxWorkspaceUploadBytes {
		response.Fail(c, errs.New(http.StatusRequestEntityTooLarge, 41301, "err.file.too_large", "单文件大小不能超过 20MB", nil))
		return
	}

	scene := strings.TrimSpace(c.PostForm("scene"))
	if scene != "agent_input" && scene != "agent_output" && scene != "dossier" && scene != "avatar" {
		scene = "agent_input"
	}
	promote := strings.EqualFold(strings.TrimSpace(c.PostForm("promote_dossier")), "true") || scene == "dossier"

	saved, err := h.svc.SaveFile(c.Request.Context(), filecontract.SaveInput{
		TenantID:         tid,
		UserID:           p.UserID,
		ProjectID:        c.PostForm("project_id"),
		SessionID:        c.PostForm("session_id"),
		Scene:            scene,
		SourceKind:       "upload",
		FileName:         hdr.Filename,
		MimeType:         hdr.Header.Get("Content-Type"),
		Data:             data,
		AlsoSyncSandbox:  true,
		PromoteToDossier: promote,
	})
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, saved)
}

// ServeSignedFile handles `GET /api/v1/files/:file_id?exp=...&sig=...` (zero JWT in URL).
// Supports:
//   - `?disposition=inline` (default `attachment`)
//   - `?format=pdf` (converts DOCX/PPTX/XLSX via Gotenberg or Runbox LibreOffice)
//   - `?format=sheet_json` (extracts CSV/TSV/XLSX sheets as structured JSON)
//   - `?format=text` (returns UTF-8 text snippet up to 256KB for Markdown/JSON/code preview)
//   - Standard HTTP Range (`206 Partial Content`) via `http.ServeContent`
func (h *Handler) ServeSignedFile(c *gin.Context) {
	fileID := c.Param("file_id")
	exp := c.Query(filelink.ParamExp)
	sig := c.Query(filelink.ParamSig)
	if !h.fileLink.Verify(fileID, exp, sig) {
		c.JSON(http.StatusForbidden, gin.H{
			"code":    40312,
			"err_key": "file.invalid_or_expired_signature",
			"message": "文件预览签名无效或已过期",
		})
		return
	}

	meta, data, err := h.svc.ReadFile(c.Request.Context(), "", "", fileID)
	if err != nil {
		response.Fail(c, err)
		return
	}

	format := strings.ToLower(strings.TrimSpace(c.Query("format")))
	switch format {
	case "pdf":
		if strings.EqualFold(meta.Ext, "PDF") {
			c.Header("Content-Type", "application/pdf")
			c.Header("Content-Disposition", "inline; filename*=UTF-8''"+url.PathEscape(meta.Name))
			c.Header("Cache-Control", "private, max-age=300")
			http.ServeContent(c.Writer, c.Request, meta.Name, time.Time{}, bytes.NewReader(data))
			return
		}
		pdfBytes, convErr := h.svc.ConvertOfficeToPDF(c.Request.Context(), meta, data)
		if convErr != nil {
			response.Fail(c, errs.New(http.StatusUnprocessableEntity, 42210, "err.file.preview_convert", convErr.Error(), nil))
			return
		}
		pdfName := meta.Name + ".pdf"
		c.Header("Content-Type", "application/pdf")
		c.Header("Content-Disposition", "inline; filename*=UTF-8''"+url.PathEscape(pdfName))
		c.Header("Cache-Control", "private, max-age=600")
		http.ServeContent(c.Writer, c.Request, pdfName, time.Time{}, bytes.NewReader(pdfBytes))
		return

	case "sheet_json":
		preview, sheetErr := h.svc.BuildSpreadsheetPreview(c.Request.Context(), meta, data)
		if sheetErr != nil {
			response.Fail(c, errs.New(http.StatusUnprocessableEntity, 42211, "err.file.sheet_parse", sheetErr.Error(), nil))
			return
		}
		response.OK(c, preview)
		return

	case "text":
		const maxPreviewText = 256 << 10
		snippet := data
		truncated := false
		if len(snippet) > maxPreviewText {
			snippet = snippet[:maxPreviewText]
			truncated = true
		}
		text := string(snippet)
		if !utf8.Valid(snippet) {
			text = strings.ToValidUTF8(text, "")
		}
		response.OK(c, gin.H{
			"name":      meta.Name,
			"ext":       meta.Ext,
			"text":      text,
			"truncated": truncated,
		})
		return
	}

	disp := "attachment"
	if strings.EqualFold(strings.TrimSpace(c.Query("disposition")), "inline") {
		disp = "inline"
	}
	c.Header("Content-Type", meta.MimeType)
	c.Header("Content-Disposition", disp+"; filename*=UTF-8''"+url.PathEscape(meta.Name))
	c.Header("Cache-Control", "private, max-age=300")
	http.ServeContent(c.Writer, c.Request, meta.Name, time.Time{}, bytes.NewReader(data))
}
