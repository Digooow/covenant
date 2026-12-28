import type { PlanarPoint, WorldMapLayout } from '@covenant/shared';
import { GrowableFloat32 } from './world-float-buffer.util';
import {
  type GrassProfile,
  type GroundCover,
  coverNoise,
  groundCoverFromSample,
} from './world-ground-cover.model';
import {
  FLAT_SLOPE,
  cornerBlend,
  packSlope,
  slopeReader,
  unpackSlope,
} from './world-grass-slope.model';
import { samplePaddedHeights } from './world-terrain-heightfield.model';

/**
 * Tufos de um tile, no formato compacto: por tufo, `scaleXZ·cos`, `scaleXZ·sin`, `scaleY`, x, y, z
 * e a inclinação do chão (7 números em vez dos 16 da matriz). A matriz só é montada no buffer do setor, que vai à placa:
 * os tiles guardados para remontar os setores ocupavam ~350 MB no Ultra só em matrizes.
 */
export interface InstanceBatch {
  readonly transforms: Float32Array;
  readonly tints: Float32Array;
  readonly count: number;
}

export interface TileKey {
  readonly tx: number;
  readonly tz: number;
}

export interface HeightGrid {
  /** Quanto o chão sobe por metro em x e em z, para a grama escurecer na ladeira junto com ele. */
  readonly slope?: (x: number, z: number) => readonly [number, number];
  readonly at: (x: number, z: number) => number;
}

export interface SampleGrid extends HeightGrid {
  readonly peak: (x: number, z: number) => number;
}

export const MATRIX_FLOATS = 16;
export const TRANSFORM_FLOATS = 7;
export const TINT_FLOATS = 4;

/**
 * Monta a matriz do tufo `index` (giro em Y e escala) a partir do formato compacto. A inclinação do
 * chão ocupa duas casas da última linha, que na matriz de um tufo são sempre zero. */
export function writeInstanceMatrix(
  transforms: Float32Array,
  index: number,
  out: Float32Array,
  at: number,
): void {
  const i = index * TRANSFORM_FLOATS;
  const a = transforms[i] ?? 0;
  const b = transforms[i + 1] ?? 0;
  out[at] = a;
  out[at + 1] = 0;
  out[at + 2] = -b;
  const [slopeX, slopeZ] = unpackSlope(transforms[i + 6] ?? FLAT_SLOPE);
  out[at + 3] = slopeX;
  out[at + 4] = 0;
  out[at + 5] = transforms[i + 2] ?? 0;
  out[at + 6] = 0;
  out[at + 7] = slopeZ;
  out[at + 8] = b;
  out[at + 9] = 0;
  out[at + 10] = a;
  out[at + 11] = 0;
  out[at + 12] = transforms[i + 3] ?? 0;
  out[at + 13] = transforms[i + 4] ?? 0;
  out[at + 14] = transforms[i + 5] ?? 0;
  out[at + 15] = 1;
}

export class BatchWriter {
  private readonly transforms = new GrowableFloat32(96);
  private readonly tints = new GrowableFloat32(64);

  constructor(private readonly grid?: HeightGrid) {}

  add(x: number, y: number, z: number, yaw: number, spread: number, lift: number): void {
    this.transforms.push4(spread * Math.cos(yaw), spread * Math.sin(yaw), lift, x);
    this.transforms.push2(y, z);
    this.transforms.push1(this.grid?.slope ? packSlope(this.grid.slope(x, z)) : FLAT_SLOPE);
  }

  tint(r: number, g: number, b: number, a: number): void {
    this.tints.push4(r, g, b, a);
  }

  build(): InstanceBatch {
    return {
      transforms: this.transforms.toExactFloat32Array(),
      tints: this.tints.toExactFloat32Array(),
      count: this.transforms.length / TRANSFORM_FLOATS,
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
  const row = steps + 1;
  const values = new Float32Array(row * row);
  for (let iz = 0; iz <= steps; iz += 1) {
    const z = originZ + iz * stepM;
    const base = iz * row;
    for (let ix = 0; ix <= steps; ix += 1) {
      values[base + ix] = sample({ x: originX + ix * stepM, z });
    }
  }
  const read = (ix: number, iz: number) =>
    values[Math.min(iz, steps) * row + Math.min(ix, steps)] ?? 0;
  return {
    at: cornerBlend({ originX, originZ, sampleM: stepM, steps }, read),
    peak: (x, z) => {
      const fx = Math.max(0, Math.min(steps, (x - originX) / stepM));
      const fz = Math.max(0, Math.min(steps, (z - originZ) / stepM));
      const ix = Math.floor(fx);
      const iz = Math.floor(fz);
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

export interface CellCover {
  readonly cover: GroundCover;
  readonly soil: CornerSoil;
}

interface MutableCover {
  lush: number;
  dry: number;
  forest: number;
  flowers: number;
  bare: number;
  soil: number;
  goldenSum: number;
  soilSum: number;
  heightSum: number;
  count: number;
}

function mergeCornerCover(acc: MutableCover, corner: GroundCover | null): void {
  if (!corner) return;
  acc.count += 1;
  acc.lush = Math.max(acc.lush, corner.lush);
  acc.dry = Math.max(acc.dry, corner.dry);
  acc.forest = Math.max(acc.forest, corner.forest);
  acc.flowers = Math.max(acc.flowers, corner.flowers);
  acc.bare = Math.max(acc.bare, corner.bare);
  acc.soil = Math.max(acc.soil, corner.soil);
  acc.goldenSum += corner.golden;
  acc.soilSum += corner.soil;
  acc.heightSum += corner.height;
}

export function cellCover(
  corners: readonly [
    GroundCover | null,
    GroundCover | null,
    GroundCover | null,
    GroundCover | null,
  ],
): CellCover | null {
  const acc: MutableCover = {
    lush: Number.NEGATIVE_INFINITY,
    dry: Number.NEGATIVE_INFINITY,
    forest: Number.NEGATIVE_INFINITY,
    flowers: Number.NEGATIVE_INFINITY,
    bare: Number.NEGATIVE_INFINITY,
    soil: Number.NEGATIVE_INFINITY,
    goldenSum: 0,
    soilSum: 0,
    heightSum: 0,
    count: 0,
  };
  for (let i = 0; i < 4; i += 1) mergeCornerCover(acc, corners[i] ?? null);
  if (acc.count === 0 || acc.soil <= 0) return null;
  return {
    cover: {
      height: acc.heightSum / acc.count,
      lush: acc.lush,
      dry: acc.dry,
      forest: acc.forest,
      flowers: acc.flowers,
      bare: acc.bare,
      soil: acc.soil,
      // Só entre os chãos gramados: na beira da trilha a terra diluía o dourado numa faixa verde.
      golden: Math.min(1, acc.goldenSum / acc.soilSum),
    },
    soil: [
      corners[0]?.soil ?? 0,
      corners[1]?.soil ?? 0,
      corners[2]?.soil ?? 0,
      corners[3]?.soil ?? 0,
    ],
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
  const slopes = new Float32Array(interiorSpan * interiorSpan * 2);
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
      slopes[idx * 2] = dx;
      slopes[idx * 2 + 1] = dz;
      const b = biomes[idx];
      covers[idx] = b
        ? groundCoverFromSample(layout, { x: originX + ix * sampleM, z }, height, { dx, dz }, b)
        : null;
    }
  }
  const read = (ix: number, iz: number) =>
    padded[(Math.min(steps, iz) + 1) * padSpan + Math.min(steps, ix) + 1] ?? 0;
  const frame = { originX, originZ, sampleM, steps };
  return {
    covers,
    grid: {
      slope: slopeReader(slopes, frame),
      at: cornerBlend(frame, read),
    },
  };
}
