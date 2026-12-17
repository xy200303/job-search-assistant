package contract

import (
	"context"
	"time"
)

type PresignedURL struct {
	URL        string    `json:"url"`
	StorageKey string    `json:"storage_key"`
	ExpiresAt  time.Time `json:"expires_at"`
}

type SaveInput struct {
	TenantID         string
	UserID           string
	ProjectID        string
	SessionID        string
	Scene            string // agent_input | agent_output | dossier | avatar
	SourceKind       string // upload | sandbox | desktop | mcp
	FileName         string
	MimeType         string
	Data             []byte
	AlsoSyncSandbox  bool
	PromoteToDossier bool
}

type SavedFile struct {
	FileID        string `json:"file_id"`
	DossierID     string `json:"dossier_id,omitempty"`
	SandboxPath   string `json:"path,omitempty"`
	Name          string `json:"name"`
	Ext           string `json:"ext"`
	MimeType      string `json:"mime_type"`
	SizeBytes     int64  `json:"size_bytes"`
	SizeLabel     string `json:"size_label"`
	StorageDriver string `json:"storage_driver"`
	SignedURL     string `json:"signed_url"`
}

type FileMeta struct {
	ID        string
	TenantID  string
	Storage   string
	Key       string
	Name      string
	Ext       string
	MimeType  string
	SizeBytes int64
	SHA256    string
}

type SheetPreview struct {
	Name      string     `json:"name"`
	Headers   []string   `json:"headers"`
	Rows      [][]string `json:"rows"`
	TotalRows int        `json:"total_rows"`
}

type SpreadsheetPreview struct {
	Sheets []SheetPreview `json:"sheets"`
}

type SandboxFile struct {
	Path      string `json:"path"`
	Name      string `json:"name"`
	Ext       string `json:"ext"`
	MimeType  string `json:"mime_type"`
	SizeBytes int64  `json:"size_bytes"`
	SizeLabel string `json:"size_label"`
	IsDir     bool   `json:"is_dir,omitempty"`
	SignedURL string `json:"signed_url,omitempty"`
}

type ArchiveDossierInput struct {
	TenantID    string
	UserID      string
	ProjectID   string
	SessionID   string
	FileID      string
	SandboxPath string
	FileName    string
}

type ArchivedDossier struct {
	ID            string  `json:"id"`
	FileID        string  `json:"file_id"`
	SessionID     *string `json:"session_id"`
	ProjectName   string  `json:"project_name"`
	SourceKind    string  `json:"source_kind"`
	FileName      string  `json:"file_name"`
	Ext           string  `json:"ext"`
	SizeLabel     string  `json:"size_label"`
	StorageDriver string  `json:"storage_driver"`
	SignedURL     string  `json:"signed_url"`
	CreatedAt     string  `json:"created_at"`
}

// Service manages unified file persistence (`upload_files`), explicit Dossier archiving (`dossier_files`),
// pure Runbox streaming workspace files, and HMAC-signed multi-format preview.
type WorkspaceLister interface {
	ListSandboxWorkspace(context.Context, string, string, string) ([]SandboxFile, error)
}

type Service interface {
	SaveFile(ctx context.Context, in SaveInput) (*SavedFile, error)
	ArchiveToDossier(ctx context.Context, in ArchiveDossierInput) (*ArchivedDossier, error)
	ReadFile(ctx context.Context, tenantID, fileID string) (*FileMeta, []byte, error)
	DeleteFile(ctx context.Context, tenantID, fileID string) error
	ReadSandboxBytes(ctx context.Context, tenantID, userID, relPath string, maxBytes int64) (mimeType string, data []byte, err error)
	SignedURL(fileID string) string
	SignedSandboxURL(tenantID, userID, relPath string) string
}
