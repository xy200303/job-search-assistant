package gotenberg

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"strings"
	"time"
)

// Converter abstracts Gotenberg 8 LibreOffice -> PDF conversion over internal container network.
type Converter interface {
	Enabled() bool
	ConvertOfficeToPDF(ctx context.Context, fileName string, rawBytes []byte) ([]byte, error)
}

type Client struct {
	BaseURL string
	httpc   *http.Client
}

func NewClient(baseURL string) *Client {
	return &Client{
		BaseURL: strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		httpc:   &http.Client{Timeout: 45 * time.Second},
	}
}

func (c *Client) Enabled() bool {
	return c != nil && strings.HasPrefix(c.BaseURL, "http")
}

func (c *Client) ConvertOfficeToPDF(ctx context.Context, fileName string, rawBytes []byte) ([]byte, error) {
	if !c.Enabled() {
		return nil, fmt.Errorf("gotenberg is not configured")
	}
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	if fileName == "" {
		fileName = "document.docx"
	}
	part, err := mw.CreateFormFile("files", fileName)
	if err != nil {
		return nil, err
	}
	if _, err := part.Write(rawBytes); err != nil {
		return nil, err
	}
	if err := mw.Close(); err != nil {
		return nil, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.BaseURL+"/forms/libreoffice/convert", &buf)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", mw.FormDataContentType())

	resp, err := c.httpc.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		msg, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<10))
		return nil, fmt.Errorf("gotenberg HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(msg)))
	}
	return io.ReadAll(io.LimitReader(resp.Body, 50<<20))
}
