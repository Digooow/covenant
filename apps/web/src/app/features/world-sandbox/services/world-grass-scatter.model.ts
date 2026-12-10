import { type WorldMapLayout, sampleSurfaceHeight } from '@covenant/shared';
import {
  GROUND_COVER_RULES,
  type GrassProfile,
  type GroundCover,
  coverNoise,
  groundCoverAt,
  shaftForestAt,
} from './world-ground-cover.model';

export interface InstanceBatch {
  readonly matrices: Float32Array;
  readonly tints: Float32Array;
  readonly count: number;
}

export interface TileScatter {
  readonly grass: InstanceBatch;
  readonly flowers: InstanceBatch;
  readonly ferns: InstanceBatch;
  readonly shafts: InstanceBatch;
}

export interface TileKey {
  readonly tx: number;
  readonly tz: number;
}

type Rgb = readonly [number, number, number];

const FLOWER_COLORS: readonly Rgb[] = [
  [0.95, 0.32, 0.22],
  [0.98, 0.95, 0.88],
  [1, 0.82, 0.25],
  [0.55, 0.65, 1],
  [0.95, 0.55, 0.75],
];

const SCATTER = {
  SINK_M: 0.02,
  GRASS_SCALE_MIN: 0.7,
  GRASS_SCALE_SPAN: 0.8,
  GRASS_LUSH_STRETCH: 0.5,
  GRASS_STRETCH_BASE: 0.8,
  PATCH_FREQ_X: 0.21,
  PATCH_FREQ_Z: 0.19,
  PATCH_WARP: 0.17,
  PATCH_SKEW: 0.07,
  TONE_BASE: 0.82,
  TONE_PATCH: 0.14,
  TONE_JITTER: 0.16,
  DRY_RED: 0.55,
  DRY_GREEN: 0.05,
  DRY_BLUE: 0.45,
  FLOWER_SCALE_MIN: 0.7,
  FLOWER_SCALE_SPAN: 0.6,
  FLOWER_PATCH_M: 6,
  FLOWER_PATCH_LOYALTY: 0.75,
  FERN_SCALE_MIN: 0.85,
  FERN_SCALE_SPAN: 0.9,
  FERN_TONE_MIN: 0.72,
  FERN_TONE_SPAN: 0.22,
  SHAFT_LIFT_M: 0,
} as const;

const MATRIX_FLOATS = 16;
const TINT_FLOATS = 4;
const FULL_TURN = Math.PI * 2;

class BatchWriter {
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

export { MATRIX_FLOATS, TINT_FLOATS };

interface HeightGrid {
  readonly at: (x: number, z: number) => number;
}

function tileHeightGrid(layout: WorldMapLayout, tile: TileKey): HeightGrid {
  const { TILE_M, SAMPLE_M } = GROUND_COVER_RULES;
  const steps = TILE_M / SAMPLE_M;
  const originX = tile.tx * TILE_M;
  const originZ = tile.tz * TILE_M;
  const heights: number[] = [];
  for (let iz = 0; iz <= steps; iz += 1) {
    for (let ix = 0; ix <= steps; ix += 1) {
      heights.push(
        sampleSurfaceHeight(layout, { x: originX + ix * SAMPLE_M, z: originZ + iz * SAMPLE_M }),
      );
    }
  }
  const row = steps + 1;
  const read = (ix: number, iz: number) =>
    heights[Math.min(steps, iz) * row + Math.min(steps, ix)] ?? 0;
  return {
    at: (x, z) => {
      const fx = Math.max(0, Math.min(steps, (x - originX) / SAMPLE_M));
      const fz = Math.max(0, Math.min(steps, (z - originZ) / SAMPLE_M));
      const ix = Math.floor(fx);
      const iz = Math.floor(fz);
      const u = fx - ix;
      const v = fz - iz;
      const top = read(ix, iz) * (1 - u) + read(ix + 1, iz) * u;
      const bottom = read(ix, iz + 1) * (1 - u) + read(ix + 1, iz + 1) * u;
      return top * (1 - v) + bottom * v;
    },
  };
}

interface CellContext {
  readonly cx: number;
  readonly cz: number;
  readonly cover: GroundCover;
  readonly grid: HeightGrid;
  readonly profile: GrassProfile;
}

function jitter(cell: CellContext, index: number, salt: number): readonly [number, number] {
  const size = GROUND_COVER_RULES.SAMPLE_M;
  return [
    cell.cx + (coverNoise(cell.cx, cell.cz, index * 7 + salt) - 0.5) * size,
    cell.cz + (coverNoise(cell.cx, cell.cz, index * 7 + salt + 1) - 0.5) * size,
  ];
}

function cellCount(perM2: number, share: number): number {
  const area = GROUND_COVER_RULES.SAMPLE_M ** 2;
  return Math.round(area * perM2 * Math.min(1, Math.max(0, share)));
}

function scatterGrass(cell: CellContext, out: BatchWriter): void {
  const { cover } = cell;
  const count = cellCount(cell.profile.clumpsPerM2, cover.lush + cover.dry);
  const dryMix = Math.min(1, cover.dry / Math.max(0.01, cover.lush + cover.dry));
  for (let i = 0; i < count; i += 1) {
    const [x, z] = jitter(cell, i, 0);
    const scale = SCATTER.GRASS_SCALE_MIN + coverNoise(x, z, 2) * SCATTER.GRASS_SCALE_SPAN;
    const stretch =
      SCATTER.GRASS_STRETCH_BASE + Math.min(1, cover.lush) * SCATTER.GRASS_LUSH_STRETCH;
    out.add(
      x,
      cell.grid.at(x, z) - SCATTER.SINK_M,
      z,
      coverNoise(x + 0.5, z - 0.5, i + 5) * FULL_TURN,
      scale,
      scale * stretch,
    );
    const patch =
      Math.sin(x * SCATTER.PATCH_FREQ_X + Math.sin(z * SCATTER.PATCH_WARP) * 2) *
      Math.cos(z * SCATTER.PATCH_FREQ_Z - x * SCATTER.PATCH_SKEW);
    const tone =
      SCATTER.TONE_BASE + patch * SCATTER.TONE_PATCH + coverNoise(x, z, 9) * SCATTER.TONE_JITTER;
    out.tint(
      tone * (1 + dryMix * SCATTER.DRY_RED),
      tone * (1 - dryMix * SCATTER.DRY_GREEN),
      tone * (1 - dryMix * SCATTER.DRY_BLUE),
      1,
    );
  }
}

function scatterFlowers(cell: CellContext, out: BatchWriter): void {
  const { cover } = cell;
  const count = cellCount(
    cell.profile.flowersPerM2,
    Math.min(1, cover.flowers) * Math.min(1, cover.lush),
  );
  for (let i = 0; i < count; i += 1) {
    const [x, z] = jitter(cell, i, 30);
    const scale = SCATTER.FLOWER_SCALE_MIN + coverNoise(x, z, 32) * SCATTER.FLOWER_SCALE_SPAN;
    out.add(
      x,
      cell.grid.at(x, z) - SCATTER.SINK_M,
      z,
      coverNoise(x, z, i) * FULL_TURN,
      scale,
      scale,
    );
    const patchColor = Math.floor(
      coverNoise(
        Math.floor(x / SCATTER.FLOWER_PATCH_M),
        Math.floor(z / SCATTER.FLOWER_PATCH_M),
        4,
      ) * FLOWER_COLORS.length,
    );
    const pick =
      coverNoise(x, z, 11) < SCATTER.FLOWER_PATCH_LOYALTY
        ? patchColor
        : Math.floor(coverNoise(x, z, 12) * FLOWER_COLORS.length);
    const [r, g, b] = FLOWER_COLORS[pick] ?? FLOWER_COLORS[0] ?? [1, 1, 1];
    out.tint(r, g, b, 0);
  }
}

function scatterFerns(cell: CellContext, out: BatchWriter): void {
  const count = cellCount(cell.profile.undergrowthPerM2, cell.cover.forest ** 2);
  for (let i = 0; i < count; i += 1) {
    const [x, z] = jitter(cell, i, 90);
    const scale = SCATTER.FERN_SCALE_MIN + coverNoise(x, z, 92) * SCATTER.FERN_SCALE_SPAN;
    out.add(
      x,
      cell.grid.at(x, z) - SCATTER.SINK_M,
      z,
      coverNoise(x - 0.5, z + 0.5, i + 93) * FULL_TURN,
      scale,
      scale,
    );
    const tone = SCATTER.FERN_TONE_MIN + coverNoise(x, z, 96) * SCATTER.FERN_TONE_SPAN;
    out.tint(tone * 0.85, tone, tone * 0.7, 1);
  }
}

function scatterShaft(
  layout: WorldMapLayout,
  tile: TileKey,
  profile: GrassProfile,
  grid: HeightGrid,
): InstanceBatch {
  const out = new BatchWriter();
  const { TILE_M } = GROUND_COVER_RULES;
  const centre = { x: (tile.tx + 0.5) * TILE_M, z: (tile.tz + 0.5) * TILE_M };
  const forest = profile.shaftChance > 0 ? shaftForestAt(layout, centre) : 0;
  if (forest > 0 && coverNoise(tile.tx, tile.tz, 77) < profile.shaftChance * forest) {
    const x = tile.tx * TILE_M + coverNoise(tile.tx, tile.tz, 78) * TILE_M;
    const z = tile.tz * TILE_M + coverNoise(tile.tx, tile.tz, 79) * TILE_M;
    out.add(x, grid.at(x, z) + SCATTER.SHAFT_LIFT_M, z, 0, 1, 1);
  }
  return out.build();
}

export function scatterGrassTile(
  layout: WorldMapLayout,
  tile: TileKey,
  profile: GrassProfile,
): TileScatter {
  const { TILE_M, SAMPLE_M } = GROUND_COVER_RULES;
  const grid = tileHeightGrid(layout, tile);
  const writers = {
    grass: new BatchWriter(),
    flowers: new BatchWriter(),
    ferns: new BatchWriter(),
  };
  const steps = TILE_M / SAMPLE_M;
  for (let sx = 0; sx < steps; sx += 1) {
    for (let sz = 0; sz < steps; sz += 1) {
      const cx = tile.tx * TILE_M + (sx + 0.5) * SAMPLE_M;
      const cz = tile.tz * TILE_M + (sz + 0.5) * SAMPLE_M;
      const cover = groundCoverAt(layout, { x: cx, z: cz });
      if (!cover) continue;
      const cell: CellContext = { cx, cz, cover, grid, profile };
      scatterGrass(cell, writers.grass);
      scatterFlowers(cell, writers.flowers);
      scatterFerns(cell, writers.ferns);
    }
  }
  return {
    grass: writers.grass.build(),
    flowers: writers.flowers.build(),
    ferns: writers.ferns.build(),
    shafts: scatterShaft(layout, tile, profile, grid),
  };
}
