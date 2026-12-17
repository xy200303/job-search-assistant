package toolhub

import (
	"context"
	"encoding/base64"
	"fmt"
	"html"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/engine"
	filecontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/file/contract"
	toolcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sandbox"
)

const (
	maxSandboxReadBytes = 128 << 10
	maxDeliverableBytes = 50 << 20
	maxReadImageBytes   = 8 << 20
	maxWebFetchBytes    = 256 << 10
)

var (
	reScriptStyle = regexp.MustCompile(`(?is)<(script|style|noscript)[^>]*>.*?</(script|style|noscript)>`)
	reHTMLTag     = regexp.MustCompile(`(?s)<[^>]+>`)
	reTitleTag    = regexp.MustCompile(`(?is)<title[^>]*>(.*?)</title>`)
	reMultiBlank  = regexp.MustCompile(`\n{3,}`)
)

var allowedImageMimes = map[string]bool{
	"image/png":  true,
	"image/jpeg": true,
	"image/webp": true,
	"image/gif":  true,
}

func (r *Runtime) runSandboxExec(ctx context.Context, inv Invocation) (any, error) {
	if r.sandbox == nil || !r.sandbox.Enabled() {
		return nil, fmt.Errorf("Runbox 云端沙箱未启用，请联系管理员配置 RUNBOX_API_URL 与 RUNBOX_API_KEY")
	}
	cmd, _ := inv.Args["command"].(string)
	cmd = strings.TrimSpace(cmd)
	if cmd == "" {
		return nil, fmt.Errorf("缺少必填参数 command")
	}
	timeoutSec := intFromMap(inv.Args, "timeout_seconds", 60)
	if timeoutSec <= 0 {
		timeoutSec = 60
	}
	if timeoutSec > 300 {
		timeoutSec = 300
	}
	res, err := r.sandbox.Exec(ctx, inv.TenantID, inv.UserID, cmd, time.Duration(timeoutSec)*time.Second)
	if err != nil {
		return nil, fmt.Errorf("沙箱执行失败：%v", err)
	}
	return map[string]any{
		"exit_code": res.ExitCode,
		"stdout":    res.Stdout,
		"files":     res.Files,
	}, nil
}

func (r *Runtime) runSandboxList(ctx context.Context, inv Invocation) (any, error) {
	if r.sandbox == nil || !r.sandbox.Enabled() {
		return nil, fmt.Errorf("Runbox 云端沙箱未启用")
	}
	dir, _ := inv.Args["path"].(string)
	entries, err := r.sandbox.List(ctx, inv.TenantID, inv.UserID, dir)
	if err != nil {
		return nil, fmt.Errorf("读取工作区目录失败：%v", err)
	}
	return map[string]any{
		"path":    strings.TrimSpace(dir),
		"total":   len(entries),
		"entries": entries,
	}, nil
}

func (r *Runtime) runSandboxRead(ctx context.Context, inv Invocation) (any, error) {
	if r.sandbox == nil || !r.sandbox.Enabled() {
		return nil, fmt.Errorf("Runbox 云端沙箱未启用")
	}
	relPath, _ := inv.Args["path"].(string)
	cleanRel, ok := sandbox.CleanRelativePath(relPath)
	if !ok {
		return nil, fmt.Errorf("无效的工作区相对路径 %q", relPath)
	}

	rc, info, err := r.sandbox.OpenPath(ctx, inv.TenantID, inv.UserID, cleanRel, "")
	if err != nil {
		return nil, fmt.Errorf("读取文件 %q 失败：%v", cleanRel, err)
	}
	defer rc.Close()

	raw, err := io.ReadAll(io.LimitReader(rc, maxSandboxReadBytes+1))
	if err != nil {
		return nil, fmt.Errorf("读取文件内容失败：%v", err)
	}
	truncated := len(raw) > maxSandboxReadBytes
	if truncated {
		raw = raw[:maxSandboxReadBytes]
	}
	text := string(raw)
	if !utf8.Valid(raw) {
		return nil, fmt.Errorf("文件 %q 为二进制格式（如 xlsx/pdf/docx），请改用 sandbox_exec 调用 python3 或 pdftotext 解析", cleanRel)
	}

	lines := strings.Split(text, "\n")
	startLine := max(1, intFromMap(inv.Args, "start_line", 1))
	maxLines := intFromMap(inv.Args, "max_lines", 200)
	if maxLines <= 0 || maxLines > 500 {
		maxLines = 200
	}
	startIdx := min(len(lines), startLine-1)
	endIdx := min(len(lines), startIdx+maxLines)

	return map[string]any{
		"path":        cleanRel,
		"name":        info.Name,
		"total_lines": len(lines),
		"start_line":  startLine,
		"end_line":    endIdx,
		"truncated":   truncated || endIdx < len(lines),
		"content":     strings.Join(lines[startIdx:endIdx], "\n"),
	}, nil
}

func (r *Runtime) runSandboxWrite(ctx context.Context, inv Invocation) (any, error) {
	if r.sandbox == nil || !r.sandbox.Enabled() {
		return nil, fmt.Errorf("Runbox 云端沙箱未启用")
	}
	relPath, _ := inv.Args["path"].(string)
	cleanRel, ok := sandbox.CleanRelativePath(relPath)
	if !ok {
		return nil, fmt.Errorf("无效的工作区相对路径 %q", relPath)
	}
	content, _ := inv.Args["content"].(string)
	b64 := base64.StdEncoding.EncodeToString([]byte(content))
	pyCmd := fmt.Sprintf(
		`python3 -c 'import base64, os, pathlib; p = pathlib.Path(base64.b64decode(%q).decode()); p.parent.mkdir(parents=True, exist_ok=True); p.write_bytes(base64.b64decode(%q)); print(p.stat().st_size)'`,
		base64.StdEncoding.EncodeToString([]byte(cleanRel)), b64,
	)
	res, err := r.sandbox.Exec(ctx, inv.TenantID, inv.UserID, pyCmd, 30*time.Second)
	if err != nil {
		return nil, fmt.Errorf("写入文件失败：%v", err)
	}
	if res.ExitCode != 0 {
		return nil, fmt.Errorf("写入文件返回异常 (%d): %s", res.ExitCode, res.Stdout)
	}
	return map[string]any{
		"path":       cleanRel,
		"size_bytes": len(content),
		"files": []sandbox.OutputFile{
			{
				Path: cleanRel,
				Name: path.Base(cleanRel),
				Size: int64(len(content)),
			},
		},
		"note": "文件已写入沙箱工作区；若需作为正式成果交付给用户，请继续调用 assistant_send_file",
	}, nil
}

func (r *Runtime) runSendFile(ctx context.Context, inv Invocation) (any, error) {
	if r.sandbox == nil || !r.sandbox.Enabled() {
		return nil, fmt.Errorf("Runbox 云端沙箱未启用，无法提取待发送文件")
	}
	if r.files == nil {
		return nil, fmt.Errorf("统一文件服务未装配")
	}
	relPath, _ := inv.Args["path"].(string)
	cleanRel, ok := sandbox.CleanRelativePath(relPath)
	if !ok {
		return nil, fmt.Errorf("无效的工作区相对路径 %q", relPath)
	}
	displayName, _ := inv.Args["name"].(string)
	displayName = strings.TrimSpace(displayName)

	rc, info, err := r.sandbox.OpenPath(ctx, inv.TenantID, inv.UserID, cleanRel, "")
	if err != nil {
		return nil, fmt.Errorf("沙箱工作区中找不到文件 %q：%v", cleanRel, err)
	}
	defer rc.Close()

	data, err := io.ReadAll(io.LimitReader(rc, maxDeliverableBytes+1))
	if err != nil || int64(len(data)) > maxDeliverableBytes {
		return nil, fmt.Errorf("交付文件读取失败或超过 50MB 上限")
	}
	if displayName == "" {
		if info.Name != "" {
			displayName = info.Name
		} else {
			displayName = path.Base(cleanRel)
		}
	}

	// Tier 2 solidification: persist into unified `upload_files` so deliverables survive container cleanup
	// and never collide across sessions, WITHOUT polluting `dossier_files` (Dossier is explicitly archived by user).
	saved, err := r.files.SaveFile(ctx, filecontract.SaveInput{
		TenantID:         inv.TenantID,
		UserID:           inv.UserID,
		ProjectID:        inv.ProjectID,
		SessionID:        inv.SessionID,
		Scene:            "agent_output",
		SourceKind:       "sandbox",
		FileName:         displayName,
		MimeType:         info.ContentType,
		Data:             data,
		AlsoSyncSandbox:  false,
		PromoteToDossier: false,
	})
	if err != nil {
		return nil, fmt.Errorf("持久化交付文件失败：%v", err)
	}

	notice := toolcontract.DeliverableNotice{
		FileID:    saved.FileID,
		DossierID: saved.DossierID,
		Name:      saved.Name,
		Ext:       saved.Ext,
		SizeBytes: saved.SizeBytes,
		SizeLabel: saved.SizeLabel,
		SignedURL: saved.SignedURL,
	}
	if inv.OnDeliverable != nil {
		inv.OnDeliverable(notice)
	}

	return map[string]any{
		"file_id":    saved.FileID,
		"path":       cleanRel,
		"name":       saved.Name,
		"ext":        saved.Ext,
		"size_bytes": saved.SizeBytes,
		"size_label": saved.SizeLabel,
		"signed_url": saved.SignedURL,
		"note":       "文件已作为可在线预览、可下载的文件卡片交付给用户（用户可按需一键归档至卷宗库；无需把文件内容贴进正文）",
	}, nil
}

func (r *Runtime) runReadImage(ctx context.Context, inv Invocation) (any, error) {
	relPath, _ := inv.Args["path"].(string)
	fileID, _ := inv.Args["file_id"].(string)
	rawURL, _ := inv.Args["url"].(string)
	relPath = strings.TrimSpace(relPath)
	fileID = strings.TrimSpace(fileID)
	rawURL = strings.TrimSpace(rawURL)

	if relPath == "" && fileID == "" && rawURL == "" {
		return nil, fmt.Errorf("path、file_id、url 至少提供一个")
	}

	var data []byte
	var mimeType, imgName string

	switch {
	case relPath != "":
		if r.sandbox == nil || !r.sandbox.Enabled() {
			return nil, fmt.Errorf("Runbox 云端沙箱未启用，无法读取工作区图片")
		}
		cleanRel, ok := sandbox.CleanRelativePath(relPath)
		if !ok {
			return nil, fmt.Errorf("无效的图片路径 %q", relPath)
		}
		rc, info, err := r.sandbox.OpenPath(ctx, inv.TenantID, inv.UserID, cleanRel, "")
		if err != nil {
			return nil, fmt.Errorf("无法读取工作区图片 %q：%v", cleanRel, err)
		}
		defer rc.Close()
		b, readErr := io.ReadAll(io.LimitReader(rc, maxReadImageBytes+1))
		if readErr != nil || len(b) > maxReadImageBytes {
			return nil, fmt.Errorf("图片超过 8MB 上限或读取失败")
		}
		data = b
		mimeType = info.ContentType
		imgName = info.Name

	case fileID != "":
		if r.files == nil {
			return nil, fmt.Errorf("统一文件服务未装配")
		}
		meta, b, err := r.files.ReadFile(ctx, inv.TenantID, inv.UserID, fileID)
		if err != nil {
			return nil, err
		}
		if len(b) > maxReadImageBytes {
			return nil, fmt.Errorf("图片超过 8MB 上限")
		}
		data = b
		mimeType = meta.MimeType
		imgName = meta.Name

	case rawURL != "":
		if err := validatePublicURL(rawURL); err != nil {
			return nil, err
		}
		reqCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
		defer cancel()
		req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, rawURL, nil)
		if err != nil {
			return nil, fmt.Errorf("无效的图片 URL")
		}
		resp, err := r.httpClient.Do(req)
		if err != nil {
			return nil, fmt.Errorf("下载图片失败：%v", err)
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("下载图片返回 HTTP %d", resp.StatusCode)
		}
		b, readErr := io.ReadAll(io.LimitReader(resp.Body, maxReadImageBytes+1))
		if readErr != nil || len(b) > maxReadImageBytes {
			return nil, fmt.Errorf("图片超过 8MB 上限")
		}
		data = b
		mimeType = resp.Header.Get("Content-Type")
		imgName = rawURL
	}

	mimeType = strings.TrimSpace(strings.Split(mimeType, ";")[0])
	if !allowedImageMimes[mimeType] {
		detected := http.DetectContentType(data)
		if allowedImageMimes[detected] {
			mimeType = detected
		}
	}
	if !allowedImageMimes[mimeType] {
		return nil, fmt.Errorf("仅支持 PNG/JPEG/WEBP/GIF 图片，当前格式为 %s", mimeType)
	}

	dim := "未知"
	if cfg, _, err := image.DecodeConfig(strings.NewReader(string(data))); err == nil {
		dim = fmt.Sprintf("%d×%d", cfg.Width, cfg.Height)
	}
	dataURL := "data:" + mimeType + ";base64," + base64.StdEncoding.EncodeToString(data)
	if !engine.PushImageToRelay(ctx, dataURL) {
		return nil, fmt.Errorf("单轮最多注入 4 张图片或当前模型上下文未启用多模态中继")
	}
	return map[string]any{
		"name":  imgName,
		"mime":  mimeType,
		"size":  dim,
		"bytes": len(data),
		"note":  "图片已成功注入下一轮多模态上下文，请直接基于图像内容作答",
	}, nil
}

func (r *Runtime) runWebFetch(ctx context.Context, inv Invocation) (any, error) {
	rawURL, _ := inv.Args["url"].(string)
	rawURL = strings.TrimSpace(rawURL)
	if err := validatePublicURL(rawURL); err != nil {
		return nil, err
	}

	reqCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, fmt.Errorf("网址格式无效：%v", err)
	}
	req.Header.Set("User-Agent", "AetherPMHub-Agent/1.0")

	resp, err := r.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("请求网页失败：%v", err)
	}
	defer resp.Body.Close()

	raw, _ := io.ReadAll(io.LimitReader(resp.Body, maxWebFetchBytes))
	ct := resp.Header.Get("Content-Type")
	bodyStr := string(raw)

	title := ""
	if m := reTitleTag.FindStringSubmatch(bodyStr); len(m) > 1 {
		title = strings.TrimSpace(html.UnescapeString(m[1]))
	}
	if strings.Contains(strings.ToLower(ct), "html") || strings.Contains(strings.ToLower(bodyStr), "<body") {
		bodyStr = reScriptStyle.ReplaceAllString(bodyStr, "\n")
		bodyStr = reHTMLTag.ReplaceAllString(bodyStr, " ")
		bodyStr = html.UnescapeString(bodyStr)
		lines := strings.Split(bodyStr, "\n")
		cleaned := make([]string, 0, len(lines))
		for _, ln := range lines {
			trimmed := strings.Join(strings.Fields(ln), " ")
			if trimmed != "" {
				cleaned = append(cleaned, trimmed)
			}
		}
		bodyStr = strings.Join(cleaned, "\n")
		bodyStr = reMultiBlank.ReplaceAllString(bodyStr, "\n\n")
	}
	if len(bodyStr) > 32000 {
		bodyStr = bodyStr[:32000] + "\n...(正文已截断)..."
	}

	return map[string]any{
		"url":          rawURL,
		"status":       resp.StatusCode,
		"content_type": ct,
		"title":        title,
		"content":      bodyStr,
	}, nil
}

func validatePublicURL(rawURL string) error {
	u, err := url.Parse(rawURL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" {
		return fmt.Errorf("url 必须是有效的 http:// 或 https:// 地址")
	}
	host := strings.ToLower(u.Hostname())
	if host == "localhost" || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".internal") {
		return fmt.Errorf("安全策略禁止访问本地或内网地址")
	}
	ips, err := net.LookupIP(host)
	if err == nil {
		for _, ip := range ips {
			if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsUnspecified() {
				return fmt.Errorf("安全策略禁止访问内网或回环地址")
			}
		}
	}
	return nil
}
