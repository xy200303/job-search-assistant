package toolbridge

import (
	"bufio"
	"context"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	iamcontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/iam/contract"
	bridgecontract "gitee.com/etvec/aether-pm-hub/backend/internal/module/toolbridge/contract"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/async"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/database"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/errs"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/response"
	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sse"
	"github.com/gin-gonic/gin"
)

const wsGUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

type peerConn struct {
	tenantID string
	userID   string
	deviceID string
	conn     net.Conn
	writeMu  sync.Mutex
}

func (p *peerConn) writeText(payload []byte) error {
	p.writeMu.Lock()
	defer p.writeMu.Unlock()
	_ = p.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
	return writeServerWSFrame(p.conn, 0x1, payload)
}

type Service struct {
	store       *database.Store
	iam         iamcontract.Service
	tickets     *bridgecontract.TicketGuard
	mu          sync.RWMutex
	peers       map[string]*peerConn // key: tenantID + ":" + deviceID
	waiters     map[string]chan map[string]any
	onlineCount atomic.Int64
}

var _ bridgecontract.Service = (*Service)(nil)

func NewService(store *database.Store, iamSvc iamcontract.Service) *Service {
	return &Service{
		store:   store,
		iam:     iamSvc,
		tickets: bridgecontract.NewTicketGuard(),
		peers:   make(map[string]*peerConn),
		waiters: make(map[string]chan map[string]any),
	}
}

func (s *Service) TicketGuard() *bridgecontract.TicketGuard {
	return s.tickets
}

func (s *Service) OnlineDesktopCount() int64 {
	return s.onlineCount.Load()
}

func (s *Service) InvokeDesktopTool(
	ctx context.Context,
	tenantID, userID, deviceID string,
	frame sse.DesktopBridgeFrame,
) (map[string]any, error) {
	if strings.HasPrefix(frame.ToolName, "pc_write_") {
		tkt := ""
		if frame.ConfirmTicketID != nil {
			tkt = *frame.ConfirmTicketID
		}
		if err := s.tickets.Consume(tkt, tenantID, userID, frame.ToolName, time.Now()); err != nil {
			return nil, err
		}
	}

	s.mu.RLock()
	peer := s.peers[tenantID+":"+deviceID]
	s.mu.RUnlock()
	if peer == nil {
		return nil, errs.New(http.StatusServiceUnavailable, 50310, "err.bridge.offline", "目标办公室电脑当前不在线", nil)
	}

	resCh := make(chan map[string]any, 1)
	s.mu.Lock()
	s.waiters[frame.CallID] = resCh
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		delete(s.waiters, frame.CallID)
		s.mu.Unlock()
	}()

	raw, _ := json.Marshal(frame)
	if err := peer.writeText(raw); err != nil {
		return nil, err
	}

	timeout := time.Duration(frame.TimeoutMs) * time.Millisecond
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	timer := time.NewTimer(timeout)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-timer.C:
		return nil, errs.New(http.StatusGatewayTimeout, 50410, "err.bridge.timeout", "桌面工具执行超时", nil)
	case out := <-resCh:
		return out, nil
	}
}

// HandleWS upgrades Electron Desktop reverse tool bridge connections (`GET /v1/bridge/ws`).
func (s *Service) HandleWS(c *gin.Context) {
	authHeader := strings.TrimSpace(c.GetHeader("Authorization"))
	token := strings.TrimSpace(strings.TrimPrefix(authHeader, "Bearer "))
	if token == "" {
		response.Fail(c, errs.ErrUnauthorized)
		return
	}
	ident, err := s.iam.VerifySession(c.Request.Context(), token)
	if err != nil || ident == nil {
		response.Fail(c, errs.ErrUnauthorized)
		return
	}

	deviceID := strings.TrimSpace(c.Query("device_id"))
	if deviceID == "" {
		deviceID = "default"
	}

	wsKey := strings.TrimSpace(c.GetHeader("Sec-WebSocket-Key"))
	if wsKey == "" {
		response.Fail(c, errs.New(http.StatusBadRequest, 40001, "err.param", "missing Sec-WebSocket-Key", nil))
		return
	}

	hijacker, ok := c.Writer.(http.Hijacker)
	if !ok {
		response.Fail(c, errs.New(http.StatusInternalServerError, 50000, "err.internal", "websocket hijack unsupported", nil))
		return
	}
	conn, rw, err := hijacker.Hijack()
	if err != nil {
		return
	}

	acceptHash := sha1.Sum([]byte(wsKey + wsGUID))
	acceptVal := base64.StdEncoding.EncodeToString(acceptHash[:])
	_, _ = rw.WriteString("HTTP/1.1 101 Switching Protocols\r\n" +
		"Upgrade: websocket\r\n" +
		"Connection: Upgrade\r\n" +
		"Sec-WebSocket-Accept: " + acceptVal + "\r\n\r\n")
	_ = rw.Flush()

	peerKey := ident.TenantID + ":" + deviceID
	peer := &peerConn{
		tenantID: ident.TenantID,
		userID:   ident.UserID,
		deviceID: deviceID,
		conn:     conn,
	}

	s.mu.Lock()
	if old, exists := s.peers[peerKey]; exists {
		_ = old.conn.Close()
	} else {
		s.onlineCount.Add(1)
	}
	s.peers[peerKey] = peer
	s.mu.Unlock()

	s.updateDevicePresence(ident.TenantID, deviceID, "online")

	async.Go(context.Background(), "desktop_bridge_read_loop", func(_ context.Context) {
		defer func() {
			_ = conn.Close()
			s.mu.Lock()
			if cur := s.peers[peerKey]; cur == peer {
				delete(s.peers, peerKey)
				s.onlineCount.Add(-1)
			}
			s.mu.Unlock()
			s.updateDevicePresence(ident.TenantID, deviceID, "offline")
		}()

		for {
			_ = conn.SetReadDeadline(time.Now().Add(90 * time.Second))
			opcode, payload, rErr := readClientWSFrame(rw)
			if rErr != nil {
				return
			}
			if opcode == 0x8 { // Close
				return
			}
			if opcode == 0x9 { // Ping -> Pong
				_ = writeServerWSFrame(conn, 0xA, payload)
				continue
			}
			if opcode == 0x1 {
				var msg map[string]any
				if json.Unmarshal(payload, &msg) == nil {
					if callID, ok := msg["call_id"].(string); ok && callID != "" {
						s.mu.RLock()
						ch := s.waiters[callID]
						s.mu.RUnlock()
						if ch != nil {
							select {
							case ch <- msg:
							default:
							}
						}
					}
				}
			}
		}
	})
}

func (s *Service) updateDevicePresence(tenantID, fingerprint, status string) {
	if s.store == nil || s.store.DB == nil {
		return
	}
	_ = s.store.DB.Exec(`
		UPDATE desktop_devices SET online_status = ?, last_heartbeat_at = NOW()
		WHERE tenant_id = ? AND (id::text = ? OR machine_fingerprint = ?)
	`, status, tenantID, fingerprint, fingerprint).Error
}

func writeServerWSFrame(w io.Writer, opcode byte, payload []byte) error {
	header := []byte{0x80 | opcode}
	n := len(payload)
	switch {
	case n < 126:
		header = append(header, byte(n))
	case n <= 65535:
		header = append(header, 126, byte(n>>8), byte(n))
	default:
		header = append(header, 127)
		var b [8]byte
		binary.BigEndian.PutUint64(b[:], uint64(n))
		header = append(header, b[:]...)
	}
	if _, err := w.Write(header); err != nil {
		return err
	}
	_, err := w.Write(payload)
	return err
}

func readClientWSFrame(r *bufio.ReadWriter) (byte, []byte, error) {
	var hdr [2]byte
	if _, err := io.ReadFull(r, hdr[:]); err != nil {
		return 0, nil, err
	}
	opcode := hdr[0] & 0x0F
	masked := (hdr[1] & 0x80) != 0
	length := int64(hdr[1] & 0x7F)
	switch length {
	case 126:
		var ext [2]byte
		if _, err := io.ReadFull(r, ext[:]); err != nil {
			return 0, nil, err
		}
		length = int64(binary.BigEndian.Uint16(ext[:]))
	case 127:
		var ext [8]byte
		if _, err := io.ReadFull(r, ext[:]); err != nil {
			return 0, nil, err
		}
		length = int64(binary.BigEndian.Uint64(ext[:]))
	}
	if length > 2<<20 {
		return 0, nil, errors.New("ws frame exceeds 2MiB control ceiling")
	}
	var maskKey [4]byte
	if masked {
		if _, err := io.ReadFull(r, maskKey[:]); err != nil {
			return 0, nil, err
		}
	}
	payload := make([]byte, length)
	if _, err := io.ReadFull(r, payload); err != nil {
		return 0, nil, err
	}
	if masked {
		for i := range payload {
			payload[i] ^= maskKey[i%4]
		}
	}
	return opcode, payload, nil
}
