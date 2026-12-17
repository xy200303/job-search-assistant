package career

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func TestChatOwnerIsolation(test *testing.T) {
	dsn := os.Getenv("CAREER_CHAT_TEST_DSN")
	if dsn == "" {
		test.Skip("requires isolated PostgreSQL via CAREER_CHAT_TEST_DSN")
	}
	connection, err := gorm.Open(postgres.Open(dsn), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		test.Fatal("cannot open test database")
	}
	pool, err := connection.DB()
	if err != nil {
		test.Fatal(err)
	}
	defer pool.Close()
	transaction := connection.Begin()
	if transaction.Error != nil {
		test.Fatal(transaction.Error)
	}
	defer transaction.Rollback()
	if err := transaction.Exec("SET LOCAL search_path TO pg_temp").Error; err != nil {
		test.Fatal(err)
	}
	if err := transaction.Exec(`CREATE TEMPORARY TABLE career_chats (
        id uuid PRIMARY KEY, tenant_id uuid NOT NULL, user_id uuid NOT NULL,
        title varchar(80) NOT NULL, revision integer NOT NULL, messages jsonb NOT NULL,
        updated_at timestamptz NOT NULL) ON COMMIT DROP`).Error; err != nil {
		test.Fatal(err)
	}
	runner := &chatRecorder{}
	service := Service{store: &database.Store{DB: transaction}, coach: runner}
	tenant, owner := uuid.NewString(), uuid.NewString()
	request := func(method, id, tenantID, userID string, payload any) (any, error) {
		body, err := json.Marshal(payload)
		if err != nil {
			test.Fatal(err)
		}
		handler, _ := gin.CreateTestContext(httptest.NewRecorder())
		handler.Request = httptest.NewRequest(method, "/api/v1/career/chats", strings.NewReader(string(body)))
		handler.Request.Header.Set("Content-Type", "application/json")
		if id != "" {
			handler.Params = gin.Params{{Key: "id", Value: id}}
		}
		return service.chatRequest(handler, tenantID, userID)
	}
	created, err := request("POST", "", tenant, owner, chatInput{Text: "职业探索", Consent: true})
	if err != nil {
		test.Fatal(err)
	}
	chat := created.(chatRecord)
	if chat.Revision != 1 || len(chat.Messages) != 2 {
		test.Fatal("incomplete initial turn")
	}
	follow := chatInput{ID: chat.ID, Revision: 1, Text: "再解释一下", Consent: true}
	for _, actor := range [][2]string{{tenant, uuid.NewString()}, {uuid.NewString(), owner}} {
		listed, err := request("GET", "", actor[0], actor[1], nil)
		if err != nil || len(listed.([]chatRecord)) != 0 {
			test.Fatal("foreign conversation listed")
		}
		for _, method := range []string{"GET", "PATCH", "DELETE"} {
			if _, err := request(method, chat.ID, actor[0], actor[1], gin.H{"title": "other"}); err == nil {
				test.Fatalf("foreign %s allowed", method)
			}
		}
		if _, err := request("POST", "", actor[0], actor[1], follow); err == nil {
			test.Fatal("foreign continuation allowed")
		}
	}
	if len(runner.calls) != 1 {
		test.Fatal("foreign call reached model")
	}
	continued, err := request("POST", "", tenant, owner, follow)
	if err != nil || len(continued.(chatRecord).Messages) != 4 || len(runner.calls) != 2 || len(runner.calls[1].Messages) != 3 {
		test.Fatalf("context not restored: %v", err)
	}
	if _, err := request("POST", "", tenant, owner, follow); err == nil || len(runner.calls) != 2 {
		test.Fatal("stale revision used")
	}
	if _, err := request("PUT", chat.ID, tenant, owner, gin.H{"title": "方向"}); err != nil {
		test.Fatal(err)
	}
	saved, err := request("GET", chat.ID, tenant, owner, nil)
	if err != nil || saved.(chatRecord).Title != "方向" || len(saved.(chatRecord).Messages) != 4 {
		test.Fatal("rename lost context")
	}
	if _, err := request("DELETE", chat.ID, tenant, owner, nil); err != nil {
		test.Fatal(err)
	}
	if _, err := request("GET", chat.ID, tenant, owner, nil); err == nil {
		test.Fatal("deleted conversation still readable")
	}
	follow.Revision = 3
	if _, err := request("POST", "", tenant, owner, follow); err == nil || len(runner.calls) != 2 {
		test.Fatal("deleted conversation restored")
	}
}
