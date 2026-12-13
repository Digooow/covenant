export const THROTTLE_LUA_SCRIPT = `
local hitsKey = KEYS[1]
local blockKey = KEYS[2]
local ttlMs = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local blockMs = tonumber(ARGV[3])

local blockTtl = redis.call('PTTL', blockKey)
if blockTtl > 0 then
  local hits = tonumber(redis.call('GET', hitsKey) or '0')
  return { hits, math.ceil(ttlMs / 1000), 1, math.ceil(blockTtl / 1000) }
end

local hits = redis.call('INCR', hitsKey)
if hits == 1 then
  redis.call('PEXPIRE', hitsKey, ttlMs)
end

local currentTtl = redis.call('PTTL', hitsKey)
if currentTtl < 0 then
  redis.call('PEXPIRE', hitsKey, ttlMs)
  currentTtl = ttlMs
end

if hits > limit and blockMs > 0 then
  redis.call('SET', blockKey, '1', 'PX', blockMs)
  return { hits, math.ceil(currentTtl / 1000), 1, math.ceil(blockMs / 1000) }
end

return { hits, math.ceil(currentTtl / 1000), 0, 0 }
`;

export const INCR_WITH_TTL_LUA_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 or redis.call('TTL', KEYS[1]) < 0 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
return current
`;

export const INCRBY_WITH_TTL_LUA_SCRIPT = `
local delta = tonumber(ARGV[1])
local ttl = tonumber(ARGV[2])
local current = redis.call('INCRBY', KEYS[1], delta)
if current == delta or redis.call('TTL', KEYS[1]) < 0 then
  redis.call('EXPIRE', KEYS[1], ttl)
end
return current
`;

export const RESERVE_BUDGET_LUA_SCRIPT = `
local maxReserve = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local ttl = tonumber(ARGV[3])
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
local available = limit - current
if available <= 0 then
  return { 0, 0, 0 }
end
local reserved = math.min(maxReserve, available)
local nextVal = redis.call('INCRBY', KEYS[1], reserved)
if nextVal == reserved or redis.call('TTL', KEYS[1]) < 0 then
  redis.call('EXPIRE', KEYS[1], ttl)
end
return { 1, reserved, math.max(0, limit - nextVal) }
`;

export const SETTLE_BUDGET_LUA_SCRIPT = `
local reserved = tonumber(ARGV[1])
local actual = tonumber(ARGV[2])
local ttl = tonumber(ARGV[3])
local delta = actual - reserved
local nextVal = redis.call('INCRBY', KEYS[1], delta)
if nextVal < 0 then
  redis.call('SET', KEYS[1], '0', 'EX', ttl)
  return 0
end
if redis.call('TTL', KEYS[1]) < 0 then
  redis.call('EXPIRE', KEYS[1], ttl)
end
return nextVal
`;
