package response

import (
	"net/http"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"github.com/gin-gonic/gin"
)

const (
	DefaultPage     = 1
	DefaultPageSize = 20
	MaxPageSize     = 200
)

type Envelope[T any] struct {
	Code    int    `json:"code"`
	ErrKey  string `json:"err_key,omitempty"`
	Message string `json:"message,omitempty"`
	Data    T      `json:"data"`
}

type PageQuery struct {
	Page      int    `form:"page"`
	PageSize  int    `form:"page_size"`
	SortBy    string `form:"sort_by"`
	SortOrder string `form:"sort_order"`
}

func (q *PageQuery) Normalize() {
	if q.Page < 1 {
		q.Page = DefaultPage
	}
	if q.PageSize < 1 {
		q.PageSize = DefaultPageSize
	}
	if q.PageSize > MaxPageSize {
		q.PageSize = MaxPageSize
	}
	if q.SortOrder != "asc" && q.SortOrder != "desc" {
		q.SortOrder = "desc"
	}
}

func (q *PageQuery) Offset() int {
	q.Normalize()
	return (q.Page - 1) * q.PageSize
}

type PageResult[T any] struct {
	List     []T   `json:"list"`
	Total    int64 `json:"total"`
	Page     int   `json:"page"`
	PageSize int   `json:"page_size"`
}

func (q *PageQuery) PageOfBytes() (int, int) {
	q.Normalize()
	return q.Page, q.PageSize
}

func PageOf[T any](q PageQuery, list []T, total int64) PageResult[T] {
	q.Normalize()
	if list == nil {
		list = make([]T, 0)
	}
	return PageResult[T]{
		List:     list,
		Total:    total,
		Page:     q.Page,
		PageSize: q.PageSize,
	}
}

func OK[T any](c *gin.Context, data T) {
	c.JSON(http.StatusOK, Envelope[T]{
		Code: 0,
		Data: data,
	})
}

func Fail(c *gin.Context, err error) {
	if appErr, ok := err.(*errs.Error); ok {
		c.JSON(appErr.HTTPStatus, gin.H{
			"code":    appErr.Code,
			"err_key": appErr.ErrKey,
			"params":  appErr.Params,
			"message": appErr.Message,
		})
		return
	}
	c.JSON(http.StatusInternalServerError, gin.H{
		"code":    50000,
		"err_key": "err.internal",
		"message": "internal server error",
	})
}
