package response_test

import (
	"net/http/httptest"
	"strings"
	"testing"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
)

func TestOKEmptySliceAlwaysSerializesDataArray(t *testing.T) {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)

	response.OK(c, []string{})

	body := w.Body.String()
	if !strings.Contains(body, `"data":[]`) {
		t.Fatalf("expected empty slice to serialize as \"data\":[], got %s", body)
	}
}
