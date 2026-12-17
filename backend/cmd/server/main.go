package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/redisstore"
	"gitee.com/etvec/aether-pm-hub/backend/internal/router"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{
		Level: slog.LevelInfo,
	}))
	slog.SetDefault(logger)

	cfg, err := config.LoadFromEnv()
	if err != nil {
		slog.Error("invalid server configuration", slog.String("error", err.Error()))
		os.Exit(1)
	}

	bootCtx, bootCancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer bootCancel()

	var dbStore *database.Store
	if cfg.DatabaseDSN != "" {
		dbStore, err = database.OpenAndMigrate(bootCtx, cfg.DatabaseDSN)
		if err != nil {
			slog.Error("database migration failed", slog.String("error", err.Error()))
			os.Exit(1)
		}
		if err := database.SeedBaseline(bootCtx, dbStore, cfg); err != nil {
			slog.Error("database baseline seed failed", slog.String("error", err.Error()))
			os.Exit(1)
		}
		slog.Info("postgresql migrations & baseline seed ready")
	}

	var sessions *redisstore.Store
	if cfg.RedisAddr != "" {
		sessions, err = redisstore.NewRedis(cfg.RedisAddr, cfg.RedisPassword, cfg.RedisDB)
		if err != nil {
			slog.Error("redis connection failed", slog.String("error", err.Error()))
			os.Exit(1)
		}
		slog.Info("redis session store ready", slog.String("addr", cfg.RedisAddr))
	} else {
		sessions = redisstore.NewMemory()
	}

	engine, ctr := router.WireWithDeps(cfg, dbStore, sessions)
	srv := &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           engine,
		ReadHeaderTimeout: 10 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	if ctr != nil && ctr.SchedulerSvc != nil {
		ctr.SchedulerSvc.Start(ctx)
	}
	if ctr != nil && ctr.BillingSvc != nil {
		ctr.BillingSvc.Start(ctx)
	}
	if ctr != nil && ctr.AssistantSvc != nil {
		ctr.AssistantSvc.Start(ctx)
	}

	go func() {
		slog.Info("aether-pm-hub server listening",
			slog.String("addr", cfg.HTTPAddr),
			slog.String("mode", string(cfg.DeploymentMode)),
		)
		if listenErr := srv.ListenAndServe(); listenErr != nil && !errors.Is(listenErr, http.ErrServerClosed) {
			slog.Error("http server error", slog.String("error", listenErr.Error()))
			os.Exit(1)
		}
	}()

	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdownCtx)
	slog.Info("aether-pm-hub server stopped")
}
