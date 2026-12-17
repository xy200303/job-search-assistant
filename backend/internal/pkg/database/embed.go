package database

import (
	"database/sql"
	"embed"

	"github.com/pressly/goose/v3"
	"gorm.io/gorm"
)

//go:embed migrations/*.sql
var MigrationsFS embed.FS

// RunMigrations applies embedded Goose migrations in forward-only order.
func RunMigrations(sqlDB *sql.DB) error {
	goose.SetBaseFS(MigrationsFS)
	if err := goose.SetDialect("postgres"); err != nil {
		return err
	}
	return goose.Up(sqlDB, "migrations")
}

// Store wraps GORM DB handle for domain repositories.
type Store struct {
	DB *gorm.DB
}
