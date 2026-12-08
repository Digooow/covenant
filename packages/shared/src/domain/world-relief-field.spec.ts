import { describe, expect, it } from 'vitest';
import { DEFAULT_WORLD_MAP_ID } from '../schemas/world-sync.schemas';
import { type BiomeWeights, WORLD_BIOMES, type WorldBiome } from './world-biome-field';
import { getWorldMapLayout, worldPeriod } from './world-map-layout';
import {
  BIOME_RELIEF,
  RELIEF_FEATURES,
  RELIEF_FIELD,
  applyBiomeRelief,
} from './world-relief-field';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const period = worldPeriod(layout);
const BASE_HEIGHT_M = 3;
const SAMPLES = Array.from({ length: 300 }, (_, index) => ({
  x: index * 37.1 - 4_000,
  z: index * 23.7 + 1_200,
}));

function only(biome: WorldBiome): BiomeWeights {
  return Object.fromEntries(
    WORLD_BIOMES.map((entry) => [entry, entry === biome ? 1 : 0]),
  ) as BiomeWeights;
}

function heights(biome: WorldBiome): number[] {
  return SAMPLES.map((point) => applyBiomeRelief(layout, point, BASE_HEIGHT_M, only(biome)));
}

describe('world-relief-field (relevo por bioma)', () => {
  it('declares one share per relief feature for every biome', () => {
    for (const biome of WORLD_BIOMES) {
      expect(BIOME_RELIEF[biome]).toHaveLength(RELIEF_FEATURES.length);
    }
  });

  it('raises quarries and volcanic lands far above gentle fields', () => {
    const peak = (biome: WorldBiome) => Math.max(...heights(biome));
    expect(peak('pedreira')).toBeGreaterThan(BASE_HEIGHT_M + 8);
    expect(peak('vulcanico')).toBeGreaterThan(BASE_HEIGHT_M + 8);
    expect(peak('campoFlorido')).toBeLessThan(BASE_HEIGHT_M + RELIEF_FIELD.HILLS.AMPLITUDE_M);
  });

  it('flattens swamps near the water with pools below it', () => {
    const swamp = heights('pantano');
    expect(Math.max(...swamp)).toBeLessThanOrEqual(RELIEF_FIELD.SWAMP.BASE_M + 1e-9);
    expect(swamp.some((height) => height < layout.waterLevelM)).toBe(true);
  });

  it('cuts canyons into deserts', () => {
    expect(Math.min(...heights('deserto'))).toBeLessThan(BASE_HEIGHT_M - 2);
  });

  it('repeats exactly after one lap', () => {
    const point = { x: 2_222.2, z: -777.7 };
    const weights = only('vulcanico');
    expect(
      applyBiomeRelief(layout, { x: point.x + period.x, z: point.z }, BASE_HEIGHT_M, weights),
    ).toBeCloseTo(applyBiomeRelief(layout, point, BASE_HEIGHT_M, weights), 5);
  });
});
