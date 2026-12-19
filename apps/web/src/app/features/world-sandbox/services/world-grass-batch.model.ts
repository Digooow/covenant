import type { PlanarPoint, WorldMapLayout } from '@covenant/shared';
import {
  type GrassProfile,
  type GroundCover,
  coverNoise,
  groundCoverFromSample,
} from './world-ground-cover.model';
import { samplePaddedHeights } from './world-terrain-heightfield.model';

export interface InstanceBatch {
  readonly matrices: Float32Array;
  readonly tints: Float32Array;
  readonly count: number;
}

export interface TileKey {
  readonly tx: number;
  readonly tz: number;
}

export interface HeightGrid {
  readonly at: (x: number, z: number) => number;
}

export interface SampleGrid extends HeightGrid {
  readonly peak: (x: number, z: number) => number;
}

export const MATRIX_FLOATS = 16;
export const TINT_FLOATS = 4;

export class BatchWriter {
  private readonly matrices: number[] = [];
  private readonly tints: number[] = [];

  add(x: number, y: number, z: number, yaw: number, spread: number, lift: number): void {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    this.matrices.push(
      spread * c,
      0,
      -spread * s,
      0,
      0,
      lift,
      0,
      0,
      spread * s,
      0,
      spread * c,
      0,
      x,
      y,
      z,
      1,
    );
  }

  tint(r: number, g: number, b: number, a: number): void {
    this.tints.push(r, g, b, a);
  }

  build(): InstanceBatch {
    return {
      matrices: new Float32Array(this.matrices),
      tints: new Float32Array(this.tints),
      count: this.matrices.length / MATRIX_FLOATS,
    };
  }
}

export function tileSampleGrid(
  tile: TileKey,
  [tileM, stepM]: readonly [number, number],
  sample: (point: PlanarPoint) => number,
): SampleGrid {
  const steps = tileM / stepM;
  const originX = tile.tx * tileM;
  const originZ = tile.tz * tileM;
  const values: number[] = [];
  for (let iz = 0; iz <= steps; iz += 1) {
    for (let ix = 0; ix <= steps; ix += 1) {
      values.push(sample({ x: originX + ix * stepM, z: originZ + iz * stepM }));
    }
  }
  const row = steps + 1;
  const read = (ix: number, iz: number) =>
    values[Math.min(steps, iz) * row + Math.min(steps, ix)] ?? 0;
  const locate = (x: number, z: number) => {
    const fx = Math.max(0, Math.min(steps, (x - originX) / stepM));
    const fz = Math.max(0, Math.min(steps, (z - originZ) / stepM));
    return [Math.floor(fx), Math.floor(fz), fx % 1, fz % 1] as const;
  };
  return {
    at: (x, z) => {
      const [ix, iz, u, v] = locate(x, z);
      const top = read(ix, iz) * (1 - u) + read(ix + 1, iz) * u;
      const bottom = read(ix, iz + 1) * (1 - u) + read(ix + 1, iz + 1) * u;
      return top * (1 - v) + bottom * v;
    },
    peak: (x, z) => {
      const [ix, iz] = locate(x, z);
      return Math.max(read(ix, iz), read(ix + 1, iz), read(ix, iz + 1), read(ix + 1, iz + 1));
    },
  };
}

export type CornerSoil = readonly [number, number, number, number];

export interface CellContext {
  readonly cx: number;
  readonly cz: number;
  readonly cover: GroundCover;
  readonly soil: CornerSoil;
  readonly road: SampleGrid;
  readonly grid: HeightGrid;
  readonly profile: GrassProfile;
}

const unit = (value: number) => Math.min(1, Math.max(0, value));

const ROAD_CLEAR = [0.1, 0.45] as const;

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = unit((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function soilAt(cell: CellContext, x: number, z: number): number {
  const size = cell.profile.grid.sampleM;
  const u = unit((x - cell.cx) / size + 0.5);
  const v = unit((z - cell.cz) / size + 0.5);
  const [west, east, northWest, northEast] = cell.soil;
  return (west * (1 - u) + east * u) * (1 - v) + (northWest * (1 - u) + northEast * u) * v;
}

/** Primo grande para embaralhar a ordem das subcélulas sem repetir padrão entre células. */
const STRATA_STRIDE = 7_919;

/**
 * Posição dentro da célula. Com `count`, a célula é dividida numa grade de subcélulas e cada
 * instância cai numa subcélula diferente (amostragem estratificada): a cobertura fica uniforme,
 * sem os aglomerados e clareiras que o sorteio livre deixa e que mostram o chão por baixo.
 */
function spotInCell(
  cell: CellContext,
  index: number,
  salt: number,
  count: number,
): readonly [number, number] {
  const size = cell.profile.grid.sampleM;
  const u = coverNoise(cell.cx, cell.cz, index * 7 + salt);
  const v = coverNoise(cell.cx, cell.cz, index * 7 + salt + 1);
  if (count <= 1) return [cell.cx + (u - 0.5) * size, cell.cz + (v - 0.5) * size];
  const side = Math.ceil(Math.sqrt(count));
  const slots = side * side;
  const shift = Math.floor(coverNoise(cell.cx, cell.cz, salt + 5) * slots);
  const slot = (index * STRATA_STRIDE + shift) % slots;
  const step = size / side;
  const left = cell.cx - size / 2;
  const top = cell.cz - size / 2;
  return [left + ((slot % side) + u) * step, top + (Math.floor(slot / side) + v) * step];
}

export function jitter(
  cell: CellContext,
  index: number,
  salt: number,
  count = 0,
): readonly [number, number] | null {
  const [x, z] = spotInCell(cell, index, salt, count);
  const keep = coverNoise(x, z, index * 7 + salt + 3) * cell.cover.soil;
  const [clearAt, roadAt] = ROAD_CLEAR;
  const ground = soilAt(cell, x, z) * (1 - smoothstep(clearAt, roadAt, cell.road.peak(x, z)));
  return keep < ground ? [x, z] : null;
}

export function cellCount(cell: CellContext, perM2: number, share: number): number {
  const area = cell.profile.grid.sampleM ** 2;
  return Math.round(area * perM2 * Math.min(1, Math.max(0, share)));
}

type CoverPeak = Exclude<keyof GroundCover, 'height'>;

const COVER_PEAKS: readonly CoverPeak[] = ['lush', 'dry', 'forest', 'flowers', 'bare', 'soil'];

export interface CellCover {
  readonly cover: GroundCover;
  readonly soil: CornerSoil;
}

export function cellCover(
  corners: readonly [
    GroundCover | null,
    GroundCover | null,
    GroundCover | null,
    GroundCover | null,
  ],
): CellCover | null {
  const present = corners.filter((corner): corner is GroundCover => corner !== null);
  if (present.length === 0) return null;
  const peak = (key: CoverPeak) => Math.max(...present.map((corner) => corner[key]));
  const peaks = Object.fromEntries(COVER_PEAKS.map((key) => [key, peak(key)])) as Record<
    CoverPeak,
    number
  >;
  if (peaks.soil <= 0) return null;
  const height = present.reduce((sum, corner) => sum + corner.height, 0) / present.length;
  const [west, east, northWest, northEast] = corners.map((corner) => corner?.soil ?? 0);
  return {
    cover: { height, ...peaks },
    soil: [west ?? 0, east ?? 0, northWest ?? 0, northEast ?? 0],
  };
}

export function buildTileSurfaceData(
  layout: WorldMapLayout,
  tile: TileKey,
  profile: GrassProfile,
): { readonly grid: HeightGrid; readonly covers: readonly (GroundCover | null)[] } {
  const { tileM, sampleM } = profile.grid;
  const steps = tileM / sampleM;
  const originX = tile.tx * tileM;
  const originZ = tile.tz * tileM;
  const { padded, biomes } = samplePaddedHeights(layout, {
    originX,
    originZ,
    cellsX: steps,
    cellsZ: steps,
    stepX: sampleM,
    stepZ: sampleM,
  });
  const padSpan = steps + 3;
  const interiorSpan = steps + 1;
  const covers = Array.from<GroundCover | null>({ length: interiorSpan * interiorSpan });
  const inv2 = 1 / (2 * sampleM);
  for (let iz = 0; iz <= steps; iz += 1) {
    const z = originZ + iz * sampleM;
    const padRow = (iz + 1) * padSpan;
    for (let ix = 0; ix <= steps; ix += 1) {
      const idx = iz * interiorSpan + ix;
      const height = padded[padRow + ix + 1] ?? 0;
      const dx = ((padded[padRow + ix + 2] ?? height) - (padded[padRow + ix] ?? height)) * inv2;
      const dz =
        ((padded[padRow + padSpan + ix + 1] ?? height) -
          (padded[padRow - padSpan + ix + 1] ?? height)) *
        inv2;
      const b = biomes[idx];
      covers[idx] = b
        ? groundCoverFromSample(layout, { x: originX + ix * sampleM, z }, height, { dx, dz }, b)
        : null;
    }
  }
  const read = (ix: number, iz: number) =>
    padded[(Math.min(steps, iz) + 1) * padSpan + Math.min(steps, ix) + 1] ?? 0;
  return {
    covers,
    grid: {
      at: (x, z) => {
        const fx = Math.max(0, Math.min(steps, (x - originX) / sampleM));
        const fz = Math.max(0, Math.min(steps, (z - originZ) / sampleM));
        const ix = Math.floor(fx);
        const iz = Math.floor(fz);
        const u = fx - ix;
        const v = fz - iz;
        const top = read(ix, iz) * (1 - u) + read(ix + 1, iz) * u;
        const bottom = read(ix, iz + 1) * (1 - u) + read(ix + 1, iz + 1) * u;
        return top * (1 - v) + bottom * v;
      },
    },
  };
}
