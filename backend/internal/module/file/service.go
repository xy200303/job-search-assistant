package file

import (
	"bytes"
	"context"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"

	filecontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/file/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/filelink"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/gotenberg"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sandbox"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/storage"
	"github.com/google/uuid"
)

type Service struct {
	store     *database.Store
	storage   *storage.Registry
	fileLink  *filelink.Signer
	sandbox   sandbox.Backend
	gotenberg *gotenberg.Client

	cacheMu    sync.RWMutex
	pdfCache   map[string][]byte
	sheetCache map[string]*filecontract.SpreadsheetPreview
}

var _ filecontract.Service = (*Service)(nil)

func NewService(
	store *database.Store,
	st *storage.Registry,
	fl *filelink.Signer,
	sb sandbox.Backend,
	gt *gotenberg.Client,
) *Service {
	return &Service{
		store:      store,
		storage:    st,
		fileLink:   fl,
		sandbox:    sb,
		gotenberg:  gt,
		pdfCache:   make(map[string][]byte),
		sheetCache: make(map[string]*filecontract.SpreadsheetPreview),
	}
}

func (s *Service) SignedURL(fileID string) string {
	if s.fileLink == nil {
		return "/api/v1/files/" + fileID
	}
	return s.fileLink.Signed(fileID)
}

func (s *Service) SignedSandboxURL(tenantID, userID, relPath string) string {
	if s.fileLink == nil {
		return ""
	}
	return s.fileLink.SignedSandbox(tenantID, userID, relPath)
}

func (s *Service) SandboxEnabled() bool {
	return s.sandbox != nil && s.sandbox.Enabled()
}

// SaveSandboxStream streams a file directly into the caller's Runbox `files/` workspace
// WITHOUT buffering the full file in Go memory or writing to `upload_files` / `dossier_files`.
func (s *Service) SaveSandboxStream(
	ctx context.Context,
	tenantID, userID, fileName, declaredMime string,
	r io.Reader,
	sizeBytes int64,
) (*filecontract.SandboxFile, error) {
	if strings.TrimSpace(tenantID) == "" {
		return nil, errs.ErrTenantMissing
	}
	if strings.TrimSpace(userID) == "" {
		return nil, errs.ErrUnauthorized
	}
	if !s.SandboxEnabled() {
		return nil, errs.New(http.StatusConflict, 40910, "err.sandbox.disabled", "Runbox 云端沙箱未启用", nil)
	}
	cleanName := sandbox.SanitizeFileName(fileName)
	savedPath, err := s.sandbox.SaveFile(ctx, tenantID, userID, cleanName, r, sizeBytes)
	if err != nil {
		return nil, errs.New(http.StatusBadGateway, 50210, "err.sandbox.upload", err.Error(), nil)
	}
	return &filecontract.SandboxFile{
		Path:      savedPath,
		Name:      cleanName,
		Ext:       NormalizeExt(cleanName),
		MimeType:  DetectMimeType(cleanName, declaredMime, nil),
		SizeBytes: sizeBytes,
		SizeLabel: FormatSize(sizeBytes),
		SignedURL: s.SignedSandboxURL(tenantID, userID, savedPath),
	}, nil
}

func (s *Service) OpenSandboxStream(
	ctx context.Context,
	tenantID, userID, relPath, byteRange string,
) (io.ReadCloser, sandbox.PathInfo, error) {
	if !s.SandboxEnabled() {
		return nil, sandbox.PathInfo{}, errs.New(http.StatusConflict, 40910, "err.sandbox.disabled", "Runbox 云端沙箱未启用", nil)
	}
	cleanRel, ok := sandbox.CleanRelativePath(relPath)
	if !ok {
		return nil, sandbox.PathInfo{}, errs.New(http.StatusBadRequest, 40001, "err.param", "无效的沙箱相对路径", nil)
	}
	return s.sandbox.OpenPath(ctx, tenantID, userID, cleanRel, byteRange)
}

func (s *Service) ReadSandboxBytes(
	ctx context.Context,
	tenantID, userID, relPath string,
	maxBytes int64,
) (string, []byte, error) {
	rc, info, err := s.OpenSandboxStream(ctx, tenantID, userID, relPath, "")
	if err != nil {
		return "", nil, err
	}
	defer rc.Close()
	if maxBytes <= 0 {
		maxBytes = 4 << 20
	}
	data, err := io.ReadAll(io.LimitReader(rc, maxBytes+1))
	if err != nil || int64(len(data)) > maxBytes {
		return "", nil, fmt.Errorf("sandbox file exceeds max read limit")
	}
	name := info.Name
	if name == "" {
		name = path.Base(relPath)
	}
	return DetectMimeType(name, info.ContentType, data), data, nil
}

func (s *Service) ListSandboxWorkspace(
	ctx context.Context,
	tenantID, userID, dirPath string,
) ([]filecontract.SandboxFile, error) {
	if !s.SandboxEnabled() {
		return []filecontract.SandboxFile{}, nil
	}
	entries, err := s.sandbox.List(ctx, tenantID, userID, dirPath)
	if err != nil {
		return nil, err
	}
	now := time.Now()
	out := make([]filecontract.SandboxFile, 0, len(entries))
	for _, e := range entries {
		signed := ""
		if !e.IsDir && s.fileLink != nil {
			signed = s.fileLink.SignedSandboxAt(tenantID, userID, e.Path, now)
		}
		out = append(out, filecontract.SandboxFile{
			Path:      e.Path,
			Name:      e.Name,
			Ext:       NormalizeExt(e.Name),
			MimeType:  DetectMimeType(e.Name, "", nil),
			SizeBytes: e.Size,
			SizeLabel: FormatSize(e.Size),
			IsDir:     e.IsDir,
			SignedURL: signed,
		})
	}
	return out, nil
}

// ArchiveToDossier explicitly promotes either an existing `upload_files` deliverable (zero duplicate object copy)
// or a live Runbox workspace file (`sandbox_path`) into the enterprise `dossier_files` library (idempotent per file_id).
func (s *Service) ArchiveToDossier(ctx context.Context, in filecontract.ArchiveDossierInput) (*filecontract.ArchivedDossier, error) {
	if strings.TrimSpace(in.TenantID) == "" {
		return nil, errs.ErrTenantMissing
	}
	if strings.TrimSpace(in.UserID) == "" {
		return nil, errs.ErrUnauthorized
	}
	if s.store == nil || s.store.DB == nil {
		return nil, errs.New(http.StatusServiceUnavailable, 50301, "err.db.unavailable", "数据库未就绪", nil)
	}

	projID := strings.TrimSpace(in.ProjectID)
	if projID == "__default__" {
		projID = ""
	}
	sessID := strings.TrimSpace(in.SessionID)
	if strings.HasPrefix(sessID, "sess_") {
		sessID = ""
	}
	fileID := strings.TrimSpace(in.FileID)
	sbPath := strings.TrimSpace(in.SandboxPath)
	if fileID == "" && sbPath == "" {
		return nil, errs.New(http.StatusBadRequest, 40001, "err.param", "file_id 与 sandbox_path 至少提供一个", nil)
	}

	// If archiving a sandbox intermediate/input file that is not yet in `upload_files`, persist & promote once
	if fileID == "" {
		cleanRel, ok := sandbox.CleanRelativePath(sbPath)
		if !ok {
			return nil, errs.New(http.StatusBadRequest, 40001, "err.param", "无效的沙箱相对路径", nil)
		}
		if !s.SandboxEnabled() {
			return nil, errs.New(http.StatusConflict, 40910, "err.sandbox.disabled", "Runbox 云端沙箱未启用", nil)
		}
		rc, info, openErr := s.sandbox.OpenPath(ctx, in.TenantID, in.UserID, cleanRel, "")
		if openErr != nil {
			return nil, errs.New(http.StatusNotFound, 40412, "err.sandbox.file_expired", "文件已不在沙箱工作区（可能已被清理），请让助手重新生成", nil)
		}
		defer rc.Close()

		const maxArchiveBytes = 50 << 20
		data, readErr := io.ReadAll(io.LimitReader(rc, maxArchiveBytes+1))
		if readErr != nil || int64(len(data)) > maxArchiveBytes {
			return nil, errs.New(http.StatusRequestEntityTooLarge, 41301, "err.file.too_large", "归档文件读取失败或超过 50MB 上限", nil)
		}
		displayName := strings.TrimSpace(in.FileName)
		if displayName == "" {
			if info.Name != "" {
				displayName = info.Name
			} else {
				displayName = path.Base(cleanRel)
			}
		}
		saved, saveErr := s.SaveFile(ctx, filecontract.SaveInput{
			TenantID:         in.TenantID,
			UserID:           in.UserID,
			ProjectID:        projID,
			SessionID:        sessID,
			Scene:            "dossier",
			SourceKind:       "chat",
			FileName:         displayName,
			MimeType:         info.ContentType,
			Data:             data,
			AlsoSyncSandbox:  false,
			PromoteToDossier: true,
		})
		if saveErr != nil {
			return nil, saveErr
		}
		return s.loadDossierByID(ctx, in.TenantID, saved.DossierID)
	}

	// Idempotency check: if `file_id` is already archived in `dossier_files` for this tenant, return existing row
	var existingID string
	_ = s.store.DB.WithContext(ctx).Raw(`
		SELECT id::text FROM dossier_files WHERE tenant_id = ? AND file_id::text = ? LIMIT 1
	`, in.TenantID, fileID).Scan(&existingID).Error
	if existingID != "" {
		return s.loadDossierByID(ctx, in.TenantID, existingID)
	}

	type upRow struct {
		ID        string `gorm:"column:id"`
		Storage   string `gorm:"column:storage"`
		Key       string `gorm:"column:storage_key"`
		Name      string `gorm:"column:name"`
		MimeType  string `gorm:"column:mime_type"`
		SizeBytes int64  `gorm:"column:size_bytes"`
	}
	var u upRow
	_ = s.store.DB.WithContext(ctx).Raw(`
		SELECT id::text AS id, storage, storage_key, name, mime_type, size_bytes
		FROM upload_files
		WHERE tenant_id = ? AND id::text = ?
	`, in.TenantID, fileID).Scan(&u).Error
	if u.ID == "" {
		return nil, errs.New(http.StatusNotFound, 40400, "err.file.not_found", "待归档文件不存在或无权访问", nil)
	}

	finalName := sandbox.SanitizeFileName(strings.TrimSpace(in.FileName))
	if strings.TrimSpace(in.FileName) == "" {
		finalName = u.Name
	}
	ext := NormalizeExt(finalName)
	dossierID := uuid.NewString()
	err := s.store.DB.WithContext(ctx).Exec(`
		INSERT INTO dossier_files (
			id, tenant_id, user_id, project_id, session_id, file_id,
			source_kind, file_name, file_ext, mime_type, size_bytes, storage_driver, storage_key
		) VALUES (
			?, ?, ?::uuid, NULLIF(?, '')::uuid, NULLIF(?, '')::uuid, ?::uuid,
			'chat', ?, ?, ?, ?, ?, ?
		)
	`, dossierID, in.TenantID, in.UserID, projID, sessID, u.ID, finalName, ext, u.MimeType, u.SizeBytes, u.Storage, u.Key).Error
	if err != nil {
		return nil, fmt.Errorf("archive dossier failed: %w", err)
	}
	return s.loadDossierByID(ctx, in.TenantID, dossierID)
}

func (s *Service) loadDossierByID(ctx context.Context, tenantID, dossierID string) (*filecontract.ArchivedDossier, error) {
	type dRow struct {
		ID            string  `gorm:"column:id"`
		FileID        string  `gorm:"column:file_id"`
		SessionID     *string `gorm:"column:session_id"`
		ProjectName   string  `gorm:"column:project_name"`
		SourceKind    string  `gorm:"column:source_kind"`
		FileName      string  `gorm:"column:file_name"`
		FileExt       string  `gorm:"column:file_ext"`
		SizeBytes     int64   `gorm:"column:size_bytes"`
		StorageDriver string  `gorm:"column:storage_driver"`
		CreatedAt     string  `gorm:"column:created_at"`
	}
	var r dRow
	_ = s.store.DB.WithContext(ctx).Raw(`
		SELECT d.id::text AS id, COALESCE(d.file_id::text, d.id::text) AS file_id, d.session_id::text AS session_id,
		       COALESCE(p.name, '默认分组') AS project_name,
		       d.source_kind, d.file_name, d.file_ext, d.size_bytes, d.storage_driver,
		       to_char(d.created_at, 'YYYY-MM-DD HH24:MI') AS created_at
		FROM dossier_files d
		LEFT JOIN projects p ON p.id = d.project_id
		WHERE d.tenant_id = ? AND d.id::text = ?
	`, tenantID, dossierID).Scan(&r).Error
	if r.ID == "" {
		return nil, errs.New(http.StatusNotFound, 40400, "err.file.not_found", "卷宗记录不存在", nil)
	}
	return &filecontract.ArchivedDossier{
		ID:            r.ID,
		FileID:        r.FileID,
		SessionID:     r.SessionID,
		ProjectName:   r.ProjectName,
		SourceKind:    r.SourceKind,
		FileName:      r.FileName,
		Ext:           r.FileExt,
		SizeLabel:     FormatSize(r.SizeBytes),
		StorageDriver: r.StorageDriver,
		SignedURL:     s.SignedURL(r.FileID),
		CreatedAt:     r.CreatedAt,
	}, nil
}

func (s *Service) SaveFile(ctx context.Context, in filecontract.SaveInput) (*filecontract.SavedFile, error) {
	if strings.TrimSpace(in.TenantID) == "" {
		return nil, errs.ErrTenantMissing
	}
	fileName := sandbox.SanitizeFileName(in.FileName)
	ext := NormalizeExt(fileName)
	mimeType := DetectMimeType(fileName, in.MimeType, in.Data)
	scene := strings.TrimSpace(in.Scene)
	if scene == "" {
		scene = "agent_input"
	}

	fileID := uuid.NewString()
	driverName := "local"
	if s.storage != nil {
		driverName = s.storage.DefaultDriverName()
	}
	objKey := storage.BuildASCIIObjectKey(scene, in.TenantID, strings.ReplaceAll(fileID, "-", "")[:16], fileName)
	shaHex := storage.SHA256Hex(in.Data)

	if s.storage != nil {
		drv, err := s.storage.For(driverName)
		if err != nil {
			return nil, err
		}
		if err := drv.Put(objKey, bytes.NewReader(in.Data)); err != nil {
			return nil, fmt.Errorf("storage put failed: %w", err)
		}
	}

	if s.store != nil && s.store.DB != nil {
		err := s.store.DB.WithContext(ctx).Exec(`
			INSERT INTO upload_files (id, tenant_id, user_id, scene, storage, storage_key, name, mime_type, size_bytes, sha256)
			VALUES (?, ?, NULLIF(?, '')::uuid, ?, ?, ?, ?, ?, ?, ?)
		`, fileID, in.TenantID, strings.TrimSpace(in.UserID), scene, driverName, objKey, fileName, mimeType, int64(len(in.Data)), shaHex).Error
		if err != nil {
			return nil, fmt.Errorf("insert upload_files failed: %w", err)
		}
	}

	var sandboxPath string
	if in.AlsoSyncSandbox && s.sandbox != nil && s.sandbox.Enabled() && strings.TrimSpace(in.UserID) != "" {
		if sp, err := s.sandbox.SaveFile(ctx, in.TenantID, in.UserID, fileName, bytes.NewReader(in.Data), int64(len(in.Data))); err == nil {
			sandboxPath = sp
		}
	}

	var dossierID string
	if in.PromoteToDossier && s.store != nil && s.store.DB != nil && strings.TrimSpace(in.UserID) != "" {
		dossierID = uuid.NewString()
		srcKind := strings.TrimSpace(in.SourceKind)
		if srcKind == "" {
			srcKind = "sandbox"
		}
		projID := strings.TrimSpace(in.ProjectID)
		if projID == "__default__" {
			projID = ""
		}
		sessID := strings.TrimSpace(in.SessionID)
		if strings.HasPrefix(sessID, "sess_") {
			sessID = ""
		}
		_ = s.store.DB.WithContext(ctx).Exec(`
			INSERT INTO dossier_files (
				id, tenant_id, user_id, project_id, session_id, file_id,
				source_kind, file_name, file_ext, mime_type, size_bytes, storage_driver, storage_key
			) VALUES (
				?, ?, ?::uuid, NULLIF(?, '')::uuid, NULLIF(?, '')::uuid, ?::uuid,
				?, ?, ?, ?, ?, ?, ?
			)
		`, dossierID, in.TenantID, in.UserID, projID, sessID, fileID, srcKind, fileName, ext, mimeType, int64(len(in.Data)), driverName, objKey).Error
	}

	return &filecontract.SavedFile{
		FileID:        fileID,
		DossierID:     dossierID,
		SandboxPath:   sandboxPath,
		Name:          fileName,
		Ext:           ext,
		MimeType:      mimeType,
		SizeBytes:     int64(len(in.Data)),
		SizeLabel:     FormatSize(int64(len(in.Data))),
		StorageDriver: driverName,
		SignedURL:     s.SignedURL(fileID),
	}, nil
}

func (s *Service) ReadFile(ctx context.Context, tenantID, fileID string) (*filecontract.FileMeta, []byte, error) {
	if s.store == nil || s.store.DB == nil {
		return nil, nil, errs.New(404, 40400, "err.file.not_found", "文件存储未就绪", nil)
	}
	fileID = strings.TrimSpace(fileID)
	if fileID == "" {
		return nil, nil, errs.New(400, 40001, "err.param", "file_id 不能为空", nil)
	}

	type row struct {
		ID        string `gorm:"column:id"`
		TenantID  string `gorm:"column:tenant_id"`
		Storage   string `gorm:"column:storage"`
		Key       string `gorm:"column:storage_key"`
		Name      string `gorm:"column:name"`
		MimeType  string `gorm:"column:mime_type"`
		SizeBytes int64  `gorm:"column:size_bytes"`
		SHA256    string `gorm:"column:sha256"`
	}
	var r row
	_ = s.store.DB.WithContext(ctx).Raw(`
		SELECT id::text AS id, tenant_id::text AS tenant_id, storage, storage_key, name, mime_type, size_bytes, sha256
		FROM upload_files
		WHERE id::text = ?
	`, fileID).Scan(&r).Error

	if r.ID == "" {
		// Fallback for dossier_files rows without upload_files record
		_ = s.store.DB.WithContext(ctx).Raw(`
			SELECT id::text AS id, tenant_id::text AS tenant_id, storage_driver AS storage, storage_key,
			       file_name AS name, mime_type, size_bytes, '' AS sha256
			FROM dossier_files
			WHERE id::text = ?
		`, fileID).Scan(&r).Error
	}

	if r.ID == "" {
		return nil, nil, errs.New(404, 40400, "err.file.not_found", "文件不存在或已被清理", nil)
	}
	if tenantID != "" && r.TenantID != tenantID {
		return nil, nil, errs.ErrTenantMismatch
	}

	drv, err := s.storage.For(r.Storage)
	if err != nil {
		return nil, nil, err
	}
	data, err := drv.Read(r.Key)
	if err != nil {
		return nil, nil, errs.New(404, 40400, "err.file.not_found", "底层文件实体不存在或已归档", nil)
	}
	if r.SHA256 == "" {
		r.SHA256 = storage.SHA256Hex(data)
	}
	meta := &filecontract.FileMeta{
		ID:        r.ID,
		TenantID:  r.TenantID,
		Storage:   r.Storage,
		Key:       r.Key,
		Name:      r.Name,
		Ext:       NormalizeExt(r.Name),
		MimeType:  DetectMimeType(r.Name, r.MimeType, data),
		SizeBytes: int64(len(data)),
		SHA256:    r.SHA256,
	}
	return meta, data, nil
}

// DeleteFile removes one tenant-owned upload record and its stored object.
// The record is removed first so a referenced file is not removed from storage
// while another record still depends on it.
func (s *Service) DeleteFile(ctx context.Context, tenantID, fileID string) error {
	if s.store == nil || s.store.DB == nil {
		return errs.New(http.StatusServiceUnavailable, 50300, "err.file.unavailable", "文件存储未就绪", nil)
	}
	tenantID = strings.TrimSpace(tenantID)
	fileID = strings.TrimSpace(fileID)
	if tenantID == "" || fileID == "" {
		return errs.New(http.StatusBadRequest, 40001, "err.param", "file_id 和租户不能为空", nil)
	}
	var row struct {
		Storage    string `gorm:"column:storage"`
		StorageKey string `gorm:"column:storage_key"`
	}
	query := s.store.DB.WithContext(ctx).Raw(`
		SELECT storage, storage_key FROM upload_files
		WHERE id::text = ? AND tenant_id = ?
	`, fileID, tenantID).Scan(&row)
	if query.Error != nil {
		return query.Error
	}
	if strings.TrimSpace(row.StorageKey) == "" {
		return nil
	}
	deleted := s.store.DB.WithContext(ctx).Exec(`
		DELETE FROM upload_files
		WHERE id::text = ? AND tenant_id = ?
	`, fileID, tenantID)
	if deleted.Error != nil {
		return deleted.Error
	}
	if deleted.RowsAffected == 0 {
		return nil
	}
	if s.storage != nil {
		driver, err := s.storage.For(row.Storage)
		if err != nil {
			return err
		}
		if err := driver.Delete(row.StorageKey); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) ConvertOfficeToPDF(ctx context.Context, meta *filecontract.FileMeta, data []byte) ([]byte, error) {
	if meta.SHA256 != "" {
		s.cacheMu.RLock()
		cached, ok := s.pdfCache[meta.SHA256]
		s.cacheMu.RUnlock()
		if ok {
			return cached, nil
		}
	}

	var pdfBytes []byte
	var convErr error
	if s.gotenberg != nil && s.gotenberg.Enabled() {
		pdfBytes, convErr = s.gotenberg.ConvertOfficeToPDF(ctx, meta.Name, data)
	}
	if len(pdfBytes) == 0 && s.sandbox != nil && s.sandbox.Enabled() {
		pdfBytes, convErr = s.sandbox.ConvertOfficeToPDF(ctx, meta.Name, data)
	}
	if len(pdfBytes) == 0 {
		if convErr != nil {
			return nil, convErr
		}
		return nil, fmt.Errorf("未配置可用的文档预览转换引擎（Gotenberg / Runbox LibreOffice）")
	}

	if meta.SHA256 != "" && len(pdfBytes) < 20<<20 {
		s.cacheMu.Lock()
		if len(s.pdfCache) >= 24 {
			s.pdfCache = make(map[string][]byte)
		}
		s.pdfCache[meta.SHA256] = pdfBytes
		s.cacheMu.Unlock()
	}
	return pdfBytes, nil
}

func (s *Service) BuildSpreadsheetPreview(ctx context.Context, meta *filecontract.FileMeta, data []byte) (*filecontract.SpreadsheetPreview, error) {
	if meta.SHA256 != "" {
		s.cacheMu.RLock()
		cached, ok := s.sheetCache[meta.SHA256]
		s.cacheMu.RUnlock()
		if ok {
			return cached, nil
		}
	}

	lowerName := strings.ToLower(meta.Name)
	var out *filecontract.SpreadsheetPreview
	var err error
	if strings.HasSuffix(lowerName, ".csv") || strings.HasSuffix(lowerName, ".tsv") {
		comma := ','
		if strings.HasSuffix(lowerName, ".tsv") {
			comma = '\t'
		}
		out, err = parseCSVPreview(meta.Name, data, comma)
	} else if s.sandbox != nil && s.sandbox.Enabled() {
		out, err = s.extractXLSXViaRunbox(ctx, meta.Name, data)
	} else {
		return nil, fmt.Errorf("当前未启用 Runbox 沙箱，无法提取 Excel 表格结构")
	}
	if err != nil {
		return nil, err
	}

	if meta.SHA256 != "" && out != nil {
		s.cacheMu.Lock()
		if len(s.sheetCache) >= 32 {
			s.sheetCache = make(map[string]*filecontract.SpreadsheetPreview)
		}
		s.sheetCache[meta.SHA256] = out
		s.cacheMu.Unlock()
	}
	return out, nil
}

func parseCSVPreview(name string, data []byte, comma rune) (*filecontract.SpreadsheetPreview, error) {
	// Strip UTF-8 BOM if present
	clean := bytes.TrimPrefix(data, []byte{0xEF, 0xBB, 0xBF})
	reader := csv.NewReader(bytes.NewReader(clean))
	reader.Comma = comma
	reader.FieldsPerRecord = -1
	all, err := reader.ReadAll()
	if err != nil && len(all) == 0 {
		return nil, err
	}
	if len(all) == 0 {
		return &filecontract.SpreadsheetPreview{
			Sheets: []filecontract.SheetPreview{{Name: name, Headers: []string{}, Rows: [][]string{}, TotalRows: 0}},
		}, nil
	}
	headers := all[0]
	bodyRows := all[1:]
	total := len(bodyRows)
	if len(bodyRows) > 200 {
		bodyRows = bodyRows[:200]
	}
	return &filecontract.SpreadsheetPreview{
		Sheets: []filecontract.SheetPreview{
			{
				Name:      "Sheet1",
				Headers:   headers,
				Rows:      bodyRows,
				TotalRows: total,
			},
		},
	}, nil
}

// extractXLSXViaRunbox uses Python (openpyxl with stdlib zipfile+xml fallback) inside an ephemeral Runbox workspace.
func (s *Service) extractXLSXViaRunbox(ctx context.Context, fileName string, data []byte) (*filecontract.SpreadsheetPreview, error) {
	ns := "_preview"
	uid := "xlsx_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:16]
	ext := strings.ToLower(filepath.Ext(fileName))
	if ext == "" {
		ext = ".xlsx"
	}
	inFile := "book" + ext
	if _, err := s.sandbox.SaveFile(ctx, ns, uid, inFile, bytes.NewReader(data), int64(len(data))); err != nil {
		return nil, err
	}

	pyScript := `python3 - << 'PY'
import json, zipfile, xml.etree.ElementTree as ET

path = "files/` + inFile + `"
sheets_out = []

try:
    import openpyxl
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    for name in wb.sheetnames[:8]:
        ws = wb[name]
        rows = []
        total = 0
        for row in ws.iter_rows(values_only=True):
            vals = ["" if v is None else str(v) for v in row]
            if not any(vals):
                continue
            total += 1
            if len(rows) <= 200:
                rows.append(vals)
        headers = rows[0] if rows else []
        body = rows[1:] if len(rows) > 1 else []
        sheets_out.append({"name": name, "headers": headers, "rows": body, "total_rows": max(0, total - 1)})
except Exception:
    with zipfile.ZipFile(path, "r") as z:
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            for si in root.iter("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}si"):
                shared.append("".join(t.text or "" for t in si.iter("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t")))
        wb_root = ET.fromstring(z.read("xl/workbook.xml"))
        ns_main = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
        sheet_elems = list(wb_root.iter(ns_main + "sheet"))[:8]
        for idx, sh in enumerate(sheet_elems, start=1):
            sname = sh.attrib.get("name", f"Sheet{idx}")
            xml_name = f"xl/worksheets/sheet{idx}.xml"
            if xml_name not in z.namelist():
                continue
            sroot = ET.fromstring(z.read(xml_name))
            rows = []
            total = 0
            for r_el in sroot.iter(ns_main + "row"):
                vals = []
                for c_el in r_el.iter(ns_main + "c"):
                    t_attr = c_el.attrib.get("t", "")
                    v_el = c_el.find(ns_main + "v")
                    is_el = c_el.find(ns_main + "is")
                    if t_attr == "s" and v_el is not None and v_el.text:
                        si_idx = int(v_el.text)
                        vals.append(shared[si_idx] if 0 <= si_idx < len(shared) else "")
                    elif t_attr == "inlineStr" and is_el is not None:
                        vals.append("".join(t.text or "" for t in is_el.iter(ns_main + "t")))
                    elif v_el is not None and v_el.text is not None:
                        vals.append(v_el.text)
                    else:
                        vals.append("")
                if not any(vals):
                    continue
                total += 1
                if len(rows) <= 200:
                    rows.append(vals)
            headers = rows[0] if rows else []
            body = rows[1:] if len(rows) > 1 else []
            sheets_out.append({"name": sname, "headers": headers, "rows": body, "total_rows": max(0, total - 1)})

print(json.dumps({"sheets": sheets_out}, ensure_ascii=False))
PY`

	res, err := s.sandbox.Exec(ctx, ns, uid, pyScript, 30*time.Second)
	if err != nil {
		return nil, err
	}
	if res.ExitCode != 0 {
		return nil, fmt.Errorf("xlsx parse failed: %s", res.Stdout)
	}
	var parsed filecontract.SpreadsheetPreview
	if err := json.Unmarshal([]byte(strings.TrimSpace(res.Stdout)), &parsed); err != nil {
		return nil, err
	}
	return &parsed, nil
}

func NormalizeExt(fileName string) string {
	ext := strings.ToUpper(strings.TrimPrefix(filepath.Ext(fileName), "."))
	switch ext {
	case "PDF":
		return "PDF"
	case "DOC", "DOCX":
		return "DOCX"
	case "XLS", "XLSX", "CSV", "TSV":
		if ext == "CSV" {
			return "CSV"
		}
		return "XLSX"
	case "PPT", "PPTX":
		return "PPTX"
	case "MD", "MARKDOWN":
		return "MD"
	case "PNG", "JPG", "JPEG", "WEBP", "GIF", "SVG":
		return ext
	case "TXT", "JSON", "PY", "SQL", "HTML", "LOG":
		return ext
	default:
		if ext == "" {
			return "TXT"
		}
		return ext
	}
}

func DetectMimeType(fileName, declared string, data []byte) string {
	ext := strings.ToLower(filepath.Ext(fileName))
	switch ext {
	case ".pdf":
		return "application/pdf"
	case ".docx":
		return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
	case ".doc":
		return "application/msword"
	case ".xlsx":
		return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
	case ".xls":
		return "application/vnd.ms-excel"
	case ".csv":
		return "text/csv; charset=utf-8"
	case ".tsv":
		return "text/tab-separated-values; charset=utf-8"
	case ".pptx":
		return "application/vnd.openxmlformats-officedocument.presentationml.presentation"
	case ".md", ".markdown":
		return "text/markdown; charset=utf-8"
	case ".json":
		return "application/json; charset=utf-8"
	case ".txt", ".log", ".py", ".sql", ".yaml", ".yml":
		return "text/plain; charset=utf-8"
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".webp":
		return "image/webp"
	case ".gif":
		return "image/gif"
	case ".svg":
		return "image/svg+xml"
	}
	d := strings.TrimSpace(strings.Split(declared, ";")[0])
	if d != "" && d != "application/octet-stream" {
		return d
	}
	if byExt := mime.TypeByExtension(ext); byExt != "" {
		return byExt
	}
	if len(data) > 0 {
		return http.DetectContentType(data)
	}
	return "application/octet-stream"
}

func FormatSize(b int64) string {
	if b >= 1<<20 {
		return fmt.Sprintf("%.2f MB", float64(b)/(1<<20))
	}
	if b >= 1<<10 {
		return fmt.Sprintf("%.1f KB", float64(b)/(1<<10))
	}
	return fmt.Sprintf("%d B", b)
}
