package router

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	agentcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/catalog"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/file"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/jwt"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/redisstore"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/storage"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

type chatTestModel struct {
	searchQuery string
	inputs      []agentcontract.ScopedTurnInput
}

func (model *chatTestModel) RunScopedTurn(_ context.Context, input agentcontract.ScopedTurnInput) (*agentcontract.ScopedTurnResult, error) {
	model.inputs = append(model.inputs, input)
	raw := `{"answer":"你更关注哪些工作内容？"}`
	if model.searchQuery != "" && len(model.inputs) == 1 {
		command, err := json.Marshal(gin.H{"tool": "search_jobs", "query": model.searchQuery})
		if err != nil {
			return nil, err
		}
		raw = string(command)
	}
	if input.OnTextDelta != nil {
		for _, char := range raw {
			if err := input.OnTextDelta(string(char)); err != nil {
				return nil, err
			}
		}
	}
	return &agentcontract.ScopedTurnResult{Text: raw}, nil
}

func TestCareerChatMigratedHTTP(test *testing.T) {
	dsn := os.Getenv("CAREER_CHAT_EMPTY_TEST_DSN")
	if dsn == "" {
		test.Skip("requires a disposable empty career_chat_test_* database")
	}
	connection, err := gorm.Open(postgres.Open(dsn), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		test.Fatal("cannot open isolated database")
	}
	pool, err := connection.DB()
	if err != nil {
		test.Fatal(err)
	}
	defer pool.Close()
	var dbName string
	var empty bool
	if err := pool.QueryRow(`SELECT current_database(), NOT EXISTS (SELECT FROM pg_catalog.pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema'))`).Scan(&dbName, &empty); err != nil || !strings.HasPrefix(dbName, "career_chat_test_") || !empty {
		test.Fatal("refusing to migrate a non-empty or non-test database")
	}
	if err := database.RunMigrations(pool); err != nil {
		test.Fatal(err)
	}
	if err := database.RunMigrations(pool); err != nil {
		test.Fatal(err)
	}
	tenantID, ownerID, otherID := uuid.NewString(), uuid.NewString(), uuid.NewString()
	if err := connection.Exec(`INSERT INTO tenants(id,code,name) VALUES (?, 'chat-test', 'Chat Test')`, tenantID).Error; err != nil {
		test.Fatal(err)
	}
	for index, userID := range []string{ownerID, otherID} {
		if err := connection.Exec(`INSERT INTO users(id,tenant_id,phone,name,password_hash) VALUES (?, ?, ?, 'Test', 'disabled')`, userID, tenantID, []string{"test-owner", "test-other"}[index]).Error; err != nil {
			test.Fatal(err)
		}
	}
	cfg, err := config.LoadFromEnv()
	if err != nil {
		test.Fatal(err)
	}
	sessions := redisstore.NewMemory()
	model := &chatTestModel{}
	var snapshot *catalog.Catalog
	var expectedID string
	var expectedTitle string
	if dir := os.Getenv("CAREER_CHAT_PUBLISHED_SNAPSHOT"); dir != "" {
		snapshot, err = catalog.Load(dir)
		if err != nil {
			test.Fatal(err)
		}
		for _, job := range snapshot.AllJobs() {
			if strings.Contains(job.Title, "数据分析") && len([]rune(job.Title)) < 100 {
				model.searchQuery = "数据分析"
				expectedID, expectedTitle = job.JobID, strings.TrimSpace(job.Title)
				break
			}
		}
		if expectedID == "" {
			test.Fatal("expected a published job matching the search fixture")
		}
		test.Logf("Published version %s, %d jobs", snapshot.Version(), snapshot.JobCount())
	}
	store := &database.Store{DB: connection}
	registry := storage.NewRegistry(config.UploadConfig{LocalDir: test.TempDir()}, config.COSConfig{})
	service := career.NewService(store, snapshot, file.NewService(store, registry, nil, nil, nil), "", model, "")
	access := &middleware.Access{}
	engine := gin.New()
	api := engine.Group("/api/v1/career", middleware.AuthSession(cfg.JWTSecret, sessions))
	registerCareerRoutes(api, &Container{Access: access, Career: career.NewHandler(service, access)})
	issue := func(channel, userID string, permissions ...string) string {
		test.Helper()
		now, jti := time.Now(), uuid.NewString()
		payload := redisstore.SessionPayload{UserID: userID, TenantID: tenantID, TenantCode: "chat-test", Channel: channel, Permissions: permissions, Locale: "zh-CN"}
		if err := sessions.SaveSession(context.Background(), channel, userID, jti, payload, time.Hour); err != nil {
			test.Fatal(err)
		}
		token, err := jwt.Sign(cfg.JWTSecret, jwt.Claims{UserID: userID, TenantID: tenantID, TenantCode: "chat-test", Channel: channel, JTI: jti, IssuedAt: now.Unix(), ExpiresAt: now.Add(time.Hour).Unix()})
		if err != nil {
			test.Fatal(err)
		}
		return token
	}
	owner := issue("web", ownerID, "career.profile.read", "career.profile.write")
	viewer := issue("miniprogram", ownerID, "career.profile.read")
	stranger := issue("web", otherID, "career.profile.read")
	profileRequest := func(token, method, suffix string, input any, status int) []byte {
		test.Helper()
		body, err := json.Marshal(input)
		if err != nil {
			test.Fatal(err)
		}
		req := httptest.NewRequest(method, "/api/v1/career/profile"+suffix, bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+token)
		output := httptest.NewRecorder()
		engine.ServeHTTP(output, req)
		if output.Code != status {
			test.Fatalf("profile %s%s: expected %d, got %d", method, suffix, status, output.Code)
		}
		return output.Body.Bytes()
	}
	var photo bytes.Buffer
	if err := png.Encode(&photo, image.NewRGBA(image.Rect(0, 0, 3, 4))); err != nil {
		test.Fatal(err)
	}
	update := gin.H{"details": gin.H{"name": "Example", "work": []gin.H{{"name": "TestCo"}}}, "photo": photo.Bytes(), "revision": 0}
	profileRequest(viewer, "PUT", "", update, 403)
	profileRequest(owner, "PUT", "", gin.H{"details": gin.H{}, "photo": []byte("not an image")}, 400)
	profileRequest(owner, "PUT", "", update, 200)
	profileRequest(owner, "PUT", "", update, 409)
	if !bytes.Contains(profileRequest(viewer, "GET", "", nil, 200), []byte("TestCo")) || bytes.Contains(profileRequest(stranger, "GET", "", nil, 200), []byte("TestCo")) {
		test.Fatal("profile scope")
	}
	if http.DetectContentType(profileRequest(viewer, "GET", "/photo", nil, 200)) != "image/jpeg" {
		test.Fatal("invalid photo")
	}
	profileRequest(stranger, "GET", "/photo", nil, 404)
	update["revision"], update["photo"] = 1, ""
	profileRequest(owner, "PUT", "", update, 200)
	profileRequest(viewer, "GET", "/photo", nil, 404)
	var count int
	if err := pool.QueryRow("SELECT COUNT(*) FROM upload_files WHERE user_id=$1", ownerID).Scan(&count); err != nil || count != 0 {
		test.Fatal("portrait not cleaned up")
	}
	permissions := []string{"career.coach.invoke", "career.job.read"}
	web := issue("web", ownerID, permissions...)
	mobile := issue("miniprogram", ownerID, permissions...)
	other := issue("web", otherID, permissions...)
	request := func(token, method, path string, input any, status int) json.RawMessage {
		test.Helper()
		body, err := json.Marshal(input)
		if err != nil {
			test.Fatal(err)
		}
		req := httptest.NewRequest(method, "/api/v1/career/chats"+path, bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		output := httptest.NewRecorder()
		engine.ServeHTTP(output, req)
		var result struct {
			Data   json.RawMessage `json:"data"`
			ErrKey string          `json:"err_key"`
		}
		if err := json.Unmarshal(output.Body.Bytes(), &result); err != nil {
			test.Fatal(err)
		}
		if output.Code != status || (status >= 400 && result.ErrKey == "") {
			test.Fatalf("%s %s: expected %d, got %d (%s)", method, path, status, output.Code, result.ErrKey)
		}
		return result.Data
	}
	request("", http.MethodGet, "", nil, 401)
	request(issue("web", otherID, "career.job.read"), http.MethodGet, "", nil, 403)
	first := gin.H{"text": "想了解数据分析", "consent": true, "revision": 0}
	request(issue("web", otherID, "career.coach.invoke"), http.MethodPost, "", first, 403)
	request(web, http.MethodPost, "", gin.H{"text": "不允许发送", "consent": false}, 400)
	if len(model.inputs) != 0 {
		test.Fatal("rejected request reached model")
	}
	type message struct {
		Search  json.RawMessage `json:"job_search"`
		Role    string          `json:"role"`
		Content string          `json:"content"`
	}
	type thread struct {
		ID       string    `json:"id"`
		Revision int       `json:"revision"`
		Title    string    `json:"title"`
		Messages []message `json:"messages"`
	}
	decode := func(raw json.RawMessage) thread {
		test.Helper()
		var saved thread
		if err := json.Unmarshal(raw, &saved); err != nil {
			test.Fatal(err)
		}
		return saved
	}
	streamRequest := func(token string, input gin.H) *httptest.ResponseRecorder {
		body, _ := json.Marshal(input)
		req := httptest.NewRequest(http.MethodPost, "/api/v1/career/chats", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept", "text/event-stream")
		req.Header.Set("Authorization", "Bearer "+token)
		output := httptest.NewRecorder()
		engine.ServeHTTP(output, req)
		return output
	}
	if denied := streamRequest(web, gin.H{"text": "no consent"}); denied.Code != 400 || denied.Flushed {
		test.Fatal("stream began before consent check")
	}
	stream := streamRequest(web, first)
	if stream.Code != 200 || !stream.Flushed || stream.Header().Get("X-Accel-Buffering") != "no" {
		test.Fatal("stream not flushed")
	}
	var created thread
	var sequence, answer string
	for _, block := range strings.Split(strings.TrimSpace(stream.Body.String()), "\n\n") {
		var event struct {
			Type, Text string
			Chat       json.RawMessage
		}
		if err := json.Unmarshal([]byte(strings.TrimPrefix(block, "data: ")), &event); err != nil {
			test.Fatal(err)
		}
		if event.Type == "delta" {
			if answer == "" {
				sequence += "delta "
			}
			answer += event.Text
		} else {
			sequence += event.Type + " "
		}
		if event.Type == "done" {
			created = decode(event.Chat)
		}
	}
	want := "start delta done "
	if snapshot != nil {
		want = "start tool_start tool_result delta done "
	}
	if sequence != want || answer != "你更关注哪些工作内容？" || len(created.Messages) != 2 || created.Messages[1].Content != answer {
		test.Fatalf("unexpected streamed reply: %s", sequence)
	}
	if denied := streamRequest(other, gin.H{"id": created.ID, "text": "other", "consent": true}); denied.Code != 404 || denied.Flushed {
		test.Fatal("stream began before ownership check")
	}
	if snapshot != nil {
		if len(created.Messages) != 2 || len(created.Messages[0].Search) != 0 || len(model.inputs) != 2 {
			test.Fatal("expected a single tool invocation")
		}
		var card struct {
			Version string `json:"version"`
			Query   string `json:"query"`
			Results []struct {
				ID    string `json:"id"`
				Title string `json:"title"`
			} `json:"results"`
		}
		if err := json.Unmarshal(created.Messages[1].Search, &card); err != nil {
			test.Fatal(err)
		}
		if card.Version != snapshot.Version() || card.Query != model.searchQuery || len(card.Results) == 0 || len(card.Results) > 5 || card.Results[0].ID != expectedID || card.Results[0].Title != expectedTitle {
			test.Fatal("response does not match published catalog")
		}
		second := model.inputs[1].Messages
		if len(second) != 3 || !strings.Contains(second[2].Content, expectedID) {
			test.Fatal("model did not receive published result")
		}
	}
	if created.ID == "" || created.Revision != 1 || len(created.Messages) != 2 {
		test.Fatal("initial turn not committed")
	}
	path := "/" + created.ID
	var summaries []thread
	if err := json.Unmarshal(request(mobile, http.MethodGet, "?page=1", nil, 200), &summaries); err != nil || len(summaries) != 1 || summaries[0].ID != created.ID || summaries[0].Messages != nil {
		test.Fatal("invalid mobile list")
	}
	loaded := decode(request(mobile, http.MethodGet, path, nil, 200))
	checkSnapshot := func(current thread) {
		test.Helper()
		if snapshot == nil {
			return
		}
		if len(current.Messages) < 2 {
			test.Fatal("missing saved messages")
		}
		var original, restored any
		if json.Unmarshal(created.Messages[1].Search, &original) != nil || json.Unmarshal(current.Messages[1].Search, &restored) != nil {
			test.Fatal("invalid saved job data")
		}
		before, _ := json.Marshal(original)
		after, _ := json.Marshal(restored)
		if !bytes.Equal(before, after) {
			test.Fatal("job snapshot changed on read")
		}
	}
	checkSnapshot(loaded)
	limited := issue("miniprogram", ownerID, "career.coach.invoke")
	request(limited, http.MethodGet, "", nil, 200)
	request(limited, http.MethodGet, path, nil, 403)
	request(limited, http.MethodPut, path, gin.H{"title": "不可修改"}, 403)
	request(limited, http.MethodPatch, path, gin.H{"title": "不可修改"}, 403)
	request(limited, http.MethodPost, "", first, 403)
	if len(loaded.Messages) != 2 || loaded.Messages[0].Content != first["text"] {
		test.Fatal("restored chat differs")
	}
	follow := gin.H{"id": loaded.ID, "revision": loaded.Revision, "consent": true, "text": "希望做业务分析"}
	if snapshot != nil {
		follow["text"] = "第二个岗位的城市和薪资是什么？"
	}
	request(other, http.MethodGet, path, nil, 404)
	request(other, http.MethodPost, "", follow, 404)
	request(other, http.MethodDelete, path, nil, 404)
	continued := decode(request(mobile, http.MethodPost, "", follow, 200))
	expectedCalls := 2
	if snapshot != nil {
		expectedCalls++
	}
	if len(continued.Messages) != 4 || continued.Revision != 2 || len(model.inputs) != expectedCalls || len(model.inputs[expectedCalls-1].Messages) != 3 || model.inputs[expectedCalls-1].Messages[0].Content != first["text"] {
		test.Fatal("cross-channel history not preserved")
	}
	if snapshot != nil {
		var prompt struct {
			Question string          `json:"question"`
			Search   json.RawMessage `json:"previous_search"`
		}
		last := model.inputs[expectedCalls-1].Messages[2]
		if last.Role != "user" || json.Unmarshal([]byte(last.Content), &prompt) != nil || prompt.Question != follow["text"] {
			test.Fatal("missing cross-device follow-up")
		}
		var historyCard, modelCard struct {
			Version string `json:"version"`
			Results []struct {
				Title   string `json:"title"`
				Company string `json:"company"`
			} `json:"results"`
		}
		if json.Unmarshal(loaded.Messages[1].Search, &historyCard) != nil || json.Unmarshal(prompt.Search, &modelCard) != nil || len(modelCard.Results) < 2 || len(historyCard.Results) < 2 || modelCard.Results[1] != historyCard.Results[1] || modelCard.Version != historyCard.Version {
			test.Fatal("follow-up references different job or version")
		}
	}
	request(web, http.MethodPost, "", follow, 409)
	request(mobile, http.MethodPut, path, gin.H{"title": "岗位方向"}, 200)
	readBack := decode(request(web, http.MethodGet, path, nil, 200))
	checkSnapshot(readBack)
	if readBack.Title != "岗位方向" || readBack.Revision != 3 || len(readBack.Messages) != 4 {
		test.Fatal("web did not see mobile changes")
	}
	request(limited, http.MethodDelete, path, nil, 200)
	request(mobile, http.MethodGet, path, nil, 404)
	request(mobile, http.MethodPost, "", follow, 404)
	if len(model.inputs) != expectedCalls {
		test.Fatal("unexpected model call")
	}
}
