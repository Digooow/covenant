import {
  type HardwareTier,
  type WorldMapLayout,
  hexColumnSpacing,
  hexRowSpacing,
} from '@covenant/shared';
import type { ChunkKey } from './world-hex-chunk.model';
import { type TerrainSurface, chunkOrigin } from './world-terrain-surface.model';
import { sampleTerrainGridVertices } from './world-terrain-heightfield.model';

export interface FarTerrainLevel {
  readonly tileChunks: number;
  readonly cells: number;
  readonly radiusTiles: number;
}

export interface WorldViewProfile {
  readonly levels: readonly FarTerrainLevel[];
}

export interface WorldViewDistances {
  readonly reachM: number;
  readonly fogStartM: number;
  readonly fogEndM: number;
  readonly cameraMaxZ: number;
  readonly skyDomeDiameterM: number;
}

export type ChunkCoverage = (cx: number, cz: number) => boolean;

const NEAR_LEVEL: FarTerrainLevel = { tileChunks: 4, cells: 16, radiusTiles: 3 };
const WIDE_LEVEL: FarTerrainLevel = { tileChunks: 16, cells: 16, radiusTiles: 2 };

export const WORLD_VIEW_PROFILES: Readonly<Record<HardwareTier, WorldViewProfile>> = {
  lite: { levels: [{ ...NEAR_LEVEL, radiusTiles: 2 }] },
  balanced: { levels: [NEAR_LEVEL, WIDE_LEVEL] },
  ultra: {
    levels: [
      { ...NEAR_LEVEL, radiusTiles: 4 },
      { ...WIDE_LEVEL, radiusTiles: 3 },
    ],
  },
};

export const FAR_TERRAIN_RULES = {
  SKIRT_DEPTH_M: 3,
  FOG_START_SHARE: 0.62,
  CAMERA_REACH_SHARE: 1.6,
  SKY_DOME_SHARE: 0.92,
} as const;

function chunkSize(layout: WorldMapLayout): { readonly x: number; readonly z: number } {
  return {
    x: layout.chunkHexes * hexColumnSpacing(layout.hexRadiusM),
    z: layout.chunkHexes * hexRowSpacing(layout.hexRadiusM),
  };
}

export function worldViewDistances(
  layout: WorldMapLayout,
  profile: WorldViewProfile,
): WorldViewDistances {
  const size = chunkSize(layout);
  const reachM = profile.levels.reduce(
    (reach, level) =>
      Math.max(reach, level.radiusTiles * level.tileChunks * Math.min(size.x, size.z)),
    0,
  );
  return {
    reachM,
    fogStartM: reachM * FAR_TERRAIN_RULES.FOG_START_SHARE,
    fogEndM: reachM,
    cameraMaxZ: reachM * FAR_TERRAIN_RULES.CAMERA_REACH_SHARE,
    skyDomeDiameterM:
      2 * reachM * FAR_TERRAIN_RULES.CAMERA_REACH_SHARE * FAR_TERRAIN_RULES.SKY_DOME_SHARE,
  };
}

export function farTileKeyAt(level: FarTerrainLevel, chunk: ChunkKey): ChunkKey {
  return {
    cx: Math.floor(chunk.cx / level.tileChunks),
    cz: Math.floor(chunk.cz / level.tileChunks),
  };
}

interface TileGrid {
  readonly level: FarTerrainLevel;
  readonly tile: ChunkKey;
  readonly covered: ChunkCoverage;
}

function cellChunk(grid: TileGrid, col: number, row: number): ChunkKey {
  const { tileChunks, cells } = grid.level;
  return {
    cx: grid.tile.cx * tileChunks + Math.floor((col * tileChunks) / cells),
    cz: grid.tile.cz * tileChunks + Math.floor((row * tileChunks) / cells),
  };
}

function isOpenCell(grid: TileGrid, col: number, row: number): boolean {
  const { cells } = grid.level;
  if (col < 0 || row < 0 || col >= cells || row >= cells) return false;
  const chunk = cellChunk(grid, col, row);
  return !grid.covered(chunk.cx, chunk.cz);
}

interface SkirtEdge {
  readonly from: number;
  readonly to: number;
}

function copySkirtVertex(
  positions: Float32Array,
  normals: Float32Array,
  splat: readonly Float32Array[],
  source: number,
  dest: number,
): void {
  const s3 = source * 3;
  const d3 = dest * 3;
  positions[d3] = positions[s3] ?? 0;
  positions[d3 + 1] = (positions[s3 + 1] ?? 0) - FAR_TERRAIN_RULES.SKIRT_DEPTH_M;
  positions[d3 + 2] = positions[s3 + 2] ?? 0;
  normals[d3] = normals[s3] ?? 0;
  normals[d3 + 1] = normals[s3 + 1] ?? 1;
  normals[d3 + 2] = normals[s3 + 2] ?? 0;
  const s4 = source * 4;
  const d4 = dest * 4;
  for (const channel of splat) {
    channel[d4] = channel[s4] ?? 0;
    channel[d4 + 1] = channel[s4 + 1] ?? 0;
    channel[d4 + 2] = channel[s4 + 2] ?? 0;
    channel[d4 + 3] = channel[s4 + 3] ?? 0;
  }
}

function appendSkirts(
  base: {
    readonly positions: Float32Array;
    readonly normals: Float32Array;
    readonly splat: readonly Float32Array[];
    readonly indices: Uint32Array;
    readonly bounds?: NonNullable<TerrainSurface['bounds']>;
  },
  skirts: readonly SkirtEdge[],
): TerrainSurface {
  const baseVerts = base.positions.length / 3;
  const totalVerts = baseVerts + skirts.length * 2;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const splat = base.splat.map((src) => {
    const dst = new Float32Array(totalVerts * 4);
    dst.set(src);
    return dst;
  });
  positions.set(base.positions);
  normals.set(base.normals);

  const indices = new Uint32Array(base.indices.length + skirts.length * 6);
  indices.set(base.indices);

  let nextVert = baseVerts;
  let nextIdx = base.indices.length;
  for (const { from, to } of skirts) {
    const lowFrom = nextVert;
    const lowTo = nextVert + 1;
    nextVert += 2;
    copySkirtVertex(positions, normals, splat, from, lowFrom);
    copySkirtVertex(positions, normals, splat, to, lowTo);
    indices[nextIdx] = from;
    indices[nextIdx + 1] = to;
    indices[nextIdx + 2] = lowFrom;
    indices[nextIdx + 3] = to;
    indices[nextIdx + 4] = lowTo;
    indices[nextIdx + 5] = lowFrom;
    nextIdx += 6;
  }
  const bounds = base.bounds
    ? {
        min: [
          base.bounds.min[0],
          base.bounds.min[1] - FAR_TERRAIN_RULES.SKIRT_DEPTH_M,
          base.bounds.min[2],
        ] as const,
        max: base.bounds.max,
      }
    : undefined;
  return { positions, normals, indices, splat, bounds };
}

function collectOpenCells(grid: TileGrid): {
  readonly openMask: Uint8Array;
  readonly openCount: number;
} {
  const { cells } = grid.level;
  const openMask = new Uint8Array(cells * cells);
  let openCount = 0;
  for (let row = 0; row < cells; row += 1) {
    for (let col = 0; col < cells; col += 1) {
      if (isOpenCell(grid, col, row)) {
        openMask[row * cells + col] = 1;
        openCount += 1;
      }
    }
  }
  return { openMask, openCount };
}

function appendCellQuadsAndSkirts(
  state: {
    readonly indices: Uint32Array;
    readonly skirts: SkirtEdge[];
    readonly openMask: Uint8Array;
    readonly cells: number;
    idxOffset: number;
  },
  col: number,
  row: number,
): void {
  const { cells, openMask, indices, skirts } = state;
  const isOpen = (c: number, r: number): boolean =>
    c >= 0 && r >= 0 && c < cells && r < cells && openMask[r * cells + c] === 1;
  const lower = row * (cells + 1) + col;
  const upper = lower + cells + 1;
  const off = state.idxOffset;
  indices[off] = lower;
  indices[off + 1] = lower + 1;
  indices[off + 2] = upper;
  indices[off + 3] = lower + 1;
  indices[off + 4] = upper + 1;
  indices[off + 5] = upper;
  state.idxOffset = off + 6;
  if (!isOpen(col, row - 1)) skirts.push({ from: lower + 1, to: lower });
  if (!isOpen(col, row + 1)) skirts.push({ from: upper, to: upper + 1 });
  if (!isOpen(col - 1, row)) skirts.push({ from: lower, to: upper });
  if (!isOpen(col + 1, row)) skirts.push({ from: upper + 1, to: lower + 1 });
}

function buildFarCellIndices(
  cells: number,
  openMask: Uint8Array,
  openCount: number,
): { readonly indices: Uint32Array; readonly skirts: readonly SkirtEdge[] } {
  const state = {
    indices: new Uint32Array(openCount * 6),
    skirts: [] as SkirtEdge[],
    openMask,
    cells,
    idxOffset: 0,
  };
  for (let row = 0; row < cells; row += 1) {
    for (let col = 0; col < cells; col += 1) {
      if (openMask[row * cells + col] === 1) appendCellQuadsAndSkirts(state, col, row);
    }
  }
  return { indices: state.indices, skirts: state.skirts };
}

export function collectFarTileOpenCells(
  level: FarTerrainLevel,
  tile: ChunkKey,
  covered: ChunkCoverage,
): { readonly openMask: Uint8Array; readonly openCount: number } {
  return collectOpenCells({ level, tile, covered });
}

export function buildFarTerrainTileFromMask(
  layout: WorldMapLayout,
  level: FarTerrainLevel,
  tile: ChunkKey,
  openMask: Uint8Array,
  openCount: number,
): TerrainSurface | null {
  if (openCount === 0) return null;
  const { tileChunks, cells } = level;
  const origin = chunkOrigin(layout, {
    cx: tile.cx * tileChunks,
    cz: tile.cz * tileChunks,
  });
  const size = chunkSize(layout);
  const vertices = sampleTerrainGridVertices(layout, {
    originX: origin.x,
    originZ: origin.z,
    cellsX: cells,
    cellsZ: cells,
    stepX: (tileChunks * size.x) / cells,
    stepZ: (tileChunks * size.z) / cells,
  });
  const { indices, skirts } = buildFarCellIndices(cells, openMask, openCount);
  return appendSkirts({ ...vertices, indices }, skirts);
}

export function buildFarTerrainTile(
  layout: WorldMapLayout,
  level: FarTerrainLevel,
  tile: ChunkKey,
  covered: ChunkCoverage,
): TerrainSurface | null {
  const { openMask, openCount } = collectFarTileOpenCells(level, tile, covered);
  return buildFarTerrainTileFromMask(layout, level, tile, openMask, openCount);
}

export function withBorderSkirts(
  surface: TerrainSurface,
  cellsX: number,
  cellsZ: number,
): TerrainSurface {
  const skirts: SkirtEdge[] = [];
  const span = cellsX + 1;
  for (let col = 0; col < cellsX; col += 1) {
    skirts.push(
      { from: col + 1, to: col },
      { from: cellsZ * span + col, to: cellsZ * span + col + 1 },
    );
  }
  for (let row = 0; row < cellsZ; row += 1) {
    skirts.push(
      { from: row * span, to: (row + 1) * span },
      { from: (row + 1) * span + cellsX, to: row * span + cellsX },
    );
  }
  return appendSkirts(surface, skirts);
}
