import {
  DEFAULT_WORLD_MAP_ID,
  type PlanarPoint,
  type WorldBiome,
  type WorldMapLayout,
  findBiomeSite,
  getWorldMapLayout,
  sampleBiomeWeights,
  sampleSurfaceHeight,
  worldSpawnPosition,
} from '@covenant/shared';
import {
  CLOSE_GRASS_PROFILES,
  FAR_GRASS_PROFILES,
  GRASS_PROFILES,
  type GroundCover,
  HORIZON_GRASS_PROFILES,
  coverNoise,
  groundCoverFromSample,
} from './world-ground-cover.model';
import { surfaceGradientAt } from './world-terrain-surface.model';

/** Cobertura do chão num ponto, amostrando o terreno como a grama faz em produção. */
function groundCoverAt(layout: WorldMapLayout, point: PlanarPoint): GroundCover | null {
  const biomes = sampleBiomeWeights(layout, point);
  const height = sampleSurfaceHeight(layout, point, biomes);
  return groundCoverFromSample(layout, point, height, surfaceGradientAt(layout, point), biomes);
}

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
/** Os biomas saem do clima e do relevo, então o teste procura um lugar de cada um. */
function siteOf(biome: WorldBiome, minShare: number): PlanarPoint {
  const site = findBiomeSite(layout, biome, { minShare, marginM: 40 });
  if (!site) throw new Error(`nenhum lugar de ${biome} no mapa`);
  return site;
}

const MEADOW_POINT = { x: -60, z: 90 };
const QUARRY_POINT = siteOf('pedreira', 0.95);
const DESERT_POINT = siteOf('deserto', 0.95);
const FOREST_POINT = siteOf('floresta', 0.9);
const FLOWER_POINT = siteOf('campoFlorido', 0.6);

describe('Ground cover model', () => {
  it('keeps the same close-up grass on every tier and only shortens its reach', () => {
    const { ultra, balanced, lite } = GRASS_PROFILES;
    expect(ultra.radiusM).toBeGreaterThan(balanced.radiusM);
    expect(balanced.radiusM).toBeGreaterThan(lite.radiusM);
    for (const profile of [balanced, lite]) {
      expect({ ...profile, radiusM: ultra.radiusM }).toEqual(ultra);
    }
    const close = CLOSE_GRASS_PROFILES;
    expect(close.lite.radiusM).toBeLessThan(close.ultra.radiusM);
    expect({ ...close.lite, radiusM: close.ultra.radiusM }).toEqual(close.ultra);
  });

  it('reaches at least half again as far with the same blade look on every tier', () => {
    for (const tier of ['ultra', 'balanced', 'lite'] as const) {
      const far = FAR_GRASS_PROFILES[tier];
      const horizon = HORIZON_GRASS_PROFILES[tier];
      expect(horizon.radiusM).toBeGreaterThanOrEqual(far.radiusM * 1.5);
      expect(horizon.clumpsPerM2).toBeLessThan(far.clumpsPerM2);
      expect(horizon.widen).toBe(far.widen);
      expect(far.widen).toBe(GRASS_PROFILES[tier].widen);
    }
  });

  it('keeps the noise deterministic and inside the unit range', () => {
    const value = coverNoise(12.5, -40, 3);
    expect(coverNoise(12.5, -40, 3)).toBe(value);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(1);
  });

  it('reads grass, dry grass, forest and flower shares on dry land', () => {
    const spawn = worldSpawnPosition(layout);
    const cover = groundCoverAt(layout, { x: spawn.x + 60, z: spawn.z + 60 });
    expect(cover).not.toBeNull();
    expect(cover?.lush).toBeGreaterThanOrEqual(0);
    expect(cover?.forest).toBeLessThanOrEqual(1);
    expect(cover?.flowers).toBeGreaterThanOrEqual(0);
  });

  it('grows a pure grass carpet in the meadow and no carpet in the quarry or desert', () => {
    const meadow = groundCoverAt(layout, MEADOW_POINT);
    expect(meadow?.lush).toBeGreaterThan(0.5);
    expect(meadow?.flowers).toBe(0);
    expect(meadow?.forest).toBe(0);
    for (const point of [QUARRY_POINT, DESERT_POINT]) {
      const bare = groundCoverAt(layout, point);
      expect((bare?.lush ?? 0) + (bare?.dry ?? 0) + (bare?.flowers ?? 0)).toBe(0);
    }
  });

  it('fills the forest floor with ferns and the flower field with flowers', () => {
    expect(groundCoverAt(layout, FOREST_POINT)?.forest).toBeGreaterThan(0.5);
    expect(groundCoverAt(layout, FLOWER_POINT)?.flowers).toBeGreaterThan(0.5);
  });

  it('marks the soil the carpet leaves bare so short grass can fill it', () => {
    const forest = groundCoverAt(layout, FOREST_POINT);
    const meadow = groundCoverAt(layout, MEADOW_POINT);
    expect(forest?.bare).toBeGreaterThan(0.2);
    expect(meadow?.bare ?? 1).toBeLessThan(forest?.bare ?? 0);
    expect(groundCoverAt(layout, QUARRY_POINT)?.bare ?? 0).toBe(0);
    expect(GRASS_PROFILES.lite.lowPerM2).toBe(GRASS_PROFILES.ultra.lowPerM2);
  });

  it('grows nothing under water', () => {
    const flooded = { ...layout, waterLevelM: Number.MAX_SAFE_INTEGER };
    expect(groundCoverAt(flooded, { x: 0, z: 0 })).toBeNull();
  });
});
