package config

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
)

type DeploymentMode string

const (
	ModeSaaS       DeploymentMode = "saas"
	ModeStandalone DeploymentMode = "standalone"
)

type UploadConfig struct {
	Mode         string // local | cos | oss
	LocalDir     string
	MaxFileSize  int64
	PreviewTTL   int // seconds (default 5h = 18000s, aligned to whole hours)
	SignedURLTTL int // seconds (default 900s for 302 object redirect)
	LinkSecret   string
}

type COSConfig struct {
	SecretID      string
	SecretKey     string
	Bucket        string // bucketname-appid
	Region        string
	ExpireSeconds int
}

type SMSConfig struct {
	Enabled    bool
	SecretID   string
	SecretKey  string
	SdkAppID   string
	SignName   string
	TemplateID string
	Region     string
}

func (cfg SMSConfig) Configured() bool {
	return cfg.Enabled && cfg.SecretID != "" && cfg.SecretKey != "" && cfg.SdkAppID != "" && cfg.SignName != "" && cfg.TemplateID != ""
}

type RunboxConfig struct {
	BaseURL string
	APIKey  string
}

type UpstreamLLMConfig struct {
	BaseURL string
	APIKey  string
	Model   string
}

type WeChatWebConfig struct {
	AppID       string
	AppSecret   string
	RedirectURI string
}

func (w WeChatWebConfig) Configured() bool {
	return strings.TrimSpace(w.AppID) != "" && strings.TrimSpace(w.AppSecret) != ""
}

type WeChatAppConfig struct {
	AppID     string
	AppSecret string
}

func (w WeChatAppConfig) Configured() bool {
	return strings.TrimSpace(w.AppID) != "" && strings.TrimSpace(w.AppSecret) != ""
}

type Config struct {
	AppEnv            string
	DeploymentMode    DeploymentMode
	DefaultTenantCode string
	HTTPAddr          string
	SPADistPath       string
	DatabaseDSN       string
	RedisAddr         string
	RedisPassword     string
	RedisDB           int
	JWTSecret         string
	CryptoMasterKey   []byte
	AdminPhone        string
	AdminPassword     string
	AdminName         string
	GotenbergURL      string
	ClientMinDesktop  string
	ClientMinApp      string
	CareerSnapshotDir string
	CareerSkillsDir   string
	AnalyticsPython   string
	Upload            UploadConfig
	COS               COSConfig
	SMS               SMSConfig
	WeChatWeb         WeChatWebConfig
	WeChatApp         WeChatAppConfig
	Runbox            RunboxConfig
	UpstreamLLM       UpstreamLLMConfig
}

func LoadFromEnv() (*Config, error) {
	appEnv := getEnv("APP_ENV", "dev")
	mode := DeploymentMode(strings.TrimSpace(getEnv("DEPLOYMENT_MODE", string(ModeSaaS))))
	if mode != ModeSaaS && mode != ModeStandalone {
		return nil, fmt.Errorf("invalid DEPLOYMENT_MODE %q: must be saas or standalone", mode)
	}

	jwtSecret := strings.TrimSpace(os.Getenv("JWT_SECRET"))
	if jwtSecret == "" {
		if appEnv == "prod" || appEnv == "production" {
			return nil, fmt.Errorf("JWT_SECRET is required in production")
		}
		jwtSecret = "dev-only-aether-pm-hub-jwt-secret-key-32bytes"
	}

	masterKey, err := resolveMasterKey(os.Getenv("CRYPTO_MASTER_KEY"), jwtSecret)
	if err != nil {
		return nil, err
	}

	linkSecret := strings.TrimSpace(os.Getenv("FILE_LINK_SECRET"))
	if linkSecret == "" {
		linkSecret = jwtSecret
	}
	analyticsPython := strings.TrimSpace(os.Getenv("ANALYTICS_PYTHON"))
	if analyticsPython == "" {
		if runtime.GOOS == "windows" {
			analyticsPython = filepath.Join("..", "analytics", ".venv", "Scripts", "python.exe")
		} else {
			analyticsPython = filepath.Join("..", "analytics", ".venv", "bin", "python")
		}
	}

	return &Config{
		AppEnv:            appEnv,
		DeploymentMode:    mode,
		DefaultTenantCode: getEnv("DEFAULT_TENANT_CODE", "default"),
		HTTPAddr:          getEnv("HTTP_ADDR", ":8080"),
		SPADistPath:       os.Getenv("SPA_DIST_PATH"),
		DatabaseDSN:       getEnv("DATABASE_DSN", os.Getenv("POSTGRES_DSN")),
		RedisAddr:         getEnv("REDIS_ADDR", "127.0.0.1:6379"),
		RedisPassword:     os.Getenv("REDIS_PASSWORD"),
		RedisDB:           getEnvIntZero("REDIS_DB", 0),
		JWTSecret:         jwtSecret,
		CryptoMasterKey:   masterKey,
		AdminPhone:        getEnv("ADMIN_PHONE", "13800000000"),
		AdminPassword:     getEnv("ADMIN_PASSWORD", "Aether@2026"),
		AdminName:         getEnv("ADMIN_NAME", "系统管理员"),
		GotenbergURL:      getEnv("GOTENBERG_URL", "http://127.0.0.1:3000"),
		ClientMinDesktop:  getEnv("CLIENT_MIN_VERSION_DESKTOP", "0.1.0"),
		ClientMinApp:      getEnv("CLIENT_MIN_VERSION_APP", "0.1.0"),
		CareerSnapshotDir: getEnv("CAREER_SNAPSHOT_DIR", filepath.Join("..", "data", "processed", "jobs-2026.12-v2")),
		CareerSkillsDir:   getEnv("CAREER_SKILLS_DIR", filepath.Join("..", "skills", "resume")),
		AnalyticsPython:   analyticsPython,
		Upload: UploadConfig{
			Mode:         strings.ToLower(getEnv("UPLOAD_MODE", getEnv("STORAGE_DRIVER", "local"))),
			LocalDir:     getEnv("UPLOAD_LOCAL_DIR", getEnv("STORAGE_LOCAL_DIR", "./tmp/storage")),
			MaxFileSize:  getEnvInt64("UPLOAD_MAX_FILE_SIZE", 50<<20),
			PreviewTTL:   getEnvInt("UPLOAD_PREVIEW_TTL", 18000),
			SignedURLTTL: getEnvInt("UPLOAD_LINK_TTL", 900),
			LinkSecret:   linkSecret,
		},
		COS: COSConfig{
			SecretID:      strings.TrimSpace(os.Getenv("COS_SECRET_ID")),
			SecretKey:     strings.TrimSpace(os.Getenv("COS_SECRET_KEY")),
			Bucket:        strings.TrimSpace(os.Getenv("COS_BUCKET")),
			Region:        getEnv("COS_REGION", "ap-guangzhou"),
			ExpireSeconds: getEnvInt("COS_EXPIRE_SECONDS", 3600),
		},
		SMS: SMSConfig{
			Enabled:    strings.EqualFold(strings.TrimSpace(os.Getenv("TENCENT_SMS_ENABLED")), "true"),
			SecretID:   strings.TrimSpace(os.Getenv("TENCENT_SMS_SECRET_ID")),
			SecretKey:  strings.TrimSpace(os.Getenv("TENCENT_SMS_SECRET_KEY")),
			SdkAppID:   strings.TrimSpace(os.Getenv("TENCENT_SMS_SDK_APP_ID")),
			SignName:   strings.TrimSpace(os.Getenv("TENCENT_SMS_SIGN_NAME")),
			TemplateID: strings.TrimSpace(os.Getenv("TENCENT_SMS_TEMPLATE_ID")),
			Region:     getEnv("TENCENT_SMS_REGION", "ap-guangzhou"),
		},
		WeChatWeb: WeChatWebConfig{
			AppID:       strings.TrimSpace(getEnv("WECHAT_WEB_APP_ID", os.Getenv("WECHAT_OPEN_APP_ID"))),
			AppSecret:   strings.TrimSpace(getEnv("WECHAT_WEB_APP_SECRET", os.Getenv("WECHAT_OPEN_APP_SECRET"))),
			RedirectURI: strings.TrimSpace(getEnv("WECHAT_WEB_REDIRECT_URI", os.Getenv("WECHAT_OPEN_REDIRECT_URI"))),
		},
		WeChatApp: WeChatAppConfig{
			AppID:     strings.TrimSpace(os.Getenv("WECHAT_APP_APP_ID")),
			AppSecret: strings.TrimSpace(os.Getenv("WECHAT_APP_APP_SECRET")),
		},
		Runbox: RunboxConfig{
			BaseURL: strings.TrimSpace(os.Getenv("RUNBOX_API_URL")),
			APIKey:  strings.TrimSpace(os.Getenv("RUNBOX_API_KEY")),
		},
		UpstreamLLM: UpstreamLLMConfig{
			BaseURL: strings.TrimSpace(getEnv("UPSTREAM_LLM_BASE_URL", "https://api.deepseek.com/v1")),
			APIKey:  strings.TrimSpace(os.Getenv("UPSTREAM_LLM_API_KEY")),
			Model:   strings.TrimSpace(getEnv("UPSTREAM_LLM_MODEL", "deepseek-chat")),
		},
	}, nil
}

func resolveMasterKey(hexRaw string, fallbackSeed string) ([]byte, error) {
	trimmed := strings.TrimSpace(hexRaw)
	if trimmed != "" {
		decoded, err := hex.DecodeString(trimmed)
		if err != nil || len(decoded) != 32 {
			return nil, fmt.Errorf("CRYPTO_MASTER_KEY must be 64 hex chars (32 bytes)")
		}
		return decoded, nil
	}
	sum := sha256.Sum256([]byte("aether-master-key:" + fallbackSeed))
	return sum[:], nil
}

func getEnv(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func getEnvInt(key string, fallback int) int {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			return n
		}
	}
	return fallback
}

func getEnvIntZero(key string, fallback int) int {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n >= 0 {
			return n
		}
	}
	return fallback
}

func getEnvInt64(key string, fallback int64) int64 {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		if n, err := strconv.ParseInt(v, 10, 64); err == nil && n > 0 {
			return n
		}
	}
	return fallback
}
