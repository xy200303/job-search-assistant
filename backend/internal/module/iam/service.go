package iam

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	iamcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/iam/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/config"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/jwt"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/redisstore"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sms"
	"github.com/casbin/casbin/v2"
	"github.com/casbin/casbin/v2/model"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
	"golang.org/x/crypto/bcrypt"
)

const SessionTTL = 24 * time.Hour

type Service struct {
	store    *database.Store
	sessions *redisstore.Store
	cfg      *config.Config
	enforcer *casbin.SyncedEnforcer
	sms      *sms.Sender
}

var _ iamcontract.Service = (*Service)(nil)

func NewService(store *database.Store, sessions *redisstore.Store, cfg *config.Config) (*Service, error) {
	m, err := model.NewModelFromString(`
[request_definition]
r = sub, obj, act

[policy_definition]
p = sub, obj, act

[policy_effect]
e = some(where (p.eft == allow))

[matchers]
m = r.sub == p.sub && r.obj == p.obj && r.act == p.act
`)
	if err != nil {
		return nil, err
	}
	enf, err := casbin.NewSyncedEnforcer(m)
	if err != nil {
		return nil, err
	}
	svc := &Service{
		store:    store,
		sessions: sessions,
		cfg:      cfg,
		enforcer: enf,
	}
	if store != nil && store.DB != nil {
		_ = svc.ReloadPolicies(context.Background())
	}
	return svc, nil
}

func (s *Service) WithSMSSender(sender *sms.Sender) *Service {
	s.sms = sender
	return s
}

// ReloadPolicies syncs sys_role_perms into Casbin using `role:<role_id>` subjects.
func (s *Service) ReloadPolicies(ctx context.Context) error {
	if s.store == nil || s.store.DB == nil {
		return nil
	}
	type rpRow struct {
		RoleID   string `gorm:"column:role_id"`
		PermCode string `gorm:"column:perm_code"`
	}
	var rows []rpRow
	if err := s.store.DB.WithContext(ctx).Raw(`SELECT role_id::text AS role_id, perm_code FROM sys_role_perms`).Scan(&rows).Error; err != nil {
		return err
	}
	s.enforcer.ClearPolicy()
	for _, r := range rows {
		_, _ = s.enforcer.AddPolicy("role:"+r.RoleID, r.PermCode, "exec")
	}
	return nil
}

func (s *Service) Enforcer() *casbin.SyncedEnforcer {
	return s.enforcer
}

type LoginResult struct {
	AccessToken   string          `json:"access_token"`
	ExpiresIn     int             `json:"expires_in"`
	User          UserBootDTO     `json:"user"`
	Tenant        TenantBootDTO   `json:"tenant"`
	WalletBalance decimal.Decimal `json:"wallet_balance"`
	MultiTenant   bool            `json:"multi_tenant"`
}

type UserBootDTO struct {
	ID           string   `json:"id"`
	Phone        string   `json:"phone"`
	Name         string   `json:"name"`
	Locale       string   `json:"locale"`
	OrgName      string   `json:"org_name"`
	PostName     string   `json:"post_name"`
	IsSuperAdmin bool     `json:"is_super_admin"`
	RoleCodes    []string `json:"role_codes"`
	Permissions  []string `json:"permissions"`
}

type TenantBootDTO struct {
	ID       string `json:"id"`
	Code     string `json:"code"`
	Name     string `json:"name"`
	PlanCode string `json:"plan_code"`
	Status   string `json:"status"`
}

func (s *Service) LoginByPassword(ctx context.Context, phone, password, channel string) (*LoginResult, error) {
	if s.store == nil || s.store.DB == nil {
		return nil, errs.New(http.StatusServiceUnavailable, 50300, "err.internal", "database not ready", nil)
	}
	phone = strings.TrimSpace(phone)
	if channel == "" {
		channel = "web"
	}

	type userRow struct {
		ID           string `gorm:"column:id"`
		TenantID     string `gorm:"column:tenant_id"`
		Phone        string `gorm:"column:phone"`
		Name         string `gorm:"column:name"`
		PasswordHash string `gorm:"column:password_hash"`
		Locale       string `gorm:"column:locale"`
		UserStatus   string `gorm:"column:user_status"`
		OrgName      string `gorm:"column:org_name"`
		PostName     string `gorm:"column:post_name"`
		TenantCode   string `gorm:"column:tenant_code"`
		TenantName   string `gorm:"column:tenant_name"`
		PlanCode     string `gorm:"column:plan_code"`
		TenantStatus string `gorm:"column:tenant_status"`
	}
	var u userRow
	err := s.store.DB.WithContext(ctx).Raw(`
		SELECT u.id::text AS id, u.tenant_id::text AS tenant_id, u.phone, u.name, u.password_hash, u.locale,
		       u.status AS user_status,
		       COALESCE(o.name, '集团总部') AS org_name,
		       COALESCE(p.name, '') AS post_name,
		       t.code AS tenant_code, t.name AS tenant_name, t.plan_code, t.status AS tenant_status
		FROM users u
		JOIN tenants t ON t.id = u.tenant_id
		LEFT JOIN org_units o ON o.id = u.primary_org_id
		LEFT JOIN sys_posts p ON p.id = u.post_id
		WHERE u.phone = ?
		LIMIT 1
	`, phone).Scan(&u).Error
	if err != nil || u.ID == "" {
		return nil, errs.New(http.StatusUnauthorized, 40101, "err.auth.invalid_credentials", "手机号或密码错误", nil)
	}
	if u.UserStatus != "active" || u.TenantStatus != "active" {
		return nil, errs.New(http.StatusForbidden, 40310, "err.auth.account_disabled", "账号或所属企业已停用", nil)
	}
	if s.cfg.DeploymentMode == config.ModeStandalone && u.TenantCode != s.cfg.DefaultTenantCode {
		return nil, errs.ErrTenantMismatch
	}
	if bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(password)) != nil {
		return nil, errs.New(http.StatusUnauthorized, 40101, "err.auth.invalid_credentials", "手机号或密码错误", nil)
	}

	roleIDs, roleCodes, isSuper, minRank, perms, err := s.loadUserRBAC(ctx, u.ID)
	if err != nil {
		return nil, err
	}

	jti := uuid.NewString()
	now := time.Now()
	sessPayload := redisstore.SessionPayload{
		UserID:       u.ID,
		TenantID:     u.TenantID,
		TenantCode:   u.TenantCode,
		Channel:      channel,
		Name:         u.Name,
		Locale:       u.Locale,
		IsSuperAdmin: isSuper,
		LevelRank:    minRank,
		RoleIDs:      roleIDs,
		Permissions:  perms,
	}
	if err := s.sessions.SaveSession(ctx, channel, u.ID, jti, sessPayload, SessionTTL); err != nil {
		return nil, err
	}

	token, err := jwt.Sign(s.cfg.JWTSecret, jwt.Claims{
		UserID:     u.ID,
		TenantID:   u.TenantID,
		TenantCode: u.TenantCode,
		Channel:    channel,
		JTI:        jti,
		IssuedAt:   now.Unix(),
		ExpiresAt:  now.Add(SessionTTL).Unix(),
	})
	if err != nil {
		return nil, err
	}

	bal := s.queryWalletBalance(ctx, u.TenantID)

	return &LoginResult{
		AccessToken: token,
		ExpiresIn:   int(SessionTTL.Seconds()),
		User: UserBootDTO{
			ID:           u.ID,
			Phone:        u.Phone,
			Name:         u.Name,
			Locale:       u.Locale,
			OrgName:      u.OrgName,
			PostName:     u.PostName,
			IsSuperAdmin: isSuper,
			RoleCodes:    roleCodes,
			Permissions:  perms,
		},
		Tenant: TenantBootDTO{
			ID:       u.TenantID,
			Code:     u.TenantCode,
			Name:     u.TenantName,
			PlanCode: u.PlanCode,
			Status:   u.TenantStatus,
		},
		WalletBalance: bal,
		MultiTenant:   s.cfg.DeploymentMode == config.ModeSaaS,
	}, nil
}

func (s *Service) GetBootContext(ctx context.Context, userID string, activeTenantID string) (*LoginResult, []TenantBootDTO, error) {
	type userRow struct {
		ID           string `gorm:"column:id"`
		TenantID     string `gorm:"column:tenant_id"`
		Phone        string `gorm:"column:phone"`
		Name         string `gorm:"column:name"`
		Locale       string `gorm:"column:locale"`
		OrgName      string `gorm:"column:org_name"`
		PostName     string `gorm:"column:post_name"`
		TenantCode   string `gorm:"column:tenant_code"`
		TenantName   string `gorm:"column:tenant_name"`
		PlanCode     string `gorm:"column:plan_code"`
		TenantStatus string `gorm:"column:tenant_status"`
	}
	var u userRow
	err := s.store.DB.WithContext(ctx).Raw(`
		SELECT u.id::text AS id, u.tenant_id::text AS tenant_id, u.phone, u.name, u.locale,
		       COALESCE(o.name, '集团总部') AS org_name,
		       COALESCE(p.name, '') AS post_name,
		       t.code AS tenant_code, t.name AS tenant_name, t.plan_code, t.status AS tenant_status
		FROM users u
		JOIN tenants t ON t.id = u.tenant_id
		LEFT JOIN org_units o ON o.id = u.primary_org_id
		LEFT JOIN sys_posts p ON p.id = u.post_id
		WHERE u.id = ?
	`, userID).Scan(&u).Error
	if err != nil || u.ID == "" {
		return nil, nil, errs.ErrUnauthorized
	}

	_, roleCodes, isSuper, _, perms, err := s.loadUserRBAC(ctx, u.ID)
	if err != nil {
		return nil, nil, err
	}

	targetTenant := TenantBootDTO{
		ID:       u.TenantID,
		Code:     u.TenantCode,
		Name:     u.TenantName,
		PlanCode: u.PlanCode,
		Status:   u.TenantStatus,
	}
	if isSuper && activeTenantID != "" && activeTenantID != u.TenantID {
		var tRow TenantBootDTO
		if s.store.DB.WithContext(ctx).Raw(`SELECT id::text AS id, code, name, plan_code, status FROM tenants WHERE id = ?`, activeTenantID).Scan(&tRow).Error == nil && tRow.ID != "" {
			targetTenant = tRow
		}
	}

	var allTenants []TenantBootDTO
	if isSuper && s.cfg.DeploymentMode == config.ModeSaaS {
		_ = s.store.DB.WithContext(ctx).Raw(`SELECT id::text AS id, code, name, plan_code, status FROM tenants ORDER BY created_at ASC`).Scan(&allTenants).Error
	}

	bal := s.queryWalletBalance(ctx, targetTenant.ID)
	return &LoginResult{
		User: UserBootDTO{
			ID:           u.ID,
			Phone:        u.Phone,
			Name:         u.Name,
			Locale:       u.Locale,
			OrgName:      u.OrgName,
			PostName:     u.PostName,
			IsSuperAdmin: isSuper,
			RoleCodes:    roleCodes,
			Permissions:  perms,
		},
		Tenant:        targetTenant,
		WalletBalance: bal,
		MultiTenant:   s.cfg.DeploymentMode == config.ModeSaaS,
	}, allTenants, nil
}

func (s *Service) VerifySession(ctx context.Context, accessToken string) (*iamcontract.UserIdentity, error) {
	claims, err := jwt.Verify(s.cfg.JWTSecret, accessToken, time.Now())
	if err != nil {
		return nil, errs.ErrUnauthorized
	}
	sess, err := s.sessions.GetSession(ctx, claims.Channel, claims.UserID, claims.JTI)
	if err != nil || sess == nil {
		return nil, errs.ErrUnauthorized
	}
	return &iamcontract.UserIdentity{
		UserID:       sess.UserID,
		TenantID:     sess.TenantID,
		TenantCode:   sess.TenantCode,
		Name:         sess.Name,
		Locale:       sess.Locale,
		IsSuperAdmin: sess.IsSuperAdmin,
		RoleIDs:      sess.RoleIDs,
		Permissions:  sess.Permissions,
	}, nil
}

func (s *Service) ResolveExternalIdentity(ctx context.Context, tenantID, userID, connectorCode string) (string, error) {
	var mask string
	err := s.store.DB.WithContext(ctx).Raw(`
		SELECT account_mask FROM user_connector_credentials
		WHERE tenant_id = ? AND user_id = ? AND connector_code = ? AND session_status = 'valid'
		LIMIT 1
	`, tenantID, userID, connectorCode).Scan(&mask).Error
	if err != nil {
		return "", fmt.Errorf("resolve connector identity: %w", err)
	}
	return mask, nil
}

func (s *Service) loadUserRBAC(ctx context.Context, userID string) (roleIDs []string, roleCodes []string, isSuper bool, minRank int, perms []string, err error) {
	type rRow struct {
		ID        string `gorm:"column:id"`
		Code      string `gorm:"column:code"`
		LevelRank int    `gorm:"column:level_rank"`
	}
	var roles []rRow
	if err = s.store.DB.WithContext(ctx).Raw(`
		SELECT r.id::text AS id, r.code, r.level_rank
		FROM user_roles ur
		JOIN sys_roles r ON r.id = ur.role_id
		WHERE ur.user_id = ? AND r.status = 'enabled'
	`, userID).Scan(&roles).Error; err != nil {
		return nil, nil, false, 99, nil, err
	}

	minRank = 99
	for _, r := range roles {
		roleIDs = append(roleIDs, r.ID)
		roleCodes = append(roleCodes, r.Code)
		if r.Code == "super_admin" {
			isSuper = true
		}
		if r.LevelRank < minRank {
			minRank = r.LevelRank
		}
	}

	if len(roleIDs) > 0 {
		if err = s.store.DB.WithContext(ctx).Raw(`
			SELECT DISTINCT perm_code FROM sys_role_perms WHERE role_id IN ?
		`, roleIDs).Scan(&perms).Error; err != nil {
			return nil, nil, false, minRank, nil, err
		}
	}

	if s.cfg.DeploymentMode == config.ModeStandalone {
		filtered := make([]string, 0, len(perms))
		for _, p := range perms {
			if !strings.HasPrefix(p, "platform.tenant.") {
				filtered = append(filtered, p)
			}
		}
		perms = filtered
	}
	return roleIDs, roleCodes, isSuper, minRank, perms, nil
}

func (s *Service) queryWalletBalance(ctx context.Context, tenantID string) decimal.Decimal {
	var raw string
	_ = s.store.DB.WithContext(ctx).Raw(`SELECT COALESCE(balance_points::text, '0') FROM tenant_wallets WHERE tenant_id = ?`, tenantID).Scan(&raw).Error
	d, err := decimal.NewFromString(raw)
	if err != nil {
		return decimal.Zero
	}
	return d.Round(2)
}
