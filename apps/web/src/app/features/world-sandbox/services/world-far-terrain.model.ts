import {
  type HardwareTier,
  type WorldMapLayout,
  hexColumnSpacing,
  hexRowSpacing,
  sampleSurfaceHeight,
} from '@covenant/shared';
import type { ChunkKey } from './world-hex-chunk.model';
import { TERRAIN_SPLAT_ATTRIBUTES } from './world-terrain-layers';
import {
  type TerrainSurface,
  chunkOrigin,
  splatWeightsAt,
  surfaceGradientAt,
} from './world-terrain-surface.model';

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

class FarSurfaceWriter {
  readonly positions: number[];
  readonly normals: number[];
  readonly indices: number[];
  readonly splat: number[][];

  constructor(base?: TerrainSurface) {
    this.positions = [...(base?.positions ?? [])];
    this.normals = [...(base?.normals ?? [])];
    this.indices = [...(base?.indices ?? [])];
    this.splat = TERRAIN_SPLAT_ATTRIBUTES.map((_, group) => [...(base?.splat[group] ?? [])]);
  }

  copyVertex(source: number, drop: number): number {
    const index = this.positions.length / 3;
    const base = source * 3;
    this.positions.push(
      this.positions[base] ?? 0,
      (this.positions[base + 1] ?? 0) - drop,
      this.positions[base + 2] ?? 0,
    );
    this.normals.push(
      this.normals[base] ?? 0,
      this.normals[base + 1] ?? 1,
      this.normals[base + 2] ?? 0,
    );
    this.splat.forEach((values) => values.push(...values.slice(source * 4, source * 4 + 4)));
    return index;
  }

  skirt(from: number, to: number): void {
    const lowFrom = this.copyVertex(from, FAR_TERRAIN_RULES.SKIRT_DEPTH_M);
    const lowTo = this.copyVertex(to, FAR_TERRAIN_RULES.SKIRT_DEPTH_M);
    this.indices.push(from, to, lowFrom, to, lowTo, lowFrom);
  }

  toSurface(): TerrainSurface {
    return {
      positions: this.positions,
      normals: this.normals,
      indices: this.indices,
      splat: this.splat,
    };
  }
}

function writeGridVertices(layout: WorldMapLayout, grid: TileGrid, writer: FarSurfaceWriter): void {
  const { tileChunks, cells } = grid.level;
  const origin = chunkOrigin(layout, {
    cx: grid.tile.cx * tileChunks,
    cz: grid.tile.cz * tileChunks,
  });
  const size = chunkSize(layout);
  const stepX = (tileChunks * size.x) / cells;
  const stepZ = (tileChunks * size.z) / cells;
  for (let row = 0; row <= cells; row += 1) {
    for (let col = 0; col <= cells; col += 1) {
      const point = { x: origin.x + col * stepX, z: origin.z + row * stepZ };
      const height = sampleSurfaceHeight(layout, point);
      const gradient = surfaceGradientAt(layout, point);
      const length = Math.hypot(gradient.dx, 1, gradient.dz);
      writer.positions.push(point.x, height, point.z);
      writer.normals.push(-gradient.dx / length, 1 / length, -gradient.dz / length);
      const weights = splatWeightsAt(layout, point, height, gradient);
      TERRAIN_SPLAT_ATTRIBUTES.forEach((attribute, group) => {
        writer.splat[group]?.push(...attribute.layers.map((layer) => weights[layer]));
      });
    }
  }
}

function writeCell(grid: TileGrid, writer: FarSurfaceWriter, col: number, row: number): void {
  const span = grid.level.cells + 1;
  const lower = row * span + col;
  const upper = lower + span;
  writer.indices.push(lower, lower + 1, upper, lower + 1, upper + 1, upper);
  if (!isOpenCell(grid, col, row - 1)) writer.skirt(lower + 1, lower);
  if (!isOpenCell(grid, col, row + 1)) writer.skirt(upper, upper + 1);
  if (!isOpenCell(grid, col - 1, row)) writer.skirt(lower, upper);
  if (!isOpenCell(grid, col + 1, row)) writer.skirt(upper + 1, lower + 1);
}

export function buildFarTerrainTile(
  layout: WorldMapLayout,
  level: FarTerrainLevel,
  tile: ChunkKey,
  covered: ChunkCoverage,
): TerrainSurface | null {
  const grid: TileGrid = { level, tile, covered };
  const writer = new FarSurfaceWriter();
  writeGridVertices(layout, grid, writer);
  for (let row = 0; row < level.cells; row += 1) {
    for (let col = 0; col < level.cells; col += 1) {
      if (isOpenCell(grid, col, row)) writeCell(grid, writer, col, row);
    }
  }
  return writer.indices.length > 0 ? writer.toSurface() : null;
}

export function withBorderSkirts(
  surface: TerrainSurface,
  cellsX: number,
  cellsZ: number,
): TerrainSurface {
  const writer = new FarSurfaceWriter(surface);
  const span = cellsX + 1;
  for (let col = 0; col < cellsX; col += 1) {
    writer.skirt(col + 1, col);
    writer.skirt(cellsZ * span + col, cellsZ * span + col + 1);
  }
  for (let row = 0; row < cellsZ; row += 1) {
    writer.skirt(row * span, (row + 1) * span);
    writer.skirt((row + 1) * span + cellsX, row * span + cellsX);
  }
  return writer.toSurface();
}
