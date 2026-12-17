package redisstore

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"sync"
	"time"

	"github.com/redis/go-redis/v9"
)

type SessionPayload struct {
	UserID       string   `json:"user_id"`
	TenantID     string   `json:"tenant_id"`
	TenantCode   string   `json:"tenant_code"`
	Channel      string   `json:"channel"`
	Name         string   `json:"name"`
	Locale       string   `json:"locale"`
	IsSuperAdmin bool     `json:"is_super_admin"`
	LevelRank    int      `json:"level_rank"`
	RoleIDs      []string `json:"role_ids"`
	Permissions  []string `json:"permissions"`
}

// Store implements the single-source-of-truth session registry (`session:{channel}:{userID}:{jti}`).
// Uses Redis 8 in production/dev, with an automatic in-memory fallback for zero-dependency unit tests.
type Store struct {
	rdb *redis.Client
	mu  sync.RWMutex
	mem map[string]memEntry
}

type memEntry struct {
	raw       string
	expiresAt time.Time
}

func NewRedis(addr, password string, db int) (*Store, error) {
	rdb := redis.NewClient(&redis.Options{
		Addr:         addr,
		Password:     password,
		DB:           db,
		DialTimeout:  3 * time.Second,
		ReadTimeout:  3 * time.Second,
		WriteTimeout: 3 * time.Second,
	})
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := rdb.Ping(ctx).Err(); err != nil {
		_ = rdb.Close()
		return nil, fmt.Errorf("ping redis %s: %w", addr, err)
	}
	return &Store{rdb: rdb}, nil
}

func NewMemory() *Store {
	return &Store{
		mem: make(map[string]memEntry),
	}
}

func (s *Store) Ping(ctx context.Context) error {
	if s.rdb != nil {
		return s.rdb.Ping(ctx).Err()
	}
	return nil
}

// SetEphemeral stores a short-lived single-purpose token (e.g., OAuth state or WeChat bind ticket).
func (s *Store) SetEphemeral(ctx context.Context, key, val string, ttl time.Duration) error {
	if s.rdb != nil {
		return s.rdb.Set(ctx, key, val, ttl).Err()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.mem[key] = memEntry{raw: val, expiresAt: time.Now().Add(ttl)}
	return nil
}

// PopEphemeral atomically reads and deletes a single-use token to prevent CSRF / replay.
func (s *Store) PopEphemeral(ctx context.Context, key string) (string, error) {
	if s.rdb != nil {
		val, err := s.rdb.GetDel(ctx, key).Result()
		if err != nil {
			return "", err
		}
		return val, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	ent, ok := s.mem[key]
	delete(s.mem, key)
	if !ok || time.Now().After(ent.expiresAt) {
		return "", redis.Nil
	}
	return ent.raw, nil
}

// GetEphemeral reads a short-lived value without deleting it.
func (s *Store) GetEphemeral(ctx context.Context, key string) (string, error) {
	if s.rdb != nil {
		return s.rdb.Get(ctx, key).Result()
	}
	s.mu.RLock()
	ent, ok := s.mem[key]
	s.mu.RUnlock()
	if !ok || time.Now().After(ent.expiresAt) {
		return "", redis.Nil
	}
	return ent.raw, nil
}

// ExistsEphemeral checks whether a short-lived cooldown/lock key is still active.
func (s *Store) ExistsEphemeral(ctx context.Context, key string) (bool, error) {
	if s.rdb != nil {
		n, err := s.rdb.Exists(ctx, key).Result()
		return n > 0, err
	}
	s.mu.RLock()
	ent, ok := s.mem[key]
	s.mu.RUnlock()
	return ok && time.Now().Before(ent.expiresAt), nil
}

// IncrEphemeral increments an integer counter key and assigns `ttl` when created.
func (s *Store) IncrEphemeral(ctx context.Context, key string, ttl time.Duration) (int64, error) {
	if s.rdb != nil {
		n, err := s.rdb.Incr(ctx, key).Result()
		if err != nil {
			return 0, err
		}
		if n == 1 {
			_ = s.rdb.Expire(ctx, key, ttl).Err()
		}
		return n, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	ent, ok := s.mem[key]
	var cur int64
	exp := now.Add(ttl)
	if ok && now.Before(ent.expiresAt) {
		cur, _ = strconv.ParseInt(ent.raw, 10, 64)
		exp = ent.expiresAt
	}
	cur++
	s.mem[key] = memEntry{raw: strconv.FormatInt(cur, 10), expiresAt: exp}
	return cur, nil
}

// DelEphemeral deletes one or more ephemeral keys.
func (s *Store) DelEphemeral(ctx context.Context, keys ...string) error {
	if len(keys) == 0 {
		return nil
	}
	if s.rdb != nil {
		return s.rdb.Del(ctx, keys...).Err()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, k := range keys {
		delete(s.mem, k)
	}
	return nil
}

func sessionKey(channel, userID, jti string) string {
	if channel == "" {
		channel = "web"
	}
	return fmt.Sprintf("session:%s:%s:%s", channel, userID, jti)
}

func (s *Store) SaveSession(ctx context.Context, channel, userID, jti string, payload SessionPayload, ttl time.Duration) error {
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	key := sessionKey(channel, userID, jti)
	if s.rdb != nil {
		return s.rdb.Set(ctx, key, string(raw), ttl).Err()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.mem[key] = memEntry{raw: string(raw), expiresAt: time.Now().Add(ttl)}
	return nil
}

func (s *Store) GetSession(ctx context.Context, channel, userID, jti string) (*SessionPayload, error) {
	key := sessionKey(channel, userID, jti)
	var raw string
	if s.rdb != nil {
		val, err := s.rdb.Get(ctx, key).Result()
		if err != nil {
			return nil, err
		}
		raw = val
	} else {
		s.mu.RLock()
		ent, ok := s.mem[key]
		s.mu.RUnlock()
		if !ok || time.Now().After(ent.expiresAt) {
			return nil, redis.Nil
		}
		raw = ent.raw
	}
	var out SessionPayload
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return nil, err
	}
	return &out, nil
}

func (s *Store) DeleteSession(ctx context.Context, channel, userID, jti string) error {
	key := sessionKey(channel, userID, jti)
	if s.rdb != nil {
		return s.rdb.Del(ctx, key).Err()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.mem, key)
	return nil
}

// RevokeUserSessions immediately destroys all active sessions of a user across all channels.
func (s *Store) RevokeUserSessions(ctx context.Context, userID string) error {
	if userID == "" {
		return nil
	}
	if s.rdb != nil {
		pattern := fmt.Sprintf("session:*:%s:*", userID)
		var cursor uint64
		for {
			keys, next, err := s.rdb.Scan(ctx, cursor, pattern, 100).Result()
			if err != nil {
				return err
			}
			if len(keys) > 0 {
				if err := s.rdb.Del(ctx, keys...).Err(); err != nil {
					return err
				}
			}
			cursor = next
			if cursor == 0 {
				break
			}
		}
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	needle := ":" + userID + ":"
	for k := range s.mem {
		if containsSubstr(k, needle) {
			delete(s.mem, k)
		}
	}
	return nil
}

// RevokeTenantSessions destroys all active sessions belonging to a suspended tenant.
func (s *Store) RevokeTenantSessions(ctx context.Context, tenantID string) error {
	if tenantID == "" {
		return nil
	}
	if s.rdb != nil {
		var cursor uint64
		for {
			keys, next, err := s.rdb.Scan(ctx, cursor, "session:*:*:*", 100).Result()
			if err != nil {
				return err
			}
			for _, k := range keys {
				raw, gErr := s.rdb.Get(ctx, k).Result()
				if gErr != nil {
					continue
				}
				var p SessionPayload
				if json.Unmarshal([]byte(raw), &p) == nil && p.TenantID == tenantID {
					_ = s.rdb.Del(ctx, k).Err()
				}
			}
			cursor = next
			if cursor == 0 {
				break
			}
		}
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for k, ent := range s.mem {
		var p SessionPayload
		if json.Unmarshal([]byte(ent.raw), &p) == nil && p.TenantID == tenantID {
			delete(s.mem, k)
		}
	}
	return nil
}

func containsSubstr(s, sub string) bool {
	if len(sub) > len(s) {
		return false
	}
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}
