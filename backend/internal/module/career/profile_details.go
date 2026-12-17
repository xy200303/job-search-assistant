package career

import (
	"bytes"
	"context"
	"image"
	"image/jpeg"
	_ "image/png"
	"log/slog"
	"net/http"
	"strings"
	"unicode/utf8"

	filecontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/file/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"github.com/gin-gonic/gin"
)

type ProfileDetails struct {
	Name     string          `json:"name"`
	Phone    string          `json:"phone"`
	Email    string          `json:"email"`
	City     string          `json:"city"`
	Target   string          `json:"target"`
	Summary  string          `json:"summary"`
	Skills   string          `json:"skills"`
	Awards   string          `json:"awards"`
	Work     []Experience    `json:"work,omitempty"`
	Projects []Experience    `json:"projects,omitempty"`
	Social   []SocialAccount `json:"social,omitempty"`
}

type Experience struct {
	Name        string `json:"name"`
	Role        string `json:"role"`
	Period      string `json:"period"`
	Description string `json:"description"`
	Link        string `json:"link"`
}

type SocialAccount struct {
	Platform string `json:"platform"`
	Account  string `json:"account"`
}

func bounded(limit int, fields ...*string) bool {
	for _, field := range fields {
		*field = strings.TrimSpace(*field)
		if utf8.RuneCountInString(*field) > limit || strings.ContainsRune(*field, 0) {
			return false
		}
	}
	return true
}

func (details *ProfileDetails) valid() bool {
	if !bounded(128, &details.Name, &details.Phone, &details.City, &details.Target) || !bounded(254, &details.Email) || !bounded(4000, &details.Summary, &details.Skills, &details.Awards) || len(details.Social) > 20 {
		return false
	}
	for _, entries := range [][]Experience{details.Work, details.Projects} {
		if len(entries) > 30 {
			return false
		}
		for index := range entries {
			entry := &entries[index]
			if !bounded(128, &entry.Name, &entry.Role, &entry.Period) || !bounded(512, &entry.Link) || !bounded(4000, &entry.Description) || entry.Name+entry.Role+entry.Period+entry.Description+entry.Link == "" {
				return false
			}
		}
	}
	for index := range details.Social {
		account := &details.Social[index]
		if !bounded(64, &account.Platform) || !bounded(512, &account.Account) || account.Account == "" {
			return false
		}
	}
	return true
}

func portraitBytes(raw []byte) ([]byte, error) {
	invalid := badRequest("err.career.profile.invalid_photo", "请使用不超过 2 MB、800 万像素的 PNG 或 JPEG 照片")
	if len(raw) > 2<<20 {
		return nil, invalid
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || (format != "jpeg" && format != "png") || int64(config.Width)*int64(config.Height) > 8000000 {
		return nil, invalid
	}
	photo, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, invalid
	}
	var output bytes.Buffer
	if err = jpeg.Encode(&output, photo, &jpeg.Options{Quality: 90}); err != nil {
		return nil, invalid
	}
	return output.Bytes(), nil
}

func (s *Service) savePortrait(ctx context.Context, tenantID, userID string, raw []byte) (string, error) {
	if len(raw) == 0 {
		return "", nil
	}
	data, err := portraitBytes(raw)
	if err != nil {
		return "", err
	}
	if s.files == nil {
		return "", badRequest("err.file.unavailable", "文件服务暂不可用")
	}
	saved, err := s.files.SaveFile(ctx, filecontract.SaveInput{TenantID: tenantID, UserID: userID, Scene: "agent_input", SourceKind: "upload", FileName: "portrait.jpg", MimeType: "image/jpeg", Data: data})
	if err != nil {
		return "", internalError(err)
	}
	return saved.FileID, nil
}

func (s *Service) removePortrait(ctx context.Context, tenantID, fileID string) {
	if s.files == nil || s.files.DeleteFile(context.WithoutCancel(ctx), tenantID, fileID) != nil {
		slog.Warn("career portrait cleanup failed")
	}
}

func (h *Handler) ProfilePhoto(c *gin.Context) {
	tenantID, userID, err := h.actor(c)
	if err != nil {
		response.Fail(c, err)
		return
	}
	ctx := c.Request.Context()
	profile, err := h.svc.GetProfile(ctx, tenantID, userID)
	if err != nil {
		response.Fail(c, err)
		return
	}
	if !profile.HasPhoto || h.svc.files == nil {
		response.Fail(c, notFound("未设置简历照片"))
		return
	}
	_, data, err := h.svc.files.ReadFile(ctx, tenantID, profile.photoID)
	if err != nil {
		response.Fail(c, notFound("无法读取简历照片"))
		return
	}
	c.Header("Cache-Control", "private, no-store")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Data(http.StatusOK, "image/jpeg", data)
}
