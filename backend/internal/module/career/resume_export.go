package career

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
)

const resumeDocxContentType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

type ResumeExport struct {
	Data        []byte
	FileName    string
	ContentType string
}

func (s *Service) ExportResume(
	ctx context.Context,
	tenantID, userID, resumeID string,
) (*ResumeExport, error) {
	resume, err := s.GetResume(ctx, tenantID, userID, resumeID)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(s.analyticsPython) == "" {
		return nil, errs.New(http.StatusServiceUnavailable, 50331, "err.career.parser_unavailable", "简历解析服务尚未配置", nil)
	}
	payload, err := json.Marshal(map[string]any{
		"file_name": resume.FileName,
		"sections":  resumeSectionMap(resume),
	})
	if err != nil {
		return nil, internalError(err)
	}
	tempDir, err := os.MkdirTemp("", "career-export-*")
	if err != nil {
		return nil, internalError(err)
	}
	defer os.RemoveAll(tempDir)
	inputPath := filepath.Join(tempDir, "resume.json")
	outputPath := filepath.Join(tempDir, "resume.docx")
	if err := os.WriteFile(inputPath, payload, 0o600); err != nil {
		return nil, internalError(err)
	}
	exportCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(
		exportCtx,
		s.analyticsPython,
		"-m", "resume_assistant_analytics.cli",
		"render-resume-docx",
		"--input", inputPath,
		"--output", outputPath,
	)
	cmd.Env = append(os.Environ(), "PYTHONIOENCODING=utf-8")
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		if exportCtx.Err() == context.DeadlineExceeded {
			return nil, errs.New(http.StatusGatewayTimeout, 50431, "err.career.resume.export_timeout", "简历导出超时，请稍后重试", nil)
		}
		return nil, errs.New(http.StatusUnprocessableEntity, 42231, "err.career.resume.export_failed", pythonExportMessage(stderr.String()), nil)
	}
	data, err := os.ReadFile(outputPath)
	if err != nil {
		return nil, internalError(err)
	}
	if len(data) == 0 {
		return nil, errs.New(http.StatusUnprocessableEntity, 42231, "err.career.resume.export_failed", "简历导出文件为空", nil)
	}
	return &ResumeExport{
		Data:        data,
		FileName:    fmt.Sprintf("resume-v%d.docx", resume.VersionNo),
		ContentType: resumeDocxContentType,
	}, nil
}

func pythonExportMessage(stderr string) string {
	stderr = strings.TrimSpace(stderr)
	if index := strings.Index(stderr, "简历导出失败:"); index >= 0 {
		message := strings.TrimSpace(stderr[index+len("简历导出失败:"):])
		if line, _, ok := strings.Cut(message, "\n"); ok {
			message = strings.TrimSpace(line)
		}
		if message != "" {
			return "简历导出失败：" + message
		}
	}
	return "简历导出失败，请稍后重试"
}
