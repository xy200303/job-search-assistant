package redisstore

import (
	"context"
	"errors"

	"gitee.com/etvec/aether-pm-hub/backend/internal/pkg/sms"
	"github.com/redis/go-redis/v9"
)

var reserveSMS = redis.NewScript(`
if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
if tonumber(redis.call('GET', KEYS[2]) or '0') >= 10 then return 0 end
if tonumber(redis.call('GET', KEYS[3]) or '0') >= 60 then return 0 end
if redis.call('INCR', KEYS[2]) == 1 then redis.call('EXPIRE', KEYS[2], 86400) end
if redis.call('INCR', KEYS[3]) == 1 then redis.call('EXPIRE', KEYS[3], 60) end
redis.call('SET', KEYS[1], '1', 'EX', ARGV[1])
return 1`)

var saveSMS = redis.NewScript(`
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
redis.call('DEL', KEYS[2])
return 1`)

var consumeSMS = redis.NewScript(`
local expected = redis.call('GET', KEYS[1])
if not expected then return 0 end
if expected == ARGV[1] then
 redis.call('DEL', KEYS[1], KEYS[2]); return 1
end
local attempts = redis.call('INCR', KEYS[2])
if attempts == 1 then redis.call('EXPIRE', KEYS[2], ARGV[3]) end
if attempts >= tonumber(ARGV[2]) then redis.call('DEL', KEYS[1], KEYS[2]) end
return 0`)

func (store *Store) ReserveSMS(ctx context.Context, subject string) (bool, error) {
	if store == nil || store.rdb == nil {
		return false, errors.New("SMS requires Redis")
	}
	allowed, err := reserveSMS.Run(ctx, store.rdb, []string{sms.SendRedisKey(subject), "sms:daily:" + subject, "sms:global:minute"}, int(sms.SendCooldown.Seconds())).Int()
	return allowed == 1, err
}

func (store *Store) SaveSMS(ctx context.Context, subject, digest string) error {
	if store == nil || store.rdb == nil {
		return errors.New("SMS requires Redis")
	}
	return saveSMS.Run(ctx, store.rdb, []string{sms.CodeRedisKey(subject), sms.AttemptRedisKey(subject)}, digest, int(sms.CodeTTL.Seconds())).Err()
}

func (store *Store) ConsumeSMS(ctx context.Context, subject, digest string) (bool, error) {
	if store == nil || store.rdb == nil {
		return false, errors.New("SMS requires Redis")
	}
	ok, err := consumeSMS.Run(ctx, store.rdb, []string{sms.CodeRedisKey(subject), sms.AttemptRedisKey(subject)}, digest, sms.MaxVerifyAttempt, int(sms.CodeTTL.Seconds())).Int()
	return ok == 1, err
}
