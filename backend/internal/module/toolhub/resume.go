package toolhub

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/google/uuid"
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

// generateResume materializes a new draft in the caller's sandbox. The original
// file delivery path signs the preview and leaves archival to the user.
func (r *Runtime) generateResume(ctx context.Context, inv Invocation) (any, error) {
	fields := []struct {
		key, label string
		list       bool
	}{
		{"name", "姓名", false}, {"target", "求职意向", false}, {"summary", "个人简介", false},
		{"education", "教育经历", true}, {"experience", "工作与实习", true}, {"projects", "项目经历", true},
		{"skills", "专业技能", true}, {"awards", "证书与荣誉", true},
	}
	draft := map[string]any{}
	var preview strings.Builder
	preview.WriteString("# 简历草稿\n")
	for _, field := range fields {
		value, ok := inv.Args[field.key]
		if !ok {
			continue
		}
		var text string
		if field.list {
			items, err := stringList(value)
			if err != nil {
				return nil, err
			}
			if len(items) == 0 {
				continue
			}
			draft[field.key] = items
			text = "- " + strings.Join(items, "\n- ")
		} else {
			s, ok := value.(string)
			if !ok || len(s) > 8192 {
				return nil, fmt.Errorf("请检查%s", field.label)
			}
			text = strings.TrimSpace(s)
			if text == "" {
				continue
			}
			draft[field.key] = text
		}
		fmt.Fprintf(&preview, "\n## %s\n\n%s\n", field.label, text)
	}
	if len(draft) == 0 || len(draft) != len(inv.Args) || preview.Len() > 48000 {
		return nil, fmt.Errorf("简历字段为空、未定义或超出长度限制")
	}
	data, err := json.Marshal(draft)
	if err != nil {
		return nil, err
	}
	base := "out/resume-" + uuid.NewString()
	for _, file := range []struct{ ext, content string }{{".json", string(data)}, {".md", preview.String()}} {
		inv.Args = map[string]any{"path": base + file.ext, "content": file.content}
		if _, err := r.runSandboxWrite(ctx, inv); err != nil {
			return nil, err
		}
	}
	inv.Args = map[string]any{"path": base + ".md", "name": "简历草稿.md"}
	card, err := r.runSendFile(ctx, inv)
	if err != nil {
		return nil, err
	}
	return map[string]any{"draft_path": base + ".json", "preview": card}, nil
}
