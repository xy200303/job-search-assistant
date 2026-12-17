package file

import (
	"bytes"
	"errors"
	"io"
	"net/http"
	"net/url"
	"path"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	filecontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/file/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/filelink"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sandbox"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/storage"
	"github.com/gin-gonic/gin"
)

// UploadSandboxFile handles `POST /api/v1/sandbox/files`:
// Streams a chat attachment directly into the user's Runbox `files/` workspace via `io.LimitReader`
// without buffering in Go memory or creating rows in `upload_files` / `dossier_files`.
func (h *Handler) UploadSandboxFile(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	p, ok := middleware.GetPrincipal(c)
	if !ok || p.UserID == "" {
		response.Fail(c, errs.ErrUnauthorized)
		return
	}

	hdr, err := c.FormFile("file")
	if err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "请选择要上传的文件", nil))
		return
	}
	if hdr.Size <= 0 {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "不允许上传空文件", nil))
		return
	}
	if hdr.Size > maxWorkspaceUploadBytes {
		response.Fail(c, errs.New(http.StatusRequestEntityTooLarge, 41301, "err.file.too_large", "单文件大小不能超过 20MB", nil))
		return
	}

	src, err := hdr.Open()
	if err != nil {
		response.Fail(c, errs.New(http.StatusInternalServerError, 50001, "err.internal", "读取上传文件失败", nil))
		return
	}
	defer src.Close()

	saved, err := h.svc.SaveSandboxStream(
		c.Request.Context(),
		tid,
		p.UserID,
		hdr.Filename,
		hdr.Header.Get("Content-Type"),
		io.LimitReader(src, maxWorkspaceUploadBytes),
		hdr.Size,
	)
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, saved)
}

// ListSandboxFiles handles `GET /api/v1/sandbox/files?dir=...` for inspecting live workspace files.
func (h *Handler) ListSandboxFiles(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	p, ok := middleware.GetPrincipal(c)
	if !ok || p.UserID == "" {
		response.Fail(c, errs.ErrUnauthorized)
		return
	}
	list, err := h.svc.ListSandboxWorkspace(c.Request.Context(), tid, p.UserID, c.Query("dir"))
	if err != nil {
		response.Fail(c, errs.New(http.StatusBadGateway, 50211, "err.sandbox.list", err.Error(), nil))
		return
	}
	response.OK(c, list)
}

// ArchiveDossier handles `POST /api/v1/dossier/archive` for explicit user archiving to `dossier_files`.
func (h *Handler) ArchiveDossier(c *gin.Context) {
	tid, err := h.access.TenantID(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	p, ok := middleware.GetPrincipal(c)
	if !ok || p.UserID == "" {
		response.Fail(c, errs.ErrUnauthorized)
		return
	}

	var req struct {
		FileID      string `json:"file_id"`
		SandboxPath string `json:"sandbox_path"`
		ProjectID   string `json:"project_id"`
		SessionID   string `json:"session_id"`
		FileName    string `json:"file_name"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "归档请求参数格式错误", nil))
		return
	}

	res, err := h.svc.ArchiveToDossier(c.Request.Context(), filecontract.ArchiveDossierInput{
		TenantID:    tid,
		UserID:      p.UserID,
		ProjectID:   req.ProjectID,
		SessionID:   req.SessionID,
		FileID:      req.FileID,
		SandboxPath: req.SandboxPath,
		FileName:    req.FileName,
	})
	if err != nil {
		response.Fail(c, err)
		return
	}
	response.OK(c, res)
}

// ServeSignedSandboxFile handles `GET /api/v1/sandbox/file?path=...&tid=...&uid=...&exp=...&sig=...`
// (zero JWT in URL; strictly bound to `ScopeSandboxPreview`).
// Streams directly from Runbox with HTTP 206 Range support, plus `?format=pdf|sheet_json|text` inline previews.
func (h *Handler) ServeSignedSandboxFile(c *gin.Context) {
	rawPath := strings.TrimSpace(c.Query("path"))
	tid := strings.TrimSpace(c.Query("tid"))
	uid := strings.TrimSpace(c.Query("uid"))
	exp := c.Query(filelink.ParamExp)
	sig := c.Query(filelink.ParamSig)

	cleanRel, valid := sandbox.CleanRelativePath(rawPath)
	if !valid || cleanRel != rawPath || tid == "" || uid == "" || !h.fileLink.VerifySandbox(tid, uid, cleanRel, exp, sig) {
		c.JSON(http.StatusForbidden, gin.H{
			"code":    40313,
			"err_key": "sandbox.invalid_or_expired_signature",
			"message": "沙箱文件预览签名无效或已过期",
		})
		return
	}

	format := strings.ToLower(strings.TrimSpace(c.Query("format")))
	if format == "pdf" || format == "sheet_json" || format == "text" {
		h.serveSandboxFormattedPreview(c, tid, uid, cleanRel, format)
		return
	}

	rng := parseSingleByteRange(strings.TrimSpace(c.GetHeader("Range")))
	rangeHeader := ""
	if rng.ok {
		rangeHeader = rng.header
	}
	rc, info, err := h.svc.OpenSandboxStream(c.Request.Context(), tid, uid, cleanRel, rangeHeader)
	if err != nil {
		if errors.Is(err, sandbox.ErrRangeNotSatisfiable) {
			if info.Size >= 0 {
				c.Header("Content-Range", "bytes */"+strconv.FormatInt(info.Size, 10))
			}
			c.Status(http.StatusRequestedRangeNotSatisfiable)
			return
		}
		c.JSON(http.StatusNotFound, gin.H{
			"code":    40412,
			"err_key": "err.sandbox.file_expired",
			"message": "文件已不在沙箱工作区（可能已被清理），请让助手重新生成",
		})
		return
	}
	defer rc.Close()

	fileName := info.Name
	if fileName == "" {
		fileName = path.Base(cleanRel)
	}
	mimeType := DetectMimeType(fileName, info.ContentType, nil)
	disp := "inline"
	if strings.EqualFold(strings.TrimSpace(c.Query("disposition")), "attachment") {
		disp = "attachment"
	}

	c.Header("Accept-Ranges", "bytes")
	c.Header("Content-Type", mimeType)
	c.Header("Content-Disposition", disp+"; filename*=UTF-8''"+url.PathEscape(fileName))
	c.Header("Cache-Control", "private, max-age=60")

	if rng.ok && info.Size >= 0 {
		start, end := rng.resolve(info.Size)
		if start < 0 || start >= info.Size {
			c.Header("Content-Range", "bytes */"+strconv.FormatInt(info.Size, 10))
			c.Status(http.StatusRequestedRangeNotSatisfiable)
			return
		}
		c.Header("Content-Range", "bytes "+strconv.FormatInt(start, 10)+"-"+strconv.FormatInt(end, 10)+"/"+strconv.FormatInt(info.Size, 10))
		c.Header("Content-Length", strconv.FormatInt(end-start+1, 10))
		c.Status(http.StatusPartialContent)
	} else if info.Size >= 0 {
		c.Header("Content-Length", strconv.FormatInt(info.Size, 10))
		c.Status(http.StatusOK)
	} else {
		c.Status(http.StatusOK)
	}
	_, _ = io.Copy(c.Writer, rc)
}

func (h *Handler) serveSandboxFormattedPreview(c *gin.Context, tid, uid, cleanRel, format string) {
	rc, info, err := h.svc.OpenSandboxStream(c.Request.Context(), tid, uid, cleanRel, "")
	if err != nil {
		response.Fail(c, errs.New(http.StatusNotFound, 40412, "err.sandbox.file_expired", "文件已不在沙箱工作区（可能已被清理），请让助手重新生成", nil))
		return
	}
	defer rc.Close()

	fileName := info.Name
	if fileName == "" {
		fileName = path.Base(cleanRel)
	}

	if format == "text" {
		const maxPreviewText = 256 << 10
		raw, readErr := io.ReadAll(io.LimitReader(rc, maxPreviewText+1))
		if readErr != nil {
			response.Fail(c, errs.New(http.StatusInternalServerError, 50001, "err.internal", "读取沙箱文本失败", nil))
			return
		}
		truncated := false
		if len(raw) > maxPreviewText {
			raw = raw[:maxPreviewText]
			truncated = true
		}
		text := string(raw)
		if !utf8.Valid(raw) {
			text = strings.ToValidUTF8(text, "")
		}
		response.OK(c, gin.H{
			"name":      fileName,
			"ext":       NormalizeExt(fileName),
			"text":      text,
			"truncated": truncated,
		})
		return
	}

	const maxConvertBytes = 30 << 20
	data, readErr := io.ReadAll(io.LimitReader(rc, maxConvertBytes+1))
	if readErr != nil || int64(len(data)) > maxConvertBytes {
		response.Fail(c, errs.New(http.StatusRequestEntityTooLarge, 41301, "err.file.too_large", "预览文件体积超过 30MB 转换上限", nil))
		return
	}
	meta := &filecontract.FileMeta{
		TenantID:  tid,
		Name:      fileName,
		Ext:       NormalizeExt(fileName),
		MimeType:  DetectMimeType(fileName, info.ContentType, data),
		SizeBytes: int64(len(data)),
		SHA256:    storage.SHA256Hex(data),
	}

	if format == "pdf" {
		if strings.EqualFold(meta.Ext, "PDF") {
			c.Header("Content-Type", "application/pdf")
			c.Header("Content-Disposition", "inline; filename*=UTF-8''"+url.PathEscape(meta.Name))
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
		c.Header("Cache-Control", "private, max-age=300")
		http.ServeContent(c.Writer, c.Request, pdfName, time.Time{}, bytes.NewReader(pdfBytes))
		return
	}

	preview, sheetErr := h.svc.BuildSpreadsheetPreview(c.Request.Context(), meta, data)
	if sheetErr != nil {
		response.Fail(c, errs.New(http.StatusUnprocessableEntity, 42211, "err.file.sheet_parse", sheetErr.Error(), nil))
		return
	}
	response.OK(c, preview)
}

type singleByteRange struct {
	header string
	start  int64
	end    int64
	suffix int64
	ok     bool
}

func (r singleByteRange) resolve(size int64) (int64, int64) {
	if r.start < 0 {
		start := size - r.suffix
		if start < 0 {
			start = 0
		}
		return start, size - 1
	}
	end := r.end
	if end < 0 || end >= size {
		end = size - 1
	}
	return r.start, end
}

func parseSingleByteRange(header string) singleByteRange {
	if header == "" || !strings.HasPrefix(header, "bytes=") {
		return singleByteRange{}
	}
	spec := strings.TrimSpace(strings.TrimPrefix(header, "bytes="))
	if strings.Contains(spec, ",") {
		return singleByteRange{}
	}
	parts := strings.SplitN(spec, "-", 2)
	if len(parts) != 2 {
		return singleByteRange{}
	}
	startText, endText := strings.TrimSpace(parts[0]), strings.TrimSpace(parts[1])
	if startText == "" {
		suffix, err := strconv.ParseInt(endText, 10, 64)
		if err != nil || suffix <= 0 {
			return singleByteRange{}
		}
		return singleByteRange{header: header, start: -1, end: -1, suffix: suffix, ok: true}
	}
	start, err := strconv.ParseInt(startText, 10, 64)
	if err != nil || start < 0 {
		return singleByteRange{}
	}
	if endText == "" {
		return singleByteRange{header: header, start: start, end: -1, ok: true}
	}
	end, err := strconv.ParseInt(endText, 10, 64)
	if err != nil || end < start {
		return singleByteRange{}
	}
	return singleByteRange{header: header, start: start, end: end, ok: true}
}
