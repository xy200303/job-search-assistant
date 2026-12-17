package middleware

import (
	"strings"
	"time"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/jwt"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/redisstore"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
)

const ctxSessionClaimsKey = "aether.jwt_claims"

// AuthSession verifies Bearer JWT signature AND enforces Redis session existence
// (`session:{channel}:{userID}:{jti}`) as the sole source of session validity.
func AuthSession(jwtSecret string, sessions *redisstore.Store) gin.HandlerFunc {
	return func(c *gin.Context) {
		// Allow pre-injected principal in unit tests when no Authorization header is sent.
		if _, exists := GetPrincipal(c); exists {
			c.Next()
			return
		}

		authHeader := strings.TrimSpace(c.GetHeader("Authorization"))
		if !strings.HasPrefix(authHeader, "Bearer ") {
			response.Fail(c, errs.ErrUnauthorized)
			c.Abort()
			return
		}
		rawToken := strings.TrimSpace(strings.TrimPrefix(authHeader, "Bearer "))
		claims, err := jwt.Verify(jwtSecret, rawToken, time.Now())
		if err != nil || sessions == nil {
			response.Fail(c, errs.ErrUnauthorized)
			c.Abort()
			return
		}

		sess, err := sessions.GetSession(c.Request.Context(), claims.Channel, claims.UserID, claims.JTI)
		if err != nil || sess == nil || sess.UserID != claims.UserID {
			response.Fail(c, errs.ErrUnauthorized)
			c.Abort()
			return
		}

		permMap := make(map[string]struct{}, len(sess.Permissions))
		for _, code := range sess.Permissions {
			permMap[code] = struct{}{}
		}

		SetPrincipal(c, &Principal{
			UserID:       sess.UserID,
			TenantID:     sess.TenantID,
			TenantCode:   sess.TenantCode,
			IsSuperAdmin: sess.IsSuperAdmin,
			LevelRank:    sess.LevelRank,
			RoleIDs:      sess.RoleIDs,
			Permissions:  permMap,
		})
		c.Set(ctxSessionClaimsKey, claims)
		c.Next()
	}
}

func GetSessionClaims(c *gin.Context) (*jwt.Claims, bool) {
	v, ok := c.Get(ctxSessionClaimsKey)
	if !ok {
		return nil, false
	}
	cl, ok := v.(*jwt.Claims)
	return cl, ok && cl != nil
}
