const PRUNE_STALE_BLOCK = `
local stale = redis.call('ZRANGEBYSCORE', KEYS[2], '-inf', nowMs - ttlMs)
for _, member in ipairs(stale) do
  redis.call('HDEL', KEYS[1], member)
  redis.call('ZREM', KEYS[2], member)
end
`;

export const UPSERT_PRESENCE_LUA_SCRIPT = `
local nowMs = tonumber(ARGV[3])
local ttlMs = tonumber(ARGV[4])
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
redis.call('ZADD', KEYS[2], nowMs, ARGV[1])
${PRUNE_STALE_BLOCK}
redis.call('PEXPIRE', KEYS[1], ttlMs)
redis.call('PEXPIRE', KEYS[2], ttlMs)
return #stale
`;

export const SNAPSHOT_PRESENCE_LUA_SCRIPT = `
local nowMs = tonumber(ARGV[1])
local ttlMs = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
${PRUNE_STALE_BLOCK}
local members = redis.call('ZREVRANGE', KEYS[2], 0, limit - 1)
if #members == 0 then
  return {}
end
return redis.call('HMGET', KEYS[1], unpack(members))
`;

export const REMOVE_PRESENCE_LUA_SCRIPT = `
redis.call('HDEL', KEYS[1], ARGV[1])
return redis.call('ZREM', KEYS[2], ARGV[1])
`;

export const REGISTER_CONNECTION_LUA_SCRIPT = `
local connectionId = ARGV[1]
local nowMs = tonumber(ARGV[2])
local ttlMs = tonumber(ARGV[3])
redis.call('ZADD', KEYS[1], nowMs, connectionId)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', nowMs - ttlMs)
redis.call('PEXPIRE', KEYS[1], ttlMs)
return redis.call('ZCARD', KEYS[1])
`;

export const LEAVE_CONNECTION_LUA_SCRIPT = `
local connectionId = ARGV[1]
local accountId = ARGV[2]
local nowMs = tonumber(ARGV[3])
local ttlMs = tonumber(ARGV[4])
redis.call('ZREM', KEYS[3], connectionId)
redis.call('ZREMRANGEBYSCORE', KEYS[3], '-inf', nowMs - ttlMs)
local remaining = redis.call('ZCARD', KEYS[3])
if remaining > 0 then
  redis.call('PEXPIRE', KEYS[3], ttlMs)
  return remaining
end
redis.call('DEL', KEYS[3])
redis.call('HDEL', KEYS[1], accountId)
redis.call('ZREM', KEYS[2], accountId)
return 0
`;
