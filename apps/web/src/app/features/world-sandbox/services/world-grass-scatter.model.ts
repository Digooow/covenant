import { type WorldMapLayout, sampleBiomeWeights } from '@covenant/shared';
import {
  BatchWriter,
  type CellContext,
  type HeightGrid,
  type InstanceBatch,
  type SampleGrid,
  type TileKey,
  cellCount,
  cellCover,
  jitter,
  tileSampleGrid,
} from './world-grass-batch.model';
import { roadWeightAt } from './world-terrain-surface.model';
import { samplePaddedHeights } from './world-terrain-heightfield.model';
import { scatterFlowers } from './world-flower-scatter.model';
import {
  type GrassProfile,
  type GroundCover,
  NEAR_GRID,
  coverNoise,
  groundCoverFromSample,
  shaftForestAt,
} from './world-ground-cover.model';

export type { InstanceBatch, TileKey } from './world-grass-batch.model';
export { MATRIX_FLOATS, TINT_FLOATS } from './world-grass-batch.model';

export interface TileScatter {
  readonly grass: InstanceBatch;
  readonly flowers: InstanceBatch;
  readonly ferns: InstanceBatch;
  readonly shafts: InstanceBatch;
}

type Rgb = readonly [number, number, number];

const ODD_BLADES: readonly (readonly [number, Rgb])[] = [
  [0.05, [1.32, 0.98, 1.55]],
  [0.03, [1.15, 0.62, 0.42]],
  [0.02, [1.3, 0.74, 0.62]],
];

const SCATTER = {
  SINK_M: 0.02,
  GRASS_SCALE_MIN: 0.72,
  GRASS_SCALE_SPAN: 0.48,
  HEIGHT_PERIOD_M: 23,
  HEIGHT_LAWN: 0.6,
  HEIGHT_SPAN: 0.55,
  HEIGHT_DRY_BONUS: 0.25,
  HEIGHT_FOREST_BONUS: 0.25,
  PATCH_FREQ_X: 0.21,
  PATCH_FREQ_Z: 0.19,
  PATCH_WARP: 0.17,
  PATCH_SKEW: 0.07,
  YELLOW_PERIOD_M: 17,
  YELLOW_MAX: 0.45,
  TONE_BASE: 0.82,
  TONE_PATCH: 0.14,
  TONE_JITTER: 0.16,
  DRY_RED: 0.55,
  DRY_GREEN: 0.05,
  DRY_BLUE: 0.45,
  FERN_SCALE_MIN: 0.85,
  FERN_SCALE_SPAN: 0.9,
  FERN_TONE_MIN: 0.72,
  FERN_TONE_SPAN: 0.22,
  SHAFT_LIFT_M: 0,
  LOW_HEIGHT_M: 0.38,
  LOW_HEIGHT_SPAN_M: 0.25,
  LOW_SCALE_MIN: 0.8,
  LOW_SCALE_SPAN: 0.5,
  LOW_TONE: 0.78,
} as const;

const FULL_TURN = Math.PI * 2;

function wave(x: number, z: number, period: number): number {
  const k = FULL_TURN / period;
  return (
    0.5 +
    0.25 * Math.sin(x * k + Math.sin(z * k * 0.7) * 1.3) +
    0.25 * Math.sin(z * k * 1.1 - x * k * 0.4)
  );
}

export function grassHeightAt(x: number, z: number, dry: number, forest: number): number {
  const mood = wave(x, z, SCATTER.HEIGHT_PERIOD_M);
  return (
    SCATTER.HEIGHT_LAWN +
    mood * mood * SCATTER.HEIGHT_SPAN +
    dry * SCATTER.HEIGHT_DRY_BONUS +
    forest * SCATTER.HEIGHT_FOREST_BONUS
  );
}

function grassTint(x: number, z: number, dryMix: number): Rgb {
  const roll = coverNoise(x, z, 17);
  let edge = 0;
  for (const [chance, tint] of ODD_BLADES) {
    edge += chance;
    if (roll < edge) return tint;
  }
  const patch =
    Math.sin(x * SCATTER.PATCH_FREQ_X + Math.sin(z * SCATTER.PATCH_WARP) * 2) *
    Math.cos(z * SCATTER.PATCH_FREQ_Z - x * SCATTER.PATCH_SKEW);
  const tone =
    SCATTER.TONE_BASE + patch * SCATTER.TONE_PATCH + coverNoise(x, z, 9) * SCATTER.TONE_JITTER;
  const yellowing = Math.max(0, wave(x + 71, z - 43, SCATTER.YELLOW_PERIOD_M) - 0.6) * 2.5;
  const dry = Math.min(1, dryMix + yellowing * SCATTER.YELLOW_MAX);
  return [
    tone * (1 + dry * SCATTER.DRY_RED),
    tone * (1 - dry * SCATTER.DRY_GREEN),
    tone * (1 - dry * SCATTER.DRY_BLUE),
  ];
}

function scatterGrass(cell: CellContext, out: BatchWriter): void {
  const { cover } = cell;
  const count = cellCount(cell, cell.profile.clumpsPerM2, cover.lush + cover.dry);
  const dryMix = Math.min(1, cover.dry / Math.max(0.01, cover.lush + cover.dry));
  const height = grassHeightAt(cell.cx, cell.cz, dryMix, Math.min(1, cover.forest));
  for (let i = 0; i < count; i += 1) {
    const spot = jitter(cell, i, 0);
    if (!spot) continue;
    const [x, z] = spot;
    const scale = SCATTER.GRASS_SCALE_MIN + coverNoise(x, z, 2) * SCATTER.GRASS_SCALE_SPAN;
    out.add(
      x,
      cell.grid.at(x, z) - SCATTER.SINK_M,
      z,
      coverNoise(x + 0.5, z - 0.5, i + 5) * FULL_TURN,
      scale,
      scale * height,
    );
    const [r, g, b] = grassTint(x, z, dryMix);
    out.tint(r, g, b, 1);
  }
}

function scatterLowGrass(cell: CellContext, out: BatchWriter): void {
  const count = cellCount(cell, cell.profile.lowPerM2, cell.cover.bare);
  for (let i = 0; i < count; i += 1) {
    const spot = jitter(cell, i, 60);
    if (!spot) continue;
    const [x, z] = spot;
    const scale = SCATTER.LOW_SCALE_MIN + coverNoise(x, z, 61) * SCATTER.LOW_SCALE_SPAN;
    const height = SCATTER.LOW_HEIGHT_M + coverNoise(x, z, 62) * SCATTER.LOW_HEIGHT_SPAN_M;
    out.add(
      x,
      cell.grid.at(x, z) - SCATTER.SINK_M,
      z,
      coverNoise(x + 0.3, z - 0.7, i + 63) * FULL_TURN,
      scale,
      height,
    );
    const [r, g, b] = grassTint(x, z, 0);
    out.tint(r * SCATTER.LOW_TONE, g * SCATTER.LOW_TONE, b * SCATTER.LOW_TONE, 1);
  }
}

function scatterFerns(cell: CellContext, out: BatchWriter): void {
  const count = cellCount(cell, cell.profile.undergrowthPerM2, cell.cover.forest ** 2);
  for (let i = 0; i < count; i += 1) {
    const spot = jitter(cell, i, 90);
    if (!spot) continue;
    const [x, z] = spot;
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
  const { tileM } = profile.grid;
  const centre = { x: (tile.tx + 0.5) * tileM, z: (tile.tz + 0.5) * tileM };
  const forest = profile.shaftChance > 0 ? shaftForestAt(layout, centre) : 0;
  if (forest > 0 && coverNoise(tile.tx, tile.tz, 77) < profile.shaftChance * forest) {
    const x = tile.tx * tileM + coverNoise(tile.tx, tile.tz, 78) * tileM;
    const z = tile.tz * tileM + coverNoise(tile.tx, tile.tz, 79) * tileM;
    out.add(x, grid.at(x, z) + SCATTER.SHAFT_LIFT_M, z, 0, 1, 1);
  }
  return out.build();
}

function buildTileSurfaceData(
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

function roadMask(layout: WorldMapLayout, tile: TileKey, profile: GrassProfile): SampleGrid {
  return tileSampleGrid(tile, [profile.grid.tileM, profile.grid.roadM], (point) =>
    roadWeightAt(layout, point, sampleBiomeWeights(layout, point)),
  );
}

export function scatterGrassTile(
  layout: WorldMapLayout,
  tile: TileKey,
  profile: GrassProfile,
): TileScatter {
  const { tileM, sampleM } = profile.grid;
  const far = profile.grid !== NEAR_GRID;
  const { grid, covers } = buildTileSurfaceData(layout, tile, profile);
  const road = roadMask(layout, tile, profile);
  const writers = {
    grass: new BatchWriter(),
    flowers: new BatchWriter(),
    ferns: new BatchWriter(),
  };
  const steps = tileM / sampleM;
  const at = (ix: number, iz: number) => covers[iz * (steps + 1) + ix] ?? null;
  for (let sx = 0; sx < steps; sx += 1) {
    for (let sz = 0; sz < steps; sz += 1) {
      const merged = cellCover([at(sx, sz), at(sx + 1, sz), at(sx, sz + 1), at(sx + 1, sz + 1)]);
      if (!merged) continue;
      const cx = tile.tx * tileM + (sx + 0.5) * sampleM;
      const cz = tile.tz * tileM + (sz + 0.5) * sampleM;
      const cell: CellContext = { cx, cz, ...merged, road, grid, profile };
      scatterGrass(cell, writers.grass);
      scatterLowGrass(cell, writers.grass);
      scatterFlowers(cell, writers.flowers, far);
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
