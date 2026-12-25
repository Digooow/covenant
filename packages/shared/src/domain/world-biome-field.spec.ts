import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID } from '../schemas/world-sync.schemas';
import {
  BIOME_FIELD,
  WORLD_BIOMES,
  blendBiomes,
  dominantBiome,
  pickBiome,
  sampleBiomeWeights,
  sampleVolcanicField,
  sampleTrailWeight,
} from './world-biome-field';
import { BIOME_GRID } from './world-biome-grid';
import { coherentWorldWeights } from './world-biome-weights';
import { sampleClimateSite } from './world-climate-grid';
import { getWorldMapLayout, worldPeriod } from './world-map-layout';
import { sampleNaturalHeight, worldSpawnPosition } from './world-terrain-field';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const period = worldPeriod(layout);
const spawn = worldSpawnPosition(layout);
const GRID_STEPS = 60;
const GRID_CELL_M = Math.min(
  BIOME_GRID.MAX_CELL_M,
  Math.max(BIOME_GRID.MIN_CELL_M, period.x / BIOME_GRID.CELLS_PER_PLANET),
);
const GRID_PROBE_POINTS = 16;

function landGrid(): { x: number; z: number }[] {
  const points: { x: number; z: number }[] = [];
  for (let i = 0; i < GRID_STEPS; i += 1) {
    for (let j = 0; j < GRID_STEPS; j += 1) {
      const point = { x: (i / GRID_STEPS) * period.x, z: (j / GRID_STEPS) * period.z };
      if (sampleNaturalHeight(layout, point) > layout.waterLevelM) points.push(point);
    }
  }
  return points;
}

describe('world-biome-field (biomas determinísticos)', () => {
  it('returns normalized weights that repeat exactly after one lap', () => {
    for (const point of [
      { x: 812.4, z: -1_903.7 },
      { x: -3_311.1, z: 2_077.9 },
    ]) {
      const weights = sampleBiomeWeights(layout, point);
      const total = WORLD_BIOMES.reduce((sum, biome) => sum + weights[biome], 0);
      expect(total).toBeCloseTo(1, 6);
      const lapped = sampleBiomeWeights(layout, { x: point.x + period.x, z: point.z - period.z });
      for (const biome of WORLD_BIOMES) expect(lapped[biome]).toBeCloseTo(weights[biome], 6);
    }
  });

  it('keeps the volcanic field between 0 and 1', () => {
    for (const point of [
      { x: 123, z: 456 },
      { x: -2_222, z: 3_333 },
    ]) {
      const value = sampleVolcanicField(layout, point);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it('starts every player in open fields around the spawn', () => {
    expect(sampleBiomeWeights(layout, spawn).campo).toBeCloseTo(1, 6);
    const near = { x: spawn.x + BIOME_FIELD.SPAWN_CALM_INNER_M / 2, z: spawn.z };
    expect(dominantBiome(sampleBiomeWeights(layout, near))).toBe('campo');
  });

  it('draws every biome somewhere on land and lets none take over the map', () => {
    const counts = new Map<string, number>();
    const land = landGrid();
    const probeM = GRID_CELL_M / 2;
    for (const point of land) {
      const weights = coherentWorldWeights({
        site: sampleClimateSite(layout, point, probeM),
        volcanic: sampleVolcanicField(layout, point),
      });
      const biome = dominantBiome(weights);
      counts.set(biome, (counts.get(biome) ?? 0) + 1);
    }
    for (const biome of WORLD_BIOMES) {
      const share = (counts.get(biome) ?? 0) / land.length;
      expect(share).toBeGreaterThan(0.001);
      expect(share).toBeLessThan(0.6);
    }
    const probeTiles = GRID_PROBE_POINTS / 2;
    const stride = Math.max(1, Math.floor(land.length / probeTiles));
    for (let k = 0; k < probeTiles; k += 1) {
      const point = land[k * stride];
      if (!point) continue;
      for (const offset of [0, GRID_CELL_M * 0.5]) {
        const interpolated = sampleBiomeWeights(layout, { x: point.x + offset, z: point.z });
        const total = WORLD_BIOMES.reduce((sum, biome) => sum + interpolated[biome], 0);
        expect(total).toBeCloseTo(1, 6);
      }
    }
  }, 60_000);

  it('runs a trail through the spawn and keeps trails seamless across the wrap', () => {
    expect(sampleTrailWeight(layout, spawn)).toBe(1);
    const point = { x: 1_777.7, z: 913.3 };
    expect(sampleTrailWeight(layout, { x: point.x - period.x, z: point.z })).toBeCloseTo(
      sampleTrailWeight(layout, point),
      6,
    );
  });

  it('picks biomes in proportion to their weights and blends tables linearly', () => {
    const none = Object.fromEntries(WORLD_BIOMES.map((biome) => [biome, 0])) as Record<
      (typeof WORLD_BIOMES)[number],
      number
    >;
    const weights = { ...none, campo: 0.25, floresta: 0.75 };
    expect(pickBiome(weights, 0.1)).toBe('campo');
    expect(pickBiome(weights, 0.5)).toBe('floresta');
    expect(pickBiome(weights, 1)).toBe('floresta');
    expect(blendBiomes(weights, { ...none, campo: 4, floresta: 8 })).toBeCloseTo(7, 9);
  });
});
