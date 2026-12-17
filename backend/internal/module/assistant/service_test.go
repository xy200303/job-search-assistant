package assistant_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/assistant"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
)

func TestSendWebhookMarkdownWeComProtocol(t *testing.T) {
	var gotMsgType, gotContent string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			MsgType  string `json:"msgtype"`
			Markdown struct {
				Content string `json:"content"`
			} `json:"markdown"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		gotMsgType = body.MsgType
		gotContent = body.Markdown.Content
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"errcode":0,"errmsg":"ok"}`))
	}))
	defer srv.Close()

	cfg, _ := config.LoadFromEnv()
	svc := assistant.NewService(nil, cfg)
	err := svc.SendWebhookMarkdown(context.Background(), srv.URL+"?key=abcd1234efgh5678", "每日欠费研判简报", "定时简报", "本月集团整体收缴率 89.4%，戎安华府需重点催缴。")
	if err != nil {
		t.Fatalf("SendWebhookMarkdown failed: %v", err)
	}
	if gotMsgType != "markdown" || !strings.Contains(gotContent, "每日欠费研判简报") {
		t.Fatalf("unexpected webhook payload: msgtype=%q content=%q", gotMsgType, gotContent)
	}
}
