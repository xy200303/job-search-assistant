package career

import (
	"bytes"
	"context"
	"log/slog"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/catalog"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/async"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"github.com/google/uuid"
)

const (
	maxCareerImportBytes = 64 << 20
	careerImportTimeout  = 45 * time.Minute
)

var careerImportVersionPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`)

type CareerImportJob struct {
	ID            string     `json:"id"`
	InputFileName string     `json:"input_file_name"`
	Version       string     `json:"version"`
	Status        string     `json:"status"`
	ErrorMessage  string     `json:"error_message"`
	LogText       string     `json:"log_text"`
	CreatedAt     time.Time  `json:"created_at"`
	StartedAt     *time.Time `json:"started_at"`
	FinishedAt    *time.Time `json:"finished_at"`
}

func (s *Service) StartCareerImport(
	ctx context.Context,
	tenantID, userID, fileName, version string,
	data []byte,
) (*CareerImportJob, error) {
	if s.snapshotRoot == "" {
		return nil, catalogUnavailable()
	}
	if strings.TrimSpace(s.analyticsPython) == "" {
		return nil, errs.New(http.StatusServiceUnavailable, 50331, "err.career.parser_unavailable", "简历解析服务尚未配置", nil)
	}
	cat := s.Catalog()
	if cat == nil {
		return nil, catalogUnavailable()
	}
	fileName = filepath.Base(strings.TrimSpace(fileName))
	if fileName == "" || strings.ToLower(filepath.Ext(fileName)) != ".xlsx" {
		return nil, badRequest("err.career.admin.import_file", "仅支持 .xlsx 招聘数据文件")
	}
	if len(data) == 0 {
		return nil, badRequest("err.career.admin.import_empty", "招聘数据文件为空")
	}
	if len(data) > maxCareerImportBytes {
		return nil, errs.New(http.StatusRequestEntityTooLarge, 41332, "err.career.admin.import_too_large", "招聘数据文件不能超过 64MB", nil)
	}
	version = strings.TrimSpace(version)
	if !careerImportVersionPattern.MatchString(version) {
		return nil, badRequest("err.career.admin.import_version", "版本号只允许字母、数字、点、下划线和连字符，且必须以字母或数字开头")
	}
	absRoot, err := filepath.Abs(s.snapshotRoot)
	if err != nil {
		return nil, internalError(err)
	}
	finalDir := filepath.Join(absRoot, version)
	if _, statErr := os.Stat(finalDir); statErr == nil {
		return nil, badRequest("err.career.admin.import_exists", "该网络版本已存在，请换一个版本号")
	}
	importDir := filepath.Join(filepath.Dir(absRoot), "raw", "imports")
	if err := os.MkdirAll(importDir, 0o755); err != nil {
		return nil, internalError(err)
	}
	if nameLen := utf8.RuneCountInString(fileName); nameLen > 200 {
		fileName = string([]rune(fileName)[:200])
	}
	var active int
	if err := s.store.DB.WithContext(ctx).Raw(`
		SELECT COUNT(*) FROM career_import_jobs
		WHERE tenant_id = ? AND status IN ('pending', 'running')
	`, tenantID).Scan(&active).Error; err != nil {
		return nil, internalError(err)
	}
	if active > 0 {
		return nil, errs.New(http.StatusConflict, 40932, "err.career.admin.import_running", "当前已有招聘数据构建任务在运行，请等待完成", nil)
	}
	jobID := uuid.NewString()
	inputPath := filepath.Join(importDir, jobID+".xlsx")
	if err := os.WriteFile(inputPath, data, 0o600); err != nil {
		return nil, internalError(err)
	}
	createdAt := time.Now()
	insertErr := s.store.DB.WithContext(ctx).Exec(`
		INSERT INTO career_import_jobs (
			id, tenant_id, created_by, input_file_name, input_path, version, status, created_at
		) VALUES (?, ?, NULLIF(?, '')::uuid, ?, ?, ?, 'pending', ?)
	`, jobID, tenantID, userID, fileName, inputPath, version, createdAt).Error
	if insertErr != nil {
		_ = os.Remove(inputPath)
		if strings.Contains(insertErr.Error(), "uq_career_import_jobs_active") {
			return nil, errs.New(http.StatusConflict, 40932, "err.career.admin.import_running", "当前已有招聘数据构建任务在运行，请等待完成", nil)
		}
		return nil, internalError(insertErr)
	}
	lexiconPath, err := filepath.Abs(filepath.Join(cat.Dir(), "skills.json"))
	if err != nil {
		_ = s.store.DB.WithContext(ctx).Exec(`
			UPDATE career_import_jobs SET status = 'failed', error_message = ?, finished_at = NOW()
			WHERE id = ?
		`, "读取技能词典路径失败", jobID)
		_ = os.Remove(inputPath)
		return nil, internalError(err)
	}
	async.Go(context.Background(), "career-import-"+jobID, func(background context.Context) {
		buildCtx, cancel := context.WithTimeout(background, careerImportTimeout)
		defer cancel()
		s.runCareerImport(buildCtx, jobID, version, inputPath, lexiconPath, finalDir)
	})
	return &CareerImportJob{
		ID:            jobID,
		InputFileName: fileName,
		Version:       version,
		Status:        "pending",
		CreatedAt:     createdAt,
	}, nil
}

func (s *Service) runCareerImport(
	ctx context.Context,
	jobID, version, inputPath, lexiconPath, finalDir string,
) {
	startedAt := time.Now()
	if err := s.updateCareerImportJob(context.Background(), `
		UPDATE career_import_jobs
		SET status = 'running', started_at = ?, error_message = '', finished_at = NULL, log_text = ''
		WHERE id = ?
	`, startedAt, jobID); err != nil {
		slog.Error("career import: mark running failed", slog.String("job", jobID), slog.Any("error", err))
		return
	}
	buildDir := filepath.Join(filepath.Dir(finalDir), "."+version+".build-"+jobID)
	defer func() {
		_ = os.RemoveAll(buildDir)
	}()
	cmd := exec.CommandContext(
		ctx,
		s.analyticsPython,
		"-m", "resume_assistant_analytics.cli",
		"build-network",
		"--input", inputPath,
		"--lexicon", lexiconPath,
		"--version", version,
		"--output", buildDir,
		"--no-merge",
	)
	cmd.Env = append(os.Environ(), "PYTHONIOENCODING=utf-8")
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	runErr := cmd.Run()
	logText := tailText(strings.TrimSpace(stderr.String()+"\n"+stdout.String()), 16000)
	finishedAt := time.Now()
	if runErr != nil {
		message := pythonImportMessage(stderr.String())
		if ctx.Err() == context.DeadlineExceeded {
			message = "招聘数据构建超时，请检查数据规模后重试"
		}
		s.finishCareerImport(jobID, "failed", message, logText, finishedAt)
		return
	}
	manifest, err := catalog.ReadManifest(buildDir)
	if err != nil || manifest.Version != version {
		s.finishCareerImport(jobID, "failed", "构建产物缺少有效的 manifest.json", logText, finishedAt)
		return
	}
	if _, err := os.Stat(finalDir); err == nil {
		s.finishCareerImport(jobID, "failed", "目标版本目录已存在", logText, finishedAt)
		return
	}
	if err := os.Rename(buildDir, finalDir); err != nil {
		s.finishCareerImport(jobID, "failed", "构建产物发布到版本目录失败", logText, finishedAt)
		return
	}
	s.finishCareerImport(jobID, "succeeded", "", logText, finishedAt)
}

func (s *Service) updateCareerImportJob(ctx context.Context, sql string, args ...any) error {
	updateCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	return s.store.DB.WithContext(updateCtx).Exec(sql, args...).Error
}

func (s *Service) finishCareerImport(jobID, status, errorMessage, logText string, finishedAt time.Time) {
	if err := s.updateCareerImportJob(context.Background(), `
		UPDATE career_import_jobs
		SET status = ?, error_message = ?, log_text = ?, finished_at = ?
		WHERE id = ?
	`, status, errorMessage, logText, finishedAt, jobID); err != nil {
		slog.Error("career import: finish update failed", slog.String("job", jobID), slog.String("status", status), slog.Any("error", err))
	}
}

func (s *Service) ListCareerImports(
	ctx context.Context,
	tenantID string,
	offset, limit int,
) ([]CareerImportJob, int64, error) {
	var total int64
	if err := s.store.DB.WithContext(ctx).Raw(`
		SELECT COUNT(*) FROM career_import_jobs WHERE tenant_id = ?
	`, tenantID).Scan(&total).Error; err != nil {
		return nil, 0, internalError(err)
	}
	var rows []struct {
		ID            string     `gorm:"column:id"`
		InputFileName string     `gorm:"column:input_file_name"`
		Version       string     `gorm:"column:version"`
		Status        string     `gorm:"column:status"`
		ErrorMessage  string     `gorm:"column:error_message"`
		LogText       string     `gorm:"column:log_text"`
		CreatedAt     time.Time  `gorm:"column:created_at"`
		StartedAt     *time.Time `gorm:"column:started_at"`
		FinishedAt    *time.Time `gorm:"column:finished_at"`
	}
	if err := s.store.DB.WithContext(ctx).Raw(`
		SELECT id::text AS id, input_file_name, version, status, error_message, log_text,
		       created_at, started_at, finished_at
		FROM career_import_jobs
		WHERE tenant_id = ?
		ORDER BY created_at DESC
		LIMIT ? OFFSET ?
	`, tenantID, limit, offset).Scan(&rows).Error; err != nil {
		return nil, 0, internalError(err)
	}
	jobs := make([]CareerImportJob, 0, len(rows))
	for _, row := range rows {
		jobs = append(jobs, CareerImportJob{
			ID:            row.ID,
			InputFileName: row.InputFileName,
			Version:       row.Version,
			Status:        row.Status,
			ErrorMessage:  row.ErrorMessage,
			LogText:       row.LogText,
			CreatedAt:     row.CreatedAt,
			StartedAt:     row.StartedAt,
			FinishedAt:    row.FinishedAt,
		})
	}
	return jobs, total, nil
}

func (s *Service) recoverInterruptedImports() {
	if s.store == nil || s.store.DB == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := s.store.DB.WithContext(ctx).Exec(`
		UPDATE career_import_jobs
		SET status = 'failed', error_message = '服务重启，构建任务中断', finished_at = NOW()
		WHERE status IN ('pending', 'running')
	`).Error; err != nil {
		slog.Warn("career import: failed to recover interrupted jobs", slog.Any("error", err))
	}
}

func pythonImportMessage(stderr string) string {
	stderr = strings.TrimSpace(stderr)
	if index := strings.Index(stderr, "构建失败:"); index >= 0 {
		message := strings.TrimSpace(stderr[index+len("构建失败:"):])
		if line, _, ok := strings.Cut(message, "\n"); ok {
			message = strings.TrimSpace(line)
		}
		if message != "" {
			return "招聘数据构建失败：" + message
		}
	}
	return "招聘数据构建失败，请查看任务日志"
}

func tailText(value string, maxBytes int) string {
	if len(value) <= maxBytes {
		return value
	}
	return value[len(value)-maxBytes:]
}
