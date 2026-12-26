import { Injectable } from '@nestjs/common';
import {
  type BuildPlacementState,
  BuildPlacementStateSchema,
  type PlanarPoint,
  type SettlementZone,
  WORLD_BUILDING,
  type WorldMapId,
  type WorldMapLayout,
  wrappedPlanarDelta,
} from '@covenant/shared';
import { RedisService } from '../../infra/redis.service';

export function buildPlacementsKey(mapId: WorldMapId): string {
  return `world:placements:{${mapId}}`;
}

const PLACE_PLACEMENT_LUA_SCRIPT = `
if redis.call('HEXISTS', KEYS[1], ARGV[1]) == 1 then
  return 0
end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
return 1
`;

const MOVE_PLACEMENT_LUA_SCRIPT = `
local raw = redis.call('HGET', KEYS[1], ARGV[1])
if not raw then
  return { 'not_found' }
end
local ok, current = pcall(cjson.decode, raw)
if not ok or type(current) ~= 'table' then
  return { 'not_found' }
end
if ARGV[3] ~= '1' and current.ownerAccountId ~= ARGV[2] then
  return { 'not_owner' }
end
if tostring(current.updatedAtMs) ~= ARGV[4] then
  return { 'conflict' }
end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[5])
return { 'ok', raw }
`;

const REMOVE_PLACEMENT_LUA_SCRIPT = `
local raw = redis.call('HGET', KEYS[1], ARGV[1])
if not raw then
  return { 'not_found' }
end
local ok, current = pcall(cjson.decode, raw)
if not ok or type(current) ~= 'table' then
  return { 'not_found' }
end
if ARGV[3] ~= '1' and current.ownerAccountId ~= ARGV[2] then
  return { 'not_owner' }
end
if ARGV[4] ~= '' and tostring(current.updatedAtMs) ~= ARGV[4] then
  return { 'conflict' }
end
redis.call('HDEL', KEYS[1], ARGV[1])
return { 'ok', raw }
`;

const GET_PLACEMENT_LUA_SCRIPT = `
return redis.call('HGET', KEYS[1], ARGV[1])
`;

const LIST_PLACEMENTS_LUA_SCRIPT = `
return redis.call('HVALS', KEYS[1])
`;

export type PlacementMutationResult =
  | { readonly status: 'ok'; readonly previous: BuildPlacementState }
  | { readonly status: 'not_found' }
  | { readonly status: 'not_owner' }
  | { readonly status: 'conflict' };

export interface MovePlacementInput {
  readonly mapId: WorldMapId;
  readonly placementId: string;
  readonly actorAccountId: string;
  readonly isAdmin: boolean;
  readonly expectedUpdatedAtMs: number;
  readonly nextState: BuildPlacementState;
}

export interface RemovePlacementInput {
  readonly mapId: WorldMapId;
  readonly placementId: string;
  readonly actorAccountId: string;
  readonly isAdmin: boolean;
  readonly expectedUpdatedAtMs?: number;
}

function parsePlacementState(raw: unknown): BuildPlacementState | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = BuildPlacementStateSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function mapMutationResult(raw: unknown): PlacementMutationResult {
  if (!Array.isArray(raw)) return { status: 'conflict' };
  const tag: unknown = raw[0];
  if (tag === 'not_found') return { status: 'not_found' };
  if (tag === 'not_owner') return { status: 'not_owner' };
  if (tag !== 'ok') return { status: 'conflict' };
  const previous = parsePlacementState(raw[1]);
  return previous ? { status: 'ok', previous } : { status: 'conflict' };
}

/**
 * Armazenamento atômico de construções no Redis (um hash por mapa), usando
 * scripts Lua CAS para garantir unicidade, posse e versão sem TOCTOU.
 */
@Injectable()
export class WorldPlacementStore {
  constructor(private readonly redis: RedisService) {}

  async place(state: BuildPlacementState): Promise<boolean> {
    const raw = await this.redis.evalScript(
      'world_placement_place',
      PLACE_PLACEMENT_LUA_SCRIPT,
      [buildPlacementsKey(state.mapId)],
      [state.placementId, JSON.stringify(state)],
    );
    return Number(raw) === 1;
  }

  async get(
    mapId: WorldMapId,
    placementId: string,
  ): Promise<BuildPlacementState | null> {
    const raw = await this.redis.evalScript(
      'world_placement_get',
      GET_PLACEMENT_LUA_SCRIPT,
      [buildPlacementsKey(mapId)],
      [placementId],
    );
    return parsePlacementState(raw);
  }

  async move(input: MovePlacementInput): Promise<PlacementMutationResult> {
    const raw = await this.redis.evalScript(
      'world_placement_move',
      MOVE_PLACEMENT_LUA_SCRIPT,
      [buildPlacementsKey(input.mapId)],
      [
        input.placementId,
        input.actorAccountId,
        input.isAdmin ? '1' : '0',
        String(input.expectedUpdatedAtMs),
        JSON.stringify(input.nextState),
      ],
    );
    return mapMutationResult(raw);
  }

  async remove(input: RemovePlacementInput): Promise<PlacementMutationResult> {
    const expected =
      input.expectedUpdatedAtMs === undefined
        ? ''
        : String(input.expectedUpdatedAtMs);
    const raw = await this.redis.evalScript(
      'world_placement_remove',
      REMOVE_PLACEMENT_LUA_SCRIPT,
      [buildPlacementsKey(input.mapId)],
      [
        input.placementId,
        input.actorAccountId,
        input.isAdmin ? '1' : '0',
        expected,
      ],
    );
    return mapMutationResult(raw);
  }

  async listAll(mapId: WorldMapId): Promise<BuildPlacementState[]> {
    const raw = await this.redis.evalScript(
      'world_placement_list',
      LIST_PLACEMENTS_LUA_SCRIPT,
      [buildPlacementsKey(mapId)],
      [],
    );
    if (!Array.isArray(raw)) return [];
    const results: BuildPlacementState[] = [];
    for (const entry of raw) {
      const parsed = parsePlacementState(entry);
      if (parsed) results.push(parsed);
    }
    return results;
  }

  async listNearby(
    layout: WorldMapLayout,
    mapId: WorldMapId,
    center: PlanarPoint,
    radiusM: number,
  ): Promise<BuildPlacementState[]> {
    const all = await this.listAll(mapId);
    return filterNearbyPlacements(layout, all, center, radiusM);
  }

  async listSettlementZones(mapId: WorldMapId): Promise<SettlementZone[]> {
    const all = await this.listAll(mapId);
    return extractSettlementZones(all);
  }
}

export function filterNearbyPlacements(
  layout: WorldMapLayout,
  placements: readonly BuildPlacementState[],
  center: PlanarPoint,
  radiusM: number,
): BuildPlacementState[] {
  const safeRadius = Math.max(0, radiusM);
  return placements.filter((entry) => {
    const delta = wrappedPlanarDelta(layout, center, entry.position);
    return Math.hypot(delta.x, delta.z) <= safeRadius;
  });
}

export function extractSettlementZones(
  placements: readonly BuildPlacementState[],
): SettlementZone[] {
  const zones: SettlementZone[] = [];
  for (const entry of placements) {
    if (entry.blueprintId !== 'marco_fundador') continue;
    zones.push({
      x: entry.position.x,
      z: entry.position.z,
      ownerAccountId: entry.ownerAccountId,
      radiusM: WORLD_BUILDING.SETTLEMENT_BASE_RADIUS_M,
    });
  }
  return zones;
}
