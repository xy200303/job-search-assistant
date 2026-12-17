package career

import (
	"context"
	"encoding/json"
	"reflect"
	"strconv"
	"strings"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/catalog"
)

func TestChatJobFollowUp(test *testing.T) {
	runner := &chatRecorder{}
	service := Service{coach: runner}
	first := &chatJobSearch{Version: "older-version", Results: []chatJob{{Title: "旧结果"}}}
	latest := &chatJobSearch{Version: "visible-version", Query: "demo@example.com", Results: []chatJob{{Title: "分析"}, {Title: "开发", Company: "示例"}}}
	history := []chatMessage{{Role: "assistant", JobSearch: first}, {Role: "assistant", JobSearch: latest}, {Role: "user", JobSearch: first}, {Role: "assistant", Content: "继续"}}
	question := "第二个岗位是什么？"
	ask := func(messages []chatMessage) string {
		test.Helper()
		reply, err := service.chatTurn(context.Background(), "tenant", "user", messages, chatInput{Text: question, Consent: true})
		if err != nil || reply.JobSearch != nil {
			test.Fatal("failed to answer follow-up or duplicated old cards")
		}
		turn := runner.calls[len(runner.calls)-1]
		return turn.Messages[len(turn.Messages)-1].Content
	}
	raw := ask(history)
	var prompt struct {
		Question string        `json:"question"`
		Search   chatJobSearch `json:"previous_search"`
	}
	if json.Unmarshal([]byte(raw), &prompt) != nil || prompt.Question != question || prompt.Search.Version != latest.Version || len(prompt.Search.Results) != 2 || prompt.Search.Results[1].Title != "开发" || strings.Contains(raw, "demo@example.com") || strings.Contains(raw, first.Version) {
		test.Fatal("unexpected snapshot context")
	}
	history = append(history, chatMessage{Role: "assistant", JobSearch: &chatJobSearch{Version: "empty-version", Results: []chatJob{}}})
	if raw := ask(history); strings.Contains(raw, latest.Version) || !strings.Contains(raw, "empty-version") {
		test.Fatal("empty search must supersede older matches")
	}
	for index := 0; index < 8; index++ {
		history = append(history, chatMessage{Role: "user", Content: "继续"})
	}
	if ask(history) != question {
		test.Fatal("outside context window")
	}
}

func TestChatJobSnapshot(test *testing.T) {
	jobs := []*catalog.Job{nil, {JobID: "unrelated", Title: "设计师"}, {Title: "Go"}}
	for index := 0; index < 6; index++ {
		jobs = append(jobs, &catalog.Job{JobID: strconv.Itoa(index), Title: "Go 工程师", Cities: []string{"杭州", "南京"}, Description: "private-field", ApplyURL: "private-field"})
	}
	search := searchChatJobs("batch-1", jobs, "go")
	if !search.HasMore || len(search.Results) != 5 || search.Results[0].ID != "0" || search.Results[4].ID != "4" {
		test.Fatal("unexpected order or limit")
	}
	if search.Results[0].Salary != "" || search.Results[0].Cities != "杭州、南京" {
		test.Fatal("missing fields or cities changed")
	}
	jobs[3].Title = "changed"
	if search.Results[0].Title != "Go 工程师" {
		test.Fatal("snapshot changed")
	}
	if searchChatJobs("batch-2", jobs[4:], "go").HasMore {
		test.Fatal("exactly five is not more")
	}
	message := chatMessage{Role: "assistant", Content: "对照岗位要求", JobSearch: search}
	encoded, err := json.Marshal(message)
	if err != nil || strings.Contains(string(encoded), "private-field") {
		test.Fatal("unexpected raw data in message")
	}
	var restored chatMessage
	if err = json.Unmarshal(encoded, &restored); err != nil || !reflect.DeepEqual(restored, message) {
		test.Fatal("snapshot round trip failed")
	}
	if err = json.Unmarshal([]byte(`{"role":"assistant","content":"old"}`), &chatMessage{}); err != nil {
		test.Fatal(err)
	}
}

func TestChatJobSearchBoundary(test *testing.T) {
	for _, query := range []string{"", "   ", "*", "%", "_", "平台"} {
		search := searchChatJobs("v1", []*catalog.Job{{JobID: "id", Title: "测试"}}, query)
		if search.Results == nil || len(search.Results) != 0 || search.HasMore {
			test.Fatal("false match")
		}
	}
	for _, raw := range []string{`{"answer":"ok","job_search":{"results":[]}}`, `{"tool":"search_jobs","query":"Go","results":[]}`} {
		if _, err := decodeDecision(raw, true); err == nil {
			test.Fatal("model-supplied cards accepted")
		}
	}
}
