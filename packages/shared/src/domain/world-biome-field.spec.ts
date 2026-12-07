import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID } from '../schemas/world-sync.schemas';
import {
  BIOME_FIELD,
  WORLD_BIOMES,
  blendBiomes,
  dominantBiome,
  pickBiome,
  sampleBiomeWeights,
  sampleClimate,
  sampleTrailWeight,
} from './world-biome-field';
import { getWorldMapLayout, worldPeriod } from './world-map-layout';
import { sampleNaturalHeight, worldSpawnPosition } from './world-terrain-field';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const period = worldPeriod(layout);
const spawn = worldSpawnPosition(layout);
const GRID_STEPS = 60;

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
      expect(total).toBeCloseTo(1, 9);
      const lapped = sampleBiomeWeights(layout, { x: point.x + period.x, z: point.z - period.z });
      for (const biome of WORLD_BIOMES) expect(lapped[biome]).toBeCloseTo(weights[biome], 6);
    }
  });

  it('keeps the climate inside the unit square', () => {
    const [moisture, ruggedness] = sampleClimate(layout, { x: 123, z: 456 });
    for (const value of [moisture, ruggedness]) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it('starts every player in open fields around the spawn', () => {
    expect(sampleBiomeWeights(layout, spawn).campo).toBeCloseTo(1, 6);
    const near = { x: spawn.x + BIOME_FIELD.SPAWN_CALM_INNER_M / 2, z: spawn.z };
    expect(dominantBiome(sampleBiomeWeights(layout, near))).toBe('campo');
  });

  it('covers the land with every biome and no single biome dominates', () => {
    const counts = new Map<string, number>();
    const land = landGrid();
    for (const point of land) {
      const biome = dominantBiome(sampleBiomeWeights(layout, point));
      counts.set(biome, (counts.get(biome) ?? 0) + 1);
    }
    for (const biome of WORLD_BIOMES) {
      const share = (counts.get(biome) ?? 0) / land.length;
      expect(share).toBeGreaterThan(0.05);
      expect(share).toBeLessThan(0.4);
    }
  });

  it('runs a trail through the spawn and keeps trails seamless across the wrap', () => {
    expect(sampleTrailWeight(layout, spawn)).toBe(1);
    const point = { x: 1_777.7, z: 913.3 };
    expect(sampleTrailWeight(layout, { x: point.x - period.x, z: point.z })).toBeCloseTo(
      sampleTrailWeight(layout, point),
      6,
    );
  });

  it('picks biomes in proportion to their weights and blends tables linearly', () => {
    const weights = {
      campo: 0.25,
      floresta: 0.75,
      planicie: 0,
      capimAlto: 0,
      pedreira: 0,
      deserto: 0,
    };
    expect(pickBiome(weights, 0.1)).toBe('campo');
    expect(pickBiome(weights, 0.5)).toBe('floresta');
    expect(pickBiome(weights, 1)).toBe('floresta');
    const table = { campo: 4, floresta: 8, planicie: 0, capimAlto: 0, pedreira: 0, deserto: 0 };
    expect(blendBiomes(weights, table)).toBeCloseTo(7, 9);
  });
});
