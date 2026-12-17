package contract

import "context"

type DossierEntry struct {
	ID        string `json:"id"`
	FileName  string `json:"file_name"`
	FileExt   string `json:"file_ext"`
	SizeBytes int64  `json:"size_bytes"`
	CreatedAt string `json:"created_at"`
}

// Service archives generated PDF/DOCX/XLSX/PPTX deliverables into the tenant dossier library.
type Service interface {
	ArchiveDeliverable(ctx context.Context, tenantID, userID, sessionID, fileName, storageKey string, sizeBytes int64) (*DossierEntry, error)
}
