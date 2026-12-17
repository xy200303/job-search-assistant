package router

import (
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/middleware"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/agent"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/engine"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/agent/engine/einoimpl"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/assistant"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/audit"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/billing"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/career/catalog"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/dossier"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/eventhub"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/file"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/gateway"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/iam"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/mcphub"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/propcalc"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/scheduler"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/toolbridge"
	"gitee.com/etvec/aether-pm-hub/backend/internal/module/toolhub"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/filelink"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/gotenberg"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/opregistry"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/redisstore"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sandbox"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sms"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/storage"
	"github.com/gin-gonic/gin"
)

type Container struct {
	Config       *config.Config
	Store        *database.Store
	Sessions     *redisstore.Store
	Access       *middleware.Access
	AgentEngine  engine.Engine
	Storage      *storage.Registry
	FileLink     *filelink.Signer
	Sandbox      sandbox.Backend
	SMSSender    *sms.Sender
	IAM          *iam.Handler
	Agent        *agent.Handler
	Gateway      *gateway.Handler
	Billing      *billing.Handler
	MCPHub       *mcphub.Handler
	Assistant    *assistant.Handler
	Scheduler    *scheduler.Handler
	SchedulerSvc *scheduler.Service
	Dossier      *dossier.Handler
	File         *file.Handler
	Audit        *audit.Handler
	EventHub     *eventhub.Handler
	ToolBridge   *toolbridge.Service
	ToolHub      *toolhub.Runtime
	Career       *career.Handler
}

func Wire(cfg *config.Config) (*gin.Engine, *Container) {
	return WireWithDeps(cfg, nil, redisstore.NewMemory())
}

func WireWithDeps(cfg *config.Config, dbStore *database.Store, sessions *redisstore.Store) (*gin.Engine, *Container) {
	if sessions == nil {
		sessions = redisstore.NewMemory()
	}

	r := gin.New()
	r.Use(gin.Recovery(), middleware.Trace())

	acc := &middleware.Access{
		Mode:              cfg.DeploymentMode,
		DefaultTenantCode: cfg.DefaultTenantCode,
		Registry:          opregistry.Default,
	}

	eng := einoimpl.New()
	fl := filelink.NewSigner(cfg.Upload.LinkSecret, time.Duration(cfg.Upload.PreviewTTL)*time.Second)
	stReg := storage.NewRegistry(cfg.Upload, cfg.COS)
	sb := sandbox.NewRunbox(cfg.Runbox.BaseURL, cfg.Runbox.APIKey)
	gt := gotenberg.NewClient(cfg.GotenbergURL)
	fileSvc := file.NewService(dbStore, stReg, fl, sb, gt)

	iamSvc, _ := iam.NewService(dbStore, sessions, cfg)
	gwSvc := gateway.NewService(dbStore, cfg)
	billSvc := billing.NewService(dbStore)
	mcpSvc := mcphub.NewService(dbStore, cfg)
	asstSvc := assistant.NewService(dbStore, cfg)
	evtSvc := eventhub.NewService(dbStore, cfg, billSvc)
	bridgeSvc := toolbridge.NewService(dbStore, iamSvc)
	propCalcSvc := propcalc.NewService()
	toolRuntime := toolhub.NewRuntime(dbStore, propCalcSvc, bridgeSvc, bridgeSvc.TicketGuard()).
		WithSandbox(sb, fileSvc).
		WithMCPHub(mcpSvc)
	agentStore := agent.NewStore(dbStore, fl)
	agentSvc := agent.NewService(agentStore, eng, gwSvc, billSvc, toolRuntime, fileSvc)
	coachRunner := agent.NewScopedRunner(gwSvc, eng, billSvc)
	evtSvc.WithAutomation(agentSvc, asstSvc)
	schedSvc := scheduler.NewService(dbStore, agentSvc, asstSvc)
	var careerCatalog *catalog.Catalog
	if snapshotDir := strings.TrimSpace(cfg.CareerSnapshotDir); snapshotDir != "" {
		loaded, err := catalog.Load(snapshotDir)
		if err != nil {
			log.Printf("career catalog not loaded from %s: %v", snapshotDir, err)
		} else {
			careerCatalog = loaded
		}
	}
	careerSvc := career.NewService(dbStore, careerCatalog, fileSvc, cfg.AnalyticsPython, coachRunner, cfg.CareerSkillsDir).WithChatTools(toolRuntime)

	c := &Container{
		Config:       cfg,
		Store:        dbStore,
		Sessions:     sessions,
		Access:       acc,
		AgentEngine:  eng,
		Storage:      stReg,
		FileLink:     fl,
		Sandbox:      sb,
		SMSSender:    sms.NewSender(cfg.SMS),
		IAM:          iam.NewHandler(iamSvc, acc, sessions),
		Agent:        agent.NewHandler(agentStore, agentSvc, toolRuntime, acc),
		Gateway:      gateway.NewHandler(gwSvc, acc),
		Billing:      billing.NewHandler(billSvc, acc),
		MCPHub:       mcphub.NewHandler(dbStore, mcpSvc, acc, cfg),
		Assistant:    assistant.NewHandler(dbStore, asstSvc, acc, cfg),
		Scheduler:    scheduler.NewHandler(dbStore, schedSvc, acc),
		SchedulerSvc: schedSvc,
		Dossier:      dossier.NewHandler(dbStore, acc, fl),
		File:         file.NewHandler(fileSvc, acc, fl),
		Audit:        audit.NewHandler(dbStore, acc),
		EventHub:     eventhub.NewHandler(evtSvc, acc),
		ToolBridge:   bridgeSvc,
		ToolHub:      toolRuntime,
		Career:       career.NewHandler(careerSvc, acc),
	}

	registerPublicRoutes(r, c)

	authMW := middleware.AuthSession(cfg.JWTSecret, sessions)
	apiV1 := r.Group("/api/v1", authMW)
	registerWorkspaceRoutes(apiV1, c)
	registerCareerRoutes(apiV1.Group("/career"), c)
	registerAdminRoutes(r.Group("/api/v1/admin", authMW), c)

	// Single-point deployment mode gate:
	// In standalone mode, SaaS multi-tenant management endpoints are physically not mounted.
	if cfg.DeploymentMode == config.ModeSaaS {
		registerPlatformRoutes(r.Group("/api/v1/platform", authMW), c)
	}

	if cfg.SPADistPath != "" {
		mountSPAFallback(r, cfg.SPADistPath)
	}

	return r, c
}

func mountSPAFallback(r *gin.Engine, distDir string) {
	r.NoRoute(func(c *gin.Context) {
		p := c.Request.URL.Path
		if strings.HasPrefix(p, "/api/") || strings.HasPrefix(p, "/v1/") {
			c.Status(http.StatusNotFound)
			return
		}
		target := filepath.Join(distDir, filepath.Clean("/"+p))
		if info, err := os.Stat(target); err == nil && !info.IsDir() {
			c.File(target)
			return
		}
		c.File(filepath.Join(distDir, "index.html"))
	})
}
