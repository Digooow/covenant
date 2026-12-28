import type { SolidCircleObstacle } from './world-collision-rules';
import type { PlanarPoint } from './world-hex-grid';

export type WorldPoissonLayer = 'emergente' | 'dossel' | 'subBosque' | 'arbusto';

export const WORLD_POISSON_LAYERS = {
  emergente: 25,
  dossel: 8,
  subBosque: 4,
  arbusto: 2.2,
  TILE_SIZE_M: 64,
  SHADE_CELL_M: 2,
  TRUNK_EXCLUSION_MARGIN_M: 0.3,
} as const;

export interface PoissonSamplePoint extends PlanarPoint {
  readonly roll: number;
}

export interface PoissonChunkParams {
  readonly seed: number;
  readonly layer: WorldPoissonLayer;
  readonly originX: number;
  readonly originZ: number;
  readonly sizeM: number;
  readonly densityScale?: number;
}

export interface CanopyShadeSource extends PlanarPoint {
  readonly canopyRadiusM: number;
  readonly shadeStrength: number;
}

export interface ChunkShadeGrid {
  readonly originX: number;
  readonly originZ: number;
  readonly sizeM: number;
  readonly cellM: number;
  readonly cols: number;
  readonly rows: number;
  readonly shade: Float32Array;
}

interface TileGridState {
  readonly tileSizeM: number;
  readonly minDistSq: number;
  readonly gridCount: number;
  readonly cellSizeM: number;
  readonly points: PlanarPoint[];
  readonly cells: Int32Array;
}

const UINT32_RANGE = 4_294_967_296;
const BRIDSON_ATTEMPTS = 30;
const TILE_PALETTE_SIZE = 4;
const MAX_CACHED_PALETTES = 64;
const GRID_SEARCH_RADIUS = 2;
const MIN_TOROIDAL_GRID_COUNT = 5;
const BOUND_EPSILON = 1e-9;
const clampCell = (pos: number, origin: number, cellM: number, max: number): number =>
  Math.max(0, Math.min(max, Math.floor((pos - origin) / cellM)));
const LAYER_SALTS: Readonly<Record<WorldPoissonLayer, number>> = {
  emergente: 0x9e3779b1,
  dossel: 0x85ebca77,
  subBosque: 0xc2b2ae3d,
  arbusto: 0x27d4eb2f,
};
const paletteCache = new Map<string, readonly (readonly PlanarPoint[])[]>();

const isPos = (v: number): boolean => Number.isFinite(v) && v > 0;
const isFinitePt = (p: PlanarPoint): boolean => Number.isFinite(p.x) && Number.isFinite(p.z);
const wrapMod = (v: number, p: number): number => ((v % p) + p) % p;
const wrapCoord = (v: number, sizeM: number): number => {
  const w = wrapMod(v, sizeM);
  return w >= sizeM ? 0 : w;
};
const mixHash = (a: number, b: number, c: number, d: number): number => {
  const h1 = (Math.imul(Math.trunc(a), 374_761_393) ^ Math.imul(Math.trunc(b), 668_265_263)) >>> 0;
  const h2 =
    (h1 ^ Math.imul(Math.trunc(c), 2_147_483_647) ^ Math.imul(Math.trunc(d), 1_274_126_177)) >>> 0;
  const h3 = Math.imul(h2 ^ (h2 >>> 13), 1_274_126_177) >>> 0;
  return (h3 ^ (h3 >>> 16)) >>> 0;
};
const createMulberry32 = (seed: number): (() => number) => {
  let s = Math.trunc(seed) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let m = Math.imul(s ^ (s >>> 15), 1 | s);
    m = (m + Math.imul(m ^ (m >>> 7), 61 | m)) ^ m;
    return ((m ^ (m >>> 14)) >>> 0) / UINT32_RANGE;
  };
};
function wrapDelta(diff: number, sizeM: number): number {
  const h = sizeM * 0.5;
  if (diff > h) return diff - sizeM;
  return diff < -h ? diff + sizeM : diff;
}
export const toroidalDistanceSq = (
  a: PlanarPoint,
  b: PlanarPoint,
  sizeM: number = WORLD_POISSON_LAYERS.TILE_SIZE_M,
): number => wrapDelta(a.x - b.x, sizeM) ** 2 + wrapDelta(a.z - b.z, sizeM) ** 2;

function isCandidateValid(state: TileGridState, candidate: PlanarPoint): boolean {
  if (state.gridCount < MIN_TOROIDAL_GRID_COUNT) {
    return state.points.every(
      (pt) => toroidalDistanceSq(candidate, pt, state.tileSizeM) >= state.minDistSq,
    );
  }
  const baseCol = Math.floor(candidate.x / state.cellSizeM);
  const baseRow = Math.floor(candidate.z / state.cellSizeM);
  for (let dr = -GRID_SEARCH_RADIUS; dr <= GRID_SEARCH_RADIUS; dr += 1) {
    const rowOffset = wrapMod(baseRow + dr, state.gridCount) * state.gridCount;
    for (let dc = -GRID_SEARCH_RADIUS; dc <= GRID_SEARCH_RADIUS; dc += 1) {
      const idx = state.cells[rowOffset + wrapMod(baseCol + dc, state.gridCount)] ?? -1;
      const existing = idx >= 0 ? state.points[idx] : undefined;
      if (existing && toroidalDistanceSq(candidate, existing, state.tileSizeM) < state.minDistSq) {
        return false;
      }
    }
  }
  return true;
}

function insertPoint(state: TileGridState, active: number[], point: PlanarPoint): void {
  const index = state.points.push(point) - 1;
  active.push(index);
  const col = wrapMod(Math.floor(point.x / state.cellSizeM), state.gridCount);
  const row = wrapMod(Math.floor(point.z / state.cellSizeM), state.gridCount);
  state.cells[row * state.gridCount + col] = index;
}

const findSpawn = (
  state: TileGridState,
  origin: PlanarPoint,
  dist: number,
  rng: () => number,
): PlanarPoint | null => {
  for (let i = 0; i < BRIDSON_ATTEMPTS; i += 1) {
    const angle = rng() * Math.PI * 2;
    const radius = dist * (1 + rng());
    const pt = {
      x: wrapCoord(origin.x + Math.cos(angle) * radius, state.tileSizeM),
      z: wrapCoord(origin.z + Math.sin(angle) * radius, state.tileSizeM),
    };
    if (isCandidateValid(state, pt)) return pt;
  }
  return null;
};

export function generatePeriodicPoissonTile(
  seed: number,
  layer: WorldPoissonLayer,
  tileSizeM?: number,
  minDistM?: number,
): readonly PlanarPoint[] {
  const sizeM = tileSizeM ?? WORLD_POISSON_LAYERS.TILE_SIZE_M;
  const dist = minDistM ?? WORLD_POISSON_LAYERS[layer];
  if (!isPos(sizeM) || !isPos(dist)) return [];
  const rng = createMulberry32(mixHash(seed, LAYER_SALTS[layer], sizeM * 100, dist * 100));
  const gridCount = Math.max(1, Math.floor(sizeM / (dist / Math.SQRT2)));
  const state: TileGridState = {
    tileSizeM: sizeM,
    minDistSq: dist * dist,
    gridCount,
    cellSizeM: sizeM / gridCount,
    points: [],
    cells: new Int32Array(gridCount * gridCount).fill(-1),
  };
  const active: number[] = [];
  insertPoint(state, active, { x: rng() * sizeM, z: rng() * sizeM });
  while (active.length > 0) {
    const pick = Math.floor(rng() * active.length);
    const origin = state.points[active[pick] ?? -1];
    const next = origin ? findSpawn(state, origin, dist, rng) : null;
    if (next) insertPoint(state, active, next);
    else {
      const tail = active.pop();
      if (tail !== undefined && pick < active.length) active[pick] = tail;
    }
  }
  return state.points;
}

const getTilePalette = (
  seed: number,
  layer: WorldPoissonLayer,
): readonly (readonly PlanarPoint[])[] => {
  const key = `${Math.trunc(seed)}:${layer}`;
  const cached = paletteCache.get(key);
  if (cached) return cached;
  const palette = Array.from({ length: TILE_PALETTE_SIZE }, (_, v) =>
    generatePeriodicPoissonTile(
      mixHash(seed, LAYER_SALTS[layer], v, TILE_PALETTE_SIZE),
      layer,
      WORLD_POISSON_LAYERS.TILE_SIZE_M,
    ),
  );
  if (paletteCache.size >= MAX_CACHED_PALETTES) {
    paletteCache.delete(paletteCache.keys().next().value ?? '');
  }
  paletteCache.set(key, palette);
  return palette;
};

const rotatePoint = (pt: PlanarPoint, turns: number, s: number): PlanarPoint => {
  if (turns === 1) return { x: wrapCoord(s - pt.z, s), z: pt.x };
  if (turns === 2) return { x: wrapCoord(s - pt.x, s), z: wrapCoord(s - pt.z, s) };
  return turns === 3 ? { x: pt.z, z: wrapCoord(s - pt.x, s) } : pt;
};
function appendCellSamples(
  samples: PoissonSamplePoint[],
  params: PoissonChunkParams,
  tile: readonly PlanarPoint[],
  cell: PlanarPoint,
  cellHash: number,
  densityScale: number,
): void {
  const s = WORLD_POISSON_LAYERS.TILE_SIZE_M;
  const turns = (cellHash >>> 4) & 3;
  const [bx, bz] = [cell.x * s, cell.z * s];
  const [ex, ez] = [params.originX + params.sizeM, params.originZ + params.sizeM];
  for (let i = 0; i < tile.length; i += 1) {
    const raw = tile[i];
    if (!raw) continue;
    const rot = rotatePoint(raw, turns, s);
    const [x, z] = [bx + rot.x, bz + rot.z];
    if (x < params.originX || x >= ex || z < params.originZ || z >= ez) continue;
    const roll = mixHash(cellHash, i, LAYER_SALTS[params.layer], params.seed) / UINT32_RANGE;
    if (roll < densityScale) samples.push({ x, z, roll });
  }
}

export function samplePoissonChunkPoints(params: PoissonChunkParams): PoissonSamplePoint[] {
  const densityScale = params.densityScale ?? 1;
  if (!isPos(params.sizeM) || !isPos(densityScale)) return [];

  const s = WORLD_POISSON_LAYERS.TILE_SIZE_M;
  const salt = LAYER_SALTS[params.layer];
  const palette = getTilePalette(params.seed, params.layer);
  const maxCx = Math.floor((params.originX + params.sizeM - BOUND_EPSILON) / s);
  const maxCz = Math.floor((params.originZ + params.sizeM - BOUND_EPSILON) / s);
  const samples: PoissonSamplePoint[] = [];
  for (let cz = Math.floor(params.originZ / s); cz <= maxCz; cz += 1) {
    for (let cx = Math.floor(params.originX / s); cx <= maxCx; cx += 1) {
      const cellHash = mixHash(params.seed, salt, cx, cz);
      const tile = palette[cellHash % TILE_PALETTE_SIZE];
      if (tile) appendCellSamples(samples, params, tile, { x: cx, z: cz }, cellHash, densityScale);
    }
  }
  return samples;
}

function applyCanopyToGrid(grid: ChunkShadeGrid, canopy: CanopyShadeSource): void {
  if (!isFinitePt(canopy) || !isPos(canopy.canopyRadiusM) || !isPos(canopy.shadeStrength)) return;

  const r = canopy.canopyRadiusM;
  const radiusSq = r * r;
  const minCol = clampCell(canopy.x - r, grid.originX, grid.cellM, grid.cols - 1);
  const maxCol = clampCell(canopy.x + r, grid.originX, grid.cellM, grid.cols - 1);
  const minRow = clampCell(canopy.z - r, grid.originZ, grid.cellM, grid.rows - 1);
  const maxRow = clampCell(canopy.z + r, grid.originZ, grid.cellM, grid.rows - 1);

  for (let row = minRow; row <= maxRow; row += 1) {
    const dz = grid.originZ + (row + 0.5) * grid.cellM - canopy.z;
    const rowOffset = row * grid.cols;
    for (let col = minCol; col <= maxCol; col += 1) {
      const dx = grid.originX + (col + 0.5) * grid.cellM - canopy.x;
      if (dx * dx + dz * dz <= radiusSq) {
        const index = rowOffset + col;
        grid.shade[index] = Math.min(1, (grid.shade[index] ?? 0) + canopy.shadeStrength);
      }
    }
  }
}

export function buildChunkShadeGrid(
  originX: number,
  originZ: number,
  sizeM: number,
  canopies: readonly CanopyShadeSource[],
  cellM: number = WORLD_POISSON_LAYERS.SHADE_CELL_M,
): ChunkShadeGrid {
  const safeCellM = isPos(cellM) ? cellM : WORLD_POISSON_LAYERS.SHADE_CELL_M;
  const safeSizeM = isPos(sizeM) ? sizeM : 0;
  const cols = Math.max(1, Math.ceil(safeSizeM / safeCellM));
  const grid = {
    originX,
    originZ,
    sizeM: safeSizeM,
    cellM: safeCellM,
    cols,
    rows: cols,
    shade: new Float32Array(cols * cols),
  };
  for (const canopy of canopies) applyCanopyToGrid(grid, canopy);
  return grid;
}

export function sampleChunkLightAt(grid: ChunkShadeGrid, x: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 1;
  const col = Math.floor((x - grid.originX) / grid.cellM);
  const row = Math.floor((z - grid.originZ) / grid.cellM);
  return col < 0 || col >= grid.cols || row < 0 || row >= grid.rows
    ? 1
    : Math.max(0, Math.min(1, 1 - (grid.shade[row * grid.cols + col] ?? 0)));
}

export function isExcludedByTrunks(
  point: PlanarPoint,
  trunks: readonly SolidCircleObstacle[],
  marginM: number = WORLD_POISSON_LAYERS.TRUNK_EXCLUSION_MARGIN_M,
): boolean {
  if (!isFinitePt(point)) return false;
  const safeMargin = isPos(marginM) ? marginM : 0;
  return trunks.some(
    (t) =>
      isFinitePt(t) &&
      isPos(t.radiusM) &&
      (point.x - t.x) ** 2 + (point.z - t.z) ** 2 < (t.radiusM + safeMargin) ** 2,
  );
}
