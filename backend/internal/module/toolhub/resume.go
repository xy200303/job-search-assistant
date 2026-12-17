package toolhub

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"path"
	"strings"

	rc "gitee.com/etvec/aether-pm-hub/backend/internal/module/career/contract"
	fc "gitee.com/etvec/aether-pm-hub/backend/internal/module/file/contract"
	tc "gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sandbox"
)

func stringList(v any) ([]string, error) {
	values, ok := v.([]any)
	if !ok || len(values) > 100 {
		return nil, fmt.Errorf("需要不超过 100 项的文本列表")
	}
	out := make([]string, 0, len(values))
	for _, v := range values {
		s, ok := v.(string)
		if !ok || len(s) > 8192 {
			return nil, fmt.Errorf("请检查列表中的文本长度和类型")
		}
		if s = strings.TrimSpace(s); s != "" {
			out = append(out, s)
		}
	}
	return out, nil
}

func (r *Runtime) resumeTool(ctx context.Context, inv Invocation) (any, error) {
	if r.resumes == nil || inv.Principal == nil || inv.UserID == "" || inv.Principal.UserID != inv.UserID || inv.TenantID == "" {
		return nil, fmt.Errorf("简历工具需要本人登录")
	}
	id, _ := inv.Args["resume_id"].(string)
	switch inv.Code {
	case tc.ToolListResumes:
		return r.resumes.List(ctx, inv.TenantID, inv.UserID, intFromMap(inv.Args, "offset", 0))
	case tc.ToolGetResume:
		item, err := r.resumes.Get(ctx, inv.TenantID, inv.UserID, id, false)
		if err != nil {
			return nil, err
		}
		item.OriginalURL = ""
		item.OriginalFileID = ""
		return item, nil
	}

	// Decode native tool arguments into the same fields used by the editor.
	// Unspecified fields on an edit inherit the current version.
	var args struct {
		rc.ResumeContent
		ID       string `json:"resume_id"`
		Revision int    `json:"revision"`
		Title    string `json:"title"`
		Path     string `json:"original_path"`
	}
	in := rc.ResumeInput{}
	if id != "" {
		current, err := r.resumes.Get(ctx, inv.TenantID, inv.UserID, id, false)
		if err != nil {
			return nil, err
		}
		in.OriginalFileID = current.OriginalFileID
		args.Title = current.Title
		args.ResumeContent = current.Content
		if intFromMap(inv.Args, "revision", 0) != current.Revision {
			return nil, fmt.Errorf("请重新读取当前简历后再更新")
		}
	}
	raw, err := json.Marshal(inv.Args)
	if err != nil {
		return nil, err
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&args); err != nil || args.ID != id {
		return nil, fmt.Errorf("简历工具参数无效，请检查字段类型")
	}
	in.Title = strings.TrimSpace(args.Title)
	if in.Title == "" {
		in.Title = strings.TrimSpace(args.Target)
	}
	if in.Title == "" {
		in.Title = "简历草稿"
	}
	in.Content = args.ResumeContent
	in.Revision = args.Revision
	if args.Path != "" {
		clean, ok := sandbox.CleanRelativePath(args.Path)
		if !ok || !strings.HasPrefix(clean, "files/") || inv.SessionAttachment == nil || r.files == nil {
			return nil, fmt.Errorf("请使用本次对话上传的原附件")
		}
		name, size := inv.SessionAttachment(ctx, clean)
		if name == "" || size <= 0 || size > 20<<20 {
			return nil, fmt.Errorf("找不到当前会话的原始附件，请重新上传")
		}
		switch strings.ToLower(path.Ext(name)) {
		case ".pdf", ".doc", ".docx", ".txt", ".md", ".png", ".jpg", ".jpeg", ".webp":
		default:
			return nil, fmt.Errorf("不支持此简历文件类型")
		}
		mime, data, err := r.files.ReadSandboxBytes(ctx, inv.TenantID, inv.UserID, clean, 20<<20)
		if err != nil || int64(len(data)) != size {
			return nil, fmt.Errorf("原始附件已失效或被修改，请重新上传")
		}
		saved, err := r.files.SaveFile(ctx, fc.SaveInput{TenantID: inv.TenantID, UserID: inv.UserID, Scene: "agent_input", SourceKind: "sandbox", FileName: name, MimeType: mime, Data: data})
		if err != nil {
			return nil, fmt.Errorf("无法保存原始附件")
		}
		in.OriginalFileID = saved.FileID
	}
	if id == "" && args.Path == "" && args.Name == "" && args.Target == "" && args.Summary == "" && len(args.Education)+len(args.Experience)+len(args.Projects)+len(args.Skills)+len(args.Awards) == 0 {
		return nil, fmt.Errorf("请先提供简历内容")
	}
	result, err := r.resumes.Save(ctx, inv.TenantID, inv.UserID, id, in, true)
	if err != nil {
		return nil, err
	}
	return result.ResumeSummary, nil
}
