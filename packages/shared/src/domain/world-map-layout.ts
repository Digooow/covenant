import {
  DEFAULT_WORLD_MAP_ID,
  type WorldMapId,
  type WorldVector3,
} from '../schemas/world-sync.schemas';

export interface WorldMapLayout {
  readonly mapId: WorldMapId;
  readonly displayName: string;
  readonly spawn: WorldVector3;
  readonly spawnSpreadM: number;
  readonly playableRadiusM: number;
  readonly flatCoreRadiusM: number;
  readonly hillBlendEndM: number;
  readonly hillAmplitudeM: number;
  readonly shoreStartM: number;
  readonly shoreEndM: number;
  readonly shoreDepthM: number;
  readonly waterLevelM: number;
  readonly terrainSeed: number;
}

const PORTO_ALVOR_LAYOUT: WorldMapLayout = {
  mapId: DEFAULT_WORLD_MAP_ID,
  displayName: 'Clareira de Porto Alvor',
  spawn: { x: 0, y: 0, z: 0 },
  spawnSpreadM: 2.2,
  playableRadiusM: 56,
  flatCoreRadiusM: 16,
  hillBlendEndM: 28,
  hillAmplitudeM: 1.6,
  shoreStartM: 55,
  shoreEndM: 74,
  shoreDepthM: 4,
  waterLevelM: -0.6,
  terrainSeed: 7.31,
};

const WORLD_MAP_LAYOUTS: ReadonlyMap<WorldMapId, WorldMapLayout> = new Map([
  [PORTO_ALVOR_LAYOUT.mapId, PORTO_ALVOR_LAYOUT],
]);

const FALLEN_TOLERANCE_M = 1;

const TERRAIN_WAVES = {
  PRIMARY_FREQ_X: 0.11,
  PRIMARY_FREQ_Z: 0.09,
  DIAGONAL_FREQ: 0.21,
  DIAGONAL_WEIGHT: 0.5,
  PHASE_Z: 0.7,
  PHASE_DIAGONAL: 1.3,
  BASELINE_LIFT: 0.35,
} as const;

export function getWorldMapLayout(mapId: WorldMapId): WorldMapLayout {
  return WORLD_MAP_LAYOUTS.get(mapId) ?? PORTO_ALVOR_LAYOUT;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function sampleTerrainHeight(layout: WorldMapLayout, x: number, z: number): number {
  const radius = Math.hypot(x, z);
  const seed = layout.terrainSeed;
  const rolling =
    Math.sin(x * TERRAIN_WAVES.PRIMARY_FREQ_X + seed) *
      Math.cos(z * TERRAIN_WAVES.PRIMARY_FREQ_Z + seed * TERRAIN_WAVES.PHASE_Z) +
    TERRAIN_WAVES.DIAGONAL_WEIGHT *
      Math.sin((x + z) * TERRAIN_WAVES.DIAGONAL_FREQ + seed * TERRAIN_WAVES.PHASE_DIAGONAL);
  const hills =
    layout.hillAmplitudeM *
    Math.max(0, rolling + TERRAIN_WAVES.BASELINE_LIFT) *
    smoothstep(layout.flatCoreRadiusM, layout.hillBlendEndM, radius);
  const shore = layout.shoreDepthM * smoothstep(layout.shoreStartM, layout.shoreEndM, radius);
  return hills - shore;
}

export function clampToMapArea(layout: WorldMapLayout, position: WorldVector3): WorldVector3 {
  const radius = Math.hypot(position.x, position.z);
  if (radius <= layout.playableRadiusM) {
    return position;
  }
  const scale = layout.playableRadiusM / radius;
  return { x: position.x * scale, y: position.y, z: position.z * scale };
}

const HASH_MULTIPLIER = 31;
const UINT32_RANGE = 4_294_967_296;

function hashToUnit(seedText: string): number {
  let hash = 0;
  for (const char of seedText) {
    hash = (hash * HASH_MULTIPLIER + (char.codePointAt(0) ?? 0)) >>> 0;
  }
  return hash / UINT32_RANGE;
}

export function spawnPointFor(layout: WorldMapLayout, accountId: string): WorldVector3 {
  const angle = hashToUnit(accountId) * Math.PI * 2;
  return {
    x: layout.spawn.x + Math.cos(angle) * layout.spawnSpreadM,
    y: layout.spawn.y,
    z: layout.spawn.z + Math.sin(angle) * layout.spawnSpreadM,
  };
}

export function resolveSpawnPosition(
  layout: WorldMapLayout,
  lastKnown: WorldVector3 | null,
  accountId = '',
): { readonly position: WorldVector3; readonly restored: boolean } {
  const fresh = { position: spawnPointFor(layout, accountId), restored: false };
  if (!lastKnown) {
    return fresh;
  }
  const insideArea = Math.hypot(lastKnown.x, lastKnown.z) <= layout.playableRadiusM;
  const ground = sampleTerrainHeight(layout, lastKnown.x, lastKnown.z);
  if (!insideArea || lastKnown.y < ground - FALLEN_TOLERANCE_M) {
    return fresh;
  }
  return {
    position: { x: lastKnown.x, y: Math.max(lastKnown.y, ground), z: lastKnown.z },
    restored: true,
  };
}
