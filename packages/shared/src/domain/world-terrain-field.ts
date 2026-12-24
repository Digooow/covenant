import { type WorldVector3 } from '../schemas/world-sync.schemas';
import { type HexIndex, type PlanarPoint, hexAt, hexCenter } from './world-hex-grid';
import {
  type WorldMapLayout,
  worldPeriod,
  wrapPosition,
  wrappedPlanarDelta,
} from './world-map-layout';

type TerrainWave = readonly [kx: number, kz: number, amplitude: number];

const CONTINENT_WAVES: readonly TerrainWave[] = [
  [1, 0, 1],
  [0, 1, 1],
  [1, 1, 0.7],
  [2, -1, 0.6],
  [3, 2, 0.45],
  [-3, 4, 0.4],
  [5, 3, 0.3],
  [8, -5, 0.22],
  [13, 8, 0.16],
  [-13, 21, 0.12],
];

const HILL_WAVES: readonly TerrainWave[] = [
  [34, -21, 2],
  [-21, 55, 1.5],
  [89, 34, 1],
  [-55, 144, 0.6],
  [233, -89, 0.35],
];

export const WORLD_TERRAIN_SHAPE = {
  SEA_THRESHOLD: -0.2,
  LAND_RELIEF_M: 4,
  SEA_DEPTH_SCALE_M: 3,
  MAX_SEA_DEPTH_M: 0.75,
  /**
   * Fundo do mar (doc 37 §9, MEL-73): plataforma rasa perto da costa (até 80 m, uns 3 km mar
   * adentro), talude descendo até o oceano aberto de 300 m (uns 10 km da costa). Faixas em
   * `-landness`, que no mapa de 200 km anda ~11 km por unidade perto da costa.
   */
  OPEN_SEA_DEPTH_M: 300,
  SHELF_DEPTH_M: 80,
  SHELF_START: 0.03,
  SHELF_EDGE: 0.3,
  SLOPE_START: 0.32,
  SLOPE_FULL: 0.9,
  SHORE_LIFT_M: 0.25,
  HILL_BLEND: 1,
  SAND_MAX_HEIGHT_M: 0.75,
  SPAWN_MIN_HEIGHT_M: 0.5,
  SPAWN_MAX_HEIGHT_M: 4,
  SPAWN_SEARCH_RADIUS_HEXES: 400,
  SPAWN_PROBE_POINTS: 8,
  FALLEN_TOLERANCE_M: 1,
} as const;

const PHASE_SALT = 12.9898;
const SEED_SALT = 78.233;
const PHASE_SCALE = 43_758.5453;
const TAU = Math.PI * 2;

function phaseFor(index: number, seed: number): number {
  const raw = Math.sin((index + 1) * PHASE_SALT + seed * SEED_SALT) * PHASE_SCALE;
  return (raw - Math.floor(raw)) * TAU;
}

interface WavePhases {
  readonly continent: Float64Array;
  readonly hill: Float64Array;
}

const WAVE_PHASES_CACHE = new WeakMap<WorldMapLayout, WavePhases>();

function phasesForLayout(layout: WorldMapLayout): WavePhases {
  const cached = WAVE_PHASES_CACHE.get(layout);
  if (cached) return cached;
  const continent = new Float64Array(CONTINENT_WAVES.length);
  for (let i = 0; i < CONTINENT_WAVES.length; i += 1) {
    continent[i] = phaseFor(i, layout.terrainSeed);
  }
  const hill = new Float64Array(HILL_WAVES.length);
  for (let i = 0; i < HILL_WAVES.length; i += 1) {
    hill[i] = phaseFor(i + CONTINENT_WAVES.length, layout.terrainSeed);
  }
  const entry: WavePhases = { continent, hill };
  WAVE_PHASES_CACHE.set(layout, entry);
  return entry;
}

function waveSum(
  waves: readonly TerrainWave[],
  phases: Float64Array,
  u: number,
  v: number,
): number {
  let sum = 0;
  for (let i = 0; i < waves.length; i += 1) {
    const wave = waves[i];
    if (!wave) continue;
    sum += wave[2] * Math.sin(wave[0] * u + wave[1] * v + (phases[i] ?? 0));
  }
  return sum;
}

const CONTINENT_SIGMA = Math.sqrt(
  CONTINENT_WAVES.reduce((sum, [, , amplitude]) => sum + amplitude * amplitude, 0) / 2,
);

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function waveCoords(layout: WorldMapLayout, point: PlanarPoint): readonly [number, number] {
  const period = worldPeriod(layout);
  return [(TAU * point.x) / period.x, (TAU * point.z) / period.z];
}

/**
 * Quanto o ponto está "dentro do continente" (só as ondas largas, sem morros): negativo no mar,
 * zero na linha da costa, crescendo terra adentro. O relevo grande usa isso para nascer da costa.
 */
export function sampleLandness(layout: WorldMapLayout, point: PlanarPoint): number {
  const [u, v] = waveCoords(layout, point);
  const phases = phasesForLayout(layout);
  return (
    waveSum(CONTINENT_WAVES, phases.continent, u, v) / CONTINENT_SIGMA -
    WORLD_TERRAIN_SHAPE.SEA_THRESHOLD
  );
}

export function sampleNaturalHeight(layout: WorldMapLayout, point: PlanarPoint): number {
  const shape = WORLD_TERRAIN_SHAPE;
  const [u, v] = waveCoords(layout, point);
  const phases = phasesForLayout(layout);
  const landness = sampleLandness(layout, point);
  if (landness < 0) {
    const shallow = Math.max(-shape.MAX_SEA_DEPTH_M, landness * shape.SEA_DEPTH_SCALE_M);
    const shelf = smoothstep(shape.SHELF_START, shape.SHELF_EDGE, -landness) * shape.SHELF_DEPTH_M;
    const slope =
      smoothstep(shape.SLOPE_START, shape.SLOPE_FULL, -landness) *
      (shape.OPEN_SEA_DEPTH_M - shape.SHELF_DEPTH_M);
    return Math.min(shallow, -(shelf + slope));
  }
  const hills = waveSum(HILL_WAVES, phases.hill, u, v);
  const inland = smoothstep(0, shape.HILL_BLEND, landness);
  return shape.SHORE_LIFT_M + Math.max(0, landness * shape.LAND_RELIEF_M + inland * hills);
}

function quantize(layout: WorldMapLayout, height: number): number {
  return Math.floor(height / layout.heightStepM) * layout.heightStepM;
}

function isSpawnCandidate(layout: WorldMapLayout, center: PlanarPoint): boolean {
  const shape = WORLD_TERRAIN_SHAPE;
  const height = quantize(layout, sampleNaturalHeight(layout, center));
  if (height < shape.SPAWN_MIN_HEIGHT_M || height > shape.SPAWN_MAX_HEIGHT_M) return false;
  return Array.from({ length: shape.SPAWN_PROBE_POINTS }, (_, index) => {
    const angle = (TAU * index) / shape.SPAWN_PROBE_POINTS;
    return {
      x: center.x + Math.cos(angle) * layout.plazaRadiusM,
      z: center.z + Math.sin(angle) * layout.plazaRadiusM,
    };
  }).every((probe) => sampleNaturalHeight(layout, probe) >= shape.SHORE_LIFT_M);
}

function* squareRing(radius: number): Generator<HexIndex> {
  if (radius === 0) {
    yield { col: 0, row: 0 };
    return;
  }
  for (let offset = -radius; offset < radius; offset += 1) {
    yield { col: offset, row: -radius };
    yield { col: radius, row: offset };
    yield { col: -offset, row: radius };
    yield { col: -radius, row: -offset };
  }
}

interface WorldSpawnSite {
  readonly center: PlanarPoint;
  readonly height: number;
}

const SPAWN_SITES = new WeakMap<WorldMapLayout, WorldSpawnSite>();

function searchSpawnSite(layout: WorldMapLayout): WorldSpawnSite {
  for (let radius = 0; radius <= WORLD_TERRAIN_SHAPE.SPAWN_SEARCH_RADIUS_HEXES; radius += 1) {
    for (const index of squareRing(radius)) {
      const center = hexCenter(layout.hexRadiusM, index.col, index.row);
      if (isSpawnCandidate(layout, center)) {
        return { center, height: quantize(layout, sampleNaturalHeight(layout, center)) };
      }
    }
  }
  return { center: { x: 0, z: 0 }, height: WORLD_TERRAIN_SHAPE.SHORE_LIFT_M };
}

export function worldSpawnSite(layout: WorldMapLayout): WorldSpawnSite {
  const cached = SPAWN_SITES.get(layout);
  if (cached) return cached;
  const site = searchSpawnSite(layout);
  SPAWN_SITES.set(layout, site);
  return site;
}

export function isInsidePlaza(layout: WorldMapLayout, point: PlanarPoint): boolean {
  const delta = wrappedPlanarDelta(layout, worldSpawnSite(layout).center, point);
  return Math.hypot(delta.x, delta.z) <= layout.plazaRadiusM;
}

export function hexTerrainHeight(layout: WorldMapLayout, col: number, row: number): number {
  const center = hexCenter(layout.hexRadiusM, col, row);
  if (isInsidePlaza(layout, center)) return worldSpawnSite(layout).height;
  return quantize(layout, sampleNaturalHeight(layout, center));
}

export function sampleTerrainHeight(layout: WorldMapLayout, x: number, z: number): number {
  const index = hexAt(layout.hexRadiusM, x, z);
  return hexTerrainHeight(layout, index.col, index.row);
}

export function worldSpawnPosition(layout: WorldMapLayout): WorldVector3 {
  const site = worldSpawnSite(layout);
  return { x: site.center.x, y: site.height, z: site.center.z };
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
  const spawn = worldSpawnPosition(layout);
  const angle = hashToUnit(accountId) * TAU;
  return wrapPosition(layout, {
    x: spawn.x + Math.cos(angle) * layout.spawnSpreadM,
    y: spawn.y,
    z: spawn.z + Math.sin(angle) * layout.spawnSpreadM,
  });
}

export type WorldGroundSampler = (layout: WorldMapLayout, x: number, z: number) => number;

export function resolveSpawnPosition(
  layout: WorldMapLayout,
  lastKnown: WorldVector3 | null,
  accountId = '',
  groundAt: WorldGroundSampler = sampleTerrainHeight,
): { readonly position: WorldVector3; readonly restored: boolean } {
  const fresh = { position: spawnPointFor(layout, accountId), restored: false };
  if (!lastKnown) {
    return fresh;
  }
  const wrapped = wrapPosition(layout, lastKnown);
  const ground = groundAt(layout, wrapped.x, wrapped.z);
  if (wrapped.y < ground - WORLD_TERRAIN_SHAPE.FALLEN_TOLERANCE_M) {
    return fresh;
  }
  return { position: { ...wrapped, y: Math.max(wrapped.y, ground) }, restored: true };
}
