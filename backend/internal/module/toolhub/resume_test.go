package toolhub

import (
	"context"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	rc "gitee.com/etvec/aether-pm-hub/backend/internal/module/career/contract"
	fc "gitee.com/etvec/aether-pm-hub/backend/internal/module/file/contract"
	tc "gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub/contract"
)

type resumeTestFiles struct {
	fc.Service
	saved *fc.SaveInput
}

func (files *resumeTestFiles) ReadSandboxBytes(_ context.Context, tenant, user, path string, limit int64) (string, []byte, error) {
	if tenant != "org" || user != "student" || path != "files/input.txt" || limit != 20<<20 {
		return "", nil, context.Canceled
	}
	return "text/plain", []byte("test"), nil
}

func (files *resumeTestFiles) SaveFile(_ context.Context, input fc.SaveInput) (*fc.SavedFile, error) {
	files.saved = &input
	return &fc.SavedFile{FileID: "original"}, nil
}

type resumeTestStore struct {
	rc.Resumes
	saved *rc.ResumeInput
}

func (store *resumeTestStore) Save(_ context.Context, tenant, user, id string, input rc.ResumeInput, draft bool) (*rc.Resume, error) {
	if !draft || tenant != "org" || user != "student" || id != "" {
		return nil, context.Canceled
	}
	store.saved = &input
	return &rc.Resume{ResumeSummary: rc.ResumeSummary{Draft: true}}, nil
}

func TestResumeOriginalAndDraft(t *testing.T) {
	files, store := &resumeTestFiles{}, &resumeTestStore{}
	runtime := &Runtime{files: files, resumes: store}
	inv := Invocation{Code: tc.ToolResume, TenantID: "org", UserID: "student", Principal: &middleware.Principal{UserID: "student"},
		Args: map[string]any{"target": "QA", "skills": []string{"Go"}}, SessionAttachment: func(_ context.Context, path string) (string, int64) {
			if path == "files/input.txt" {
				return "resume.txt", 4
			}
			return "", 0
		}}
	for _, path := range []string{"out/report.txt", "files/other.txt", "files/input.txt"} {
		inv.Args["original_path"] = path
		if path == "files/input.txt" {
			inv.Principal.UserID = "other"
		}
		if _, err := runtime.resumeTool(context.Background(), inv); err == nil || store.saved != nil || files.saved != nil {
			t.Fatal("unexpected import", path)
		}
	}
	inv.Principal.UserID = "student"
	if _, err := runtime.resumeTool(context.Background(), inv); err != nil {
		t.Fatal(err)
	}
	if files.saved == nil || files.saved.UserID != "student" || files.saved.TenantID != "org" || files.saved.FileName != "resume.txt" || string(files.saved.Data) != "test" {
		t.Fatal("missing original")
	}
	if store.saved == nil || store.saved.OriginalFileID != "original" || store.saved.Title != "QA" || len(store.saved.Content.Skills) != 1 {
		t.Fatal("missing draft")
	}
}
