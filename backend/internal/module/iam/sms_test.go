package iam

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/redisstore"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

type capturedSMS struct {
	code  string
	sends int
}

func (sender *capturedSMS) SendCode(_ string, code string, _ int) error {
	sender.code = code
	sender.sends++
	return nil
}

func TestSMSLoginIsolated(test *testing.T) {
	dsn, addr := os.Getenv("SMS_EMPTY_TEST_DSN"), os.Getenv("SMS_TEST_REDIS")
	if dsn == "" || !strings.HasPrefix(addr, "127.0.0.1:") {
		test.Skip("requires dedicated local Redis and empty sms_test_* DB")
	}
	conn, err := gorm.Open(postgres.Open(dsn), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		test.Fatal("cannot open test database")
	}
	pool, err := conn.DB()
	if err != nil {
		test.Fatal(err)
	}
	defer pool.Close()
	var safe bool
	if err = pool.QueryRow(`SELECT current_database() LIKE 'sms\_test\_%' AND NOT EXISTS (SELECT FROM pg_catalog.pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema'))`).Scan(&safe); err != nil || !safe {
		test.Fatal("expected dedicated empty sms_test_* DB")
	}
	if err = database.RunMigrations(pool); err != nil {
		test.Fatal(err)
	}
	sessions, err := redisstore.NewRedis(addr, "", 0)
	if err != nil {
		test.Fatal(err)
	}
	cfg := &config.Config{JWTSecret: uuid.NewString(), DeploymentMode: config.ModeSaaS, SMS: config.SMSConfig{Enabled: true, SecretID: "test", SecretKey: "test", SdkAppID: "test", SignName: "test", TemplateID: "test"}}
	svc, err := NewService(&database.Store{DB: conn}, sessions, cfg)
	if err != nil {
		test.Fatal(err)
	}
	tenantID := uuid.NewString()
	if err = conn.Exec(`INSERT INTO tenants(id,code,name) VALUES (?, 'sms-test','SMS Test')`, tenantID).Error; err != nil {
		test.Fatal(err)
	}
	if err = conn.Exec(`INSERT INTO users(id,tenant_id,phone,name,password_hash) VALUES (?,?,'13900000001','SMS Test','disabled')`, uuid.NewString(), tenantID).Error; err != nil {
		test.Fatal(err)
	}
	handler := NewHandler(svc, nil, sessions)
	sender := &capturedSMS{}
	engine := gin.New()
	engine.POST("/send", handler.SendSMSCode(sender))
	engine.POST("/login", handler.LoginBySMS)
	post := func(route, code string, status int) string {
		test.Helper()
		data, _ := json.Marshal(gin.H{"phone": "13900000001", "code": code})
		rec := httptest.NewRecorder()
		engine.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, route, bytes.NewReader(data)))
		if rec.Code != status {
			test.Fatalf("%s: got %d want %d", route, rec.Code, status)
		}
		return rec.Body.String()
	}
	cfg.SMS.SecretKey = ""
	post("/send", "", 403)
	cfg.SMS.SecretKey = "test"
	if err = conn.Exec(`UPDATE sys_configs SET value_text='true' WHERE key='auth.sms_login_enabled'`).Error; err != nil {
		test.Fatal(err)
	}
	post("/send", "", 200)
	post("/send", "", 429)
	if sender.sends != 1 || !smsCodePattern.MatchString(sender.code) {
		test.Fatal("expected a single delivery")
	}
	wrong := "000000"
	if wrong == sender.code {
		wrong = "111111"
	}
	post("/login", wrong, 401)
	if !strings.Contains(post("/login", sender.code, 200), `"access_token":"`) {
		test.Fatal("missing session")
	}
	post("/login", sender.code, 401)
	if err = conn.Exec(`UPDATE sys_configs SET value_text='false' WHERE key='auth.sms_login_enabled'`).Error; err != nil {
		test.Fatal(err)
	}
	post("/send", "", 403)
	post("/login", sender.code, 403)
}
