import { type WorldMapLayout, sampleBiomeWeights } from '@covenant/shared';
import {
  BatchWriter,
  type CellContext,
  type HeightGrid,
  type InstanceBatch,
  type SampleGrid,
  type TileKey,
  buildTileSurfaceData,
  cellCount,
  cellCover,
  jitter,
  tileSampleGrid,
} from './world-grass-batch.model';
import { roadWeightAt } from './world-terrain-surface.model';
import { scatterFlowers } from './world-flower-scatter.model';
import { scatterGroundWeeds, scatterLawnMat } from './world-ground-weeds.model';
import { scatterGroundHerbs } from './world-ground-herbs.model';
import { clumpHeightFactor, meadowHeightAt, meadowTint } from './world-grass-variety.model';
import {
  type GrassProfile,
  NEAR_GRID,
  coverNoise,
  shaftForestAt,
} from './world-ground-cover.model';

export type { InstanceBatch, TileKey } from './world-grass-batch.model';
export { MATRIX_FLOATS, TINT_FLOATS } from './world-grass-batch.model';

export interface TileScatter {
  readonly grass: InstanceBatch;
  readonly turf: InstanceBatch;
  readonly flowers: InstanceBatch;
  readonly ferns: InstanceBatch;
  readonly lawnMat: InstanceBatch;
  readonly clover: InstanceBatch;
  readonly weeds: InstanceBatch;
  readonly seedGrass: InstanceBatch;
  readonly broadleaf: InstanceBatch;
  readonly shafts: InstanceBatch;
}

const SCATTER = {
  SINK_M: 0.02,
  GRASS_SCALE_MIN: 0.72,
  GRASS_SCALE_SPAN: 0.48,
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

export { meadowHeightAt as grassHeightAt } from './world-grass-variety.model';

function scatterGrass(cell: CellContext, out: BatchWriter): void {
  const { cover } = cell;
  const count = cellCount(cell, cell.profile.clumpsPerM2, cover.lush + cover.dry);
  const dryMix = Math.min(1, cover.dry / Math.max(0.01, cover.lush + cover.dry));
  const forest = Math.min(1, cover.forest);
  for (let i = 0; i < count; i += 1) {
    const spot = jitter(cell, i, 0, count);
    if (!spot) continue;
    const [x, z] = spot;
    const scale = SCATTER.GRASS_SCALE_MIN + coverNoise(x, z, 2) * SCATTER.GRASS_SCALE_SPAN;
    const height = meadowHeightAt(x, z, dryMix, forest) * clumpHeightFactor(x, z, 0);
    out.add(
      x,
      cell.grid.at(x, z) - SCATTER.SINK_M,
      z,
      coverNoise(x + 0.5, z - 0.5, i + 5) * FULL_TURN,
      scale,
      scale * height,
    );
    const [r, g, b] = meadowTint(x, z, dryMix);
    out.tint(r, g, b, 1);
  }
}

function scatterShortLayer(
  cell: CellContext,
  out: BatchWriter,
  spec: {
    readonly share: number;
    readonly salt: number;
    readonly scale: readonly [number, number];
    readonly height: readonly [number, number];
    readonly dryMix: number;
    readonly tone: readonly [number, number, number];
  },
): void {
  const count = cellCount(cell, cell.profile.lowPerM2, spec.share);
  for (let i = 0; i < count; i += 1) {
    const spot = jitter(cell, i, spec.salt, count);
    if (!spot) continue;
    const [x, z] = spot;
    const scale = spec.scale[0] + coverNoise(x, z, spec.salt + 1) * spec.scale[1];
    const height =
      (spec.height[0] + coverNoise(x, z, spec.salt + 2) * spec.height[1]) *
      clumpHeightFactor(x, z, spec.salt);
    out.add(
      x,
      cell.grid.at(x, z) - SCATTER.SINK_M,
      z,
      coverNoise(x + 0.3, z - 0.7, i + spec.salt + 3) * FULL_TURN,
      scale,
      height,
    );
    const [r, g, b] = meadowTint(x, z, spec.dryMix);
    out.tint(r * spec.tone[0], g * spec.tone[1], b * spec.tone[2], 1);
  }
}

function scatterLowGrass(cell: CellContext, out: BatchWriter): void {
  scatterShortLayer(cell, out, {
    share: cell.cover.bare,
    salt: 60,
    scale: [SCATTER.LOW_SCALE_MIN, SCATTER.LOW_SCALE_SPAN],
    height: [SCATTER.LOW_HEIGHT_M, SCATTER.LOW_HEIGHT_SPAN_M],
    dryMix: 0,
    tone: [SCATTER.LOW_TONE, SCATTER.LOW_TONE, SCATTER.LOW_TONE],
  });
}

function scatterTurf(cell: CellContext, out: BatchWriter): void {
  const { cover } = cell;
  const dryMix = Math.min(1, cover.dry / Math.max(0.01, cover.lush + cover.dry));
  scatterShortLayer(cell, out, {
    share: Math.min(1, cover.lush + cover.dry + cover.bare * 0.85),
    salt: 45,
    scale: [0.92, 0.48],
    height: [0.78, 0.38],
    dryMix,
    tone: [0.9, 0.92, 0.88],
  });
}

function scatterFerns(cell: CellContext, out: BatchWriter): void {
  const count = cellCount(cell, cell.profile.undergrowthPerM2, Math.pow(cell.cover.forest, 1.35));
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

function roadMask(layout: WorldMapLayout, tile: TileKey, profile: GrassProfile): SampleGrid {
  return tileSampleGrid(tile, [profile.grid.tileM, profile.grid.roadM], (point) =>
    roadWeightAt(layout, point, sampleBiomeWeights(layout, point)),
  );
}

interface GrassBatchWriters {
  readonly grass: BatchWriter;
  readonly turf: BatchWriter;
  readonly flowers: BatchWriter;
  readonly ferns: BatchWriter;
  readonly lawnMat: BatchWriter;
  readonly clover: BatchWriter;
  readonly weeds: BatchWriter;
  readonly seedGrass: BatchWriter;
  readonly broadleaf: BatchWriter;
}

function scatterGrassCell(cell: CellContext, writers: GrassBatchWriters, far: boolean): void {
  scatterGrass(cell, writers.grass);
  if (cell.profile.lowPerM2 > 0) scatterLowGrass(cell, writers.grass);
  if (!far && cell.profile.lowPerM2 > 0) scatterTurf(cell, writers.turf);
  if (cell.profile.flowersPerM2 > 0) scatterFlowers(cell, writers.flowers, far);
  if (cell.profile.undergrowthPerM2 > 0) scatterFerns(cell, writers.ferns);
  if (far) return;
  scatterLawnMat(cell, writers.lawnMat);
  scatterGroundWeeds(cell, writers.clover, writers.weeds);
  scatterGroundHerbs(cell, writers.seedGrass, writers.broadleaf);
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
  const writers: GrassBatchWriters = {
    grass: new BatchWriter(),
    turf: new BatchWriter(),
    flowers: new BatchWriter(),
    ferns: new BatchWriter(),
    lawnMat: new BatchWriter(),
    clover: new BatchWriter(),
    weeds: new BatchWriter(),
    seedGrass: new BatchWriter(),
    broadleaf: new BatchWriter(),
  };
  const steps = tileM / sampleM;
  const at = (ix: number, iz: number) => covers[iz * (steps + 1) + ix] ?? null;
  for (let sx = 0; sx < steps; sx += 1) {
    for (let sz = 0; sz < steps; sz += 1) {
      const merged = cellCover([at(sx, sz), at(sx + 1, sz), at(sx, sz + 1), at(sx + 1, sz + 1)]);
      if (!merged) continue;
      const cx = tile.tx * tileM + (sx + 0.5) * sampleM;
      const cz = tile.tz * tileM + (sz + 0.5) * sampleM;
      scatterGrassCell({ cx, cz, ...merged, road, grid, profile }, writers, far);
    }
  }
  return {
    grass: writers.grass.build(),
    turf: writers.turf.build(),
    flowers: writers.flowers.build(),
    ferns: writers.ferns.build(),
    lawnMat: writers.lawnMat.build(),
    clover: writers.clover.build(),
    weeds: writers.weeds.build(),
    seedGrass: writers.seedGrass.build(),
    broadleaf: writers.broadleaf.build(),
    shafts: scatterShaft(layout, tile, profile, grid),
  };
}
