/**
 * Presença por mapa: Hash `world:presence:{mapId}` (accountId -> estado JSON)
 * + Sorted Set `world:presence:{mapId}:seen` (accountId -> último heartbeat em ms).
 * O hash tag `{mapId}` mantém as duas chaves no mesmo slot (Upstash/Redis Cluster).
 */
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
