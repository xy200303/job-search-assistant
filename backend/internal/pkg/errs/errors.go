package errs

import "net/http"

// Error represents the unified i18n-friendly error contract across Web, Desktop, and App.
type Error struct {
	HTTPStatus int            `json:"-"`
	Code       int            `json:"code"`
	ErrKey     string         `json:"err_key"`
	Params     map[string]any `json:"params,omitempty"`
	Message    string         `json:"message"`
}

func (e *Error) Error() string {
	return e.Message
}

func New(httpStatus, code int, errKey, message string, params map[string]any) *Error {
	return &Error{
		HTTPStatus: httpStatus,
		Code:       code,
		ErrKey:     errKey,
		Params:     params,
		Message:    message,
	}
}

var (
	ErrUnauthorized     = New(http.StatusUnauthorized, 40100, "err.auth.unauthorized", "unauthorized session", nil)
	ErrTenantMissing    = New(http.StatusForbidden, 40301, "err.tenant.missing", "tenant context required", nil)
	ErrTenantMismatch   = New(http.StatusForbidden, 40302, "err.tenant.mismatch", "cross-tenant access denied", nil)
	ErrForbidden        = New(http.StatusForbidden, 40303, "err.perm.forbidden", "permission denied", nil)
	ErrPrivEscalation   = New(http.StatusForbidden, 40304, "err.perm.escalation", "privilege escalation denied", nil)
	ErrInvalidSignature = New(http.StatusUnauthorized, 40102, "err.webhook.signature", "invalid webhook signature or replay detected", nil)
	ErrTicketInvalid    = New(http.StatusForbidden, 40305, "err.ticket.invalid", "confirm ticket invalid, expired, or already consumed", nil)
)
