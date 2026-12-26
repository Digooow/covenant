import { Injectable } from '@nestjs/common';
import { RedisService } from '../../infra/redis.service';

export const WORLD_COMBAT_LEASE_TTL_MS = 10_000;

/**
 * KEYS[1] = combat:lease:<regionKey>
 * ARGV[1] = ownerId, ARGV[2] = ttlMs
 * Adquire lease atômico (`SET NX PX`); retorna 1 se esta réplica é a dona.
 */
export const ACQUIRE_COMBAT_REGION_LEASE_LUA = `
if redis.call('SET', KEYS[1], ARGV[1], 'PX', tonumber(ARGV[2]), 'NX') then
  return 1
end
if redis.call('GET', KEYS[1]) == ARGV[1] then
  redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[2]))
  return 1
end
return 0
`;

/**
 * KEYS[1] = combat:lease:<regionKey>
 * ARGV[1] = ownerId, ARGV[2] = ttlMs
 * Renova somente se esta réplica ainda detiver o lease.
 */
export const RENEW_COMBAT_REGION_LEASE_LUA = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then
  return 0
end
redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[2]))
return 1
`;

/**
 * KEYS[1] = combat:lease:<regionKey>
 * ARGV[1] = ownerId
 * Libera o lease somente se pertencer ao dono atual.
 */
export const RELEASE_COMBAT_REGION_LEASE_LUA = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then
  return 0
end
return redis.call('DEL', KEYS[1])
`;

export function combatRegionLeaseKey(regionKey: string): string {
  return `combat:lease:${regionKey}`;
}

@Injectable()
export class WorldCombatLeaseStore {
  constructor(private readonly redis: RedisService) {}

  async acquire(
    regionKey: string,
    ownerId: string,
    ttlMs = WORLD_COMBAT_LEASE_TTL_MS,
  ): Promise<boolean> {
    const raw = await this.redis.evalScript(
      'combat_lease_acquire',
      ACQUIRE_COMBAT_REGION_LEASE_LUA,
      [combatRegionLeaseKey(regionKey)],
      [ownerId, String(Math.max(1_000, Math.trunc(ttlMs)))],
    );
    return Number(raw) === 1;
  }

  async renew(
    regionKey: string,
    ownerId: string,
    ttlMs = WORLD_COMBAT_LEASE_TTL_MS,
  ): Promise<boolean> {
    const raw = await this.redis.evalScript(
      'combat_lease_renew',
      RENEW_COMBAT_REGION_LEASE_LUA,
      [combatRegionLeaseKey(regionKey)],
      [ownerId, String(Math.max(1_000, Math.trunc(ttlMs)))],
    );
    return Number(raw) === 1;
  }

  async release(regionKey: string, ownerId: string): Promise<boolean> {
    const raw = await this.redis.evalScript(
      'combat_lease_release',
      RELEASE_COMBAT_REGION_LEASE_LUA,
      [combatRegionLeaseKey(regionKey)],
      [ownerId],
    );
    return Number(raw) > 0;
  }
}
