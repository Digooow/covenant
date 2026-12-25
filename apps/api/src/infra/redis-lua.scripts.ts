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

export const PROMOTE_SESSION_LUA_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local ok, current = pcall(cjson.decode, raw)
if not ok or type(current) ~= 'table' then return 0 end
if current.accountId ~= ARGV[1] or current.state ~= ARGV[2] then return 0 end
local ttlSec = tonumber(ARGV[6])
redis.call('SET', KEYS[2], ARGV[5], 'EX', ttlSec)
redis.call('SADD', KEYS[3], ARGV[4])
redis.call('EXPIRE', KEYS[3], ttlSec + 60)
redis.call('DEL', KEYS[1])
redis.call('SREM', KEYS[3], ARGV[3])
return 1
`;

/**
 * KEYS[1] = marcador "concluído" (24 h), KEYS[2] = lease de processamento.
 * Atômico: nega se o evento já foi concluído ou se outro consumidor detém o
 * lease; senão grava o lease curto e libera o processamento.
 */
export const ACQUIRE_IDEMPOTENCY_LEASE_LUA_SCRIPT = `
if redis.call('EXISTS', KEYS[1]) == 1 then
  return 0
end
if redis.call('SET', KEYS[2], '1', 'EX', tonumber(ARGV[1]), 'NX') then
  return 1
end
return 0
`;

/**
 * KEYS[1] = craft:pending:<characterId>
 * ARGV[1] = accountId, ARGV[2] = characterId, ARGV[3] = nowMs
 * Valida dono, personagem e horário antes de consumir atomicamente.
 */
export const CLAIM_READY_CRAFT_LUA_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return { 'missing' } end
local ok, current = pcall(cjson.decode, raw)
if not ok or type(current) ~= 'table' or type(current.state) ~= 'table' then
  redis.call('DEL', KEYS[1])
  return { 'missing' }
end
if current.accountId ~= ARGV[1] or current.state.characterId ~= ARGV[2] then
  return { 'missing' }
end
local endsAtMs = tonumber(current.state.endsAtMs)
local nowMs = tonumber(ARGV[3])
if not endsAtMs or not nowMs or nowMs < endsAtMs then
  return { 'not_ready' }
end
redis.call('DEL', KEYS[1])
return { 'claimed', raw }
`;

/**
 * KEYS[1] = craft:pending:<characterId>, ARGV[1] = accountId
 * Só remove a fila se pertencer à mesma conta.
 */
export const CANCEL_CRAFT_LUA_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local ok, current = pcall(cjson.decode, raw)
if not ok or type(current) ~= 'table' then
  redis.call('DEL', KEYS[1])
  return 0
end
if current.accountId ~= ARGV[1] then
  return 0
end
return redis.call('DEL', KEYS[1])
`;

/**
 * KEYS[1] = gather:node:<nodeId>
 * ARGV[1] = accountId, ARGV[2] = characterId, ARGV[3] = nowMs,
 * ARGV[4] = lockExpiresAtMs, ARGV[5] = lockTtlSec
 * Trava atomicamente o ponto se não estiver esgotado nem ocupado por outro jogador.
 */
export const CLAIM_GATHER_NODE_LUA_SCRIPT = `
local nowMs = tonumber(ARGV[3])
local lockExpiresAtMs = tonumber(ARGV[4])
local lockTtlSec = tonumber(ARGV[5])
local depletedUntilMs = tonumber(redis.call('HGET', KEYS[1], 'depletedUntilMs') or '0')
if depletedUntilMs > nowMs then
  return { 'depleted', tostring(depletedUntilMs) }
end
local currentLockExpires = tonumber(redis.call('HGET', KEYS[1], 'lockExpiresAtMs') or '0')
local currentAccount = redis.call('HGET', KEYS[1], 'lockAccountId')
local currentCharacter = redis.call('HGET', KEYS[1], 'lockCharacterId')
if currentLockExpires > nowMs and (currentAccount ~= ARGV[1] or currentCharacter ~= ARGV[2]) then
  return { 'busy', tostring(currentLockExpires) }
end
local epoch = tonumber(redis.call('HGET', KEYS[1], 'epoch') or '0')
redis.call('HSET', KEYS[1], 'lockAccountId', ARGV[1], 'lockCharacterId', ARGV[2], 'lockExpiresAtMs', tostring(lockExpiresAtMs), 'epoch', tostring(epoch))
local ttl = redis.call('TTL', KEYS[1])
if ttl < lockTtlSec then
  redis.call('EXPIRE', KEYS[1], lockTtlSec)
end
return { 'claimed', tostring(epoch) }
`;

/**
 * KEYS[1] = gather:node:<nodeId>
 * ARGV[1] = accountId, ARGV[2] = characterId, ARGV[3] = nowMs,
 * ARGV[4] = respawnAtMs, ARGV[5] = stateTtlSec
 * Confere posse do lock antes de esgotar o ponto e avançar o epoch.
 */
export const COMPLETE_GATHER_NODE_LUA_SCRIPT = `
local nowMs = tonumber(ARGV[3])
local respawnAtMs = tonumber(ARGV[4])
local stateTtlSec = tonumber(ARGV[5])
local currentAccount = redis.call('HGET', KEYS[1], 'lockAccountId')
local currentCharacter = redis.call('HGET', KEYS[1], 'lockCharacterId')
local currentLockExpires = tonumber(redis.call('HGET', KEYS[1], 'lockExpiresAtMs') or '0')
if currentAccount ~= ARGV[1] or currentCharacter ~= ARGV[2] or currentLockExpires <= nowMs then
  return { 'lock_lost' }
end
redis.call('HDEL', KEYS[1], 'lockAccountId', 'lockCharacterId', 'lockExpiresAtMs')
redis.call('HSET', KEYS[1], 'depletedUntilMs', tostring(respawnAtMs))
local nextEpoch = redis.call('HINCRBY', KEYS[1], 'epoch', 1)
local ttl = redis.call('TTL', KEYS[1])
if ttl < stateTtlSec then
  redis.call('EXPIRE', KEYS[1], stateTtlSec)
end
return { 'completed', tostring(nextEpoch) }
`;

/**
 * KEYS[1] = gather:node:<nodeId>
 * ARGV[1] = accountId, ARGV[2] = characterId
 * Libera o lock somente se pertencer ao mesmo jogador.
 */
export const RELEASE_GATHER_NODE_LUA_SCRIPT = `
local currentAccount = redis.call('HGET', KEYS[1], 'lockAccountId')
local currentCharacter = redis.call('HGET', KEYS[1], 'lockCharacterId')
if currentAccount ~= ARGV[1] or currentCharacter ~= ARGV[2] then
  return 0
end
redis.call('HDEL', KEYS[1], 'lockAccountId', 'lockCharacterId', 'lockExpiresAtMs')
return 1
`;
