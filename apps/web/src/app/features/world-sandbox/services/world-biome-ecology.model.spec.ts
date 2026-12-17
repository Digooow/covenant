import {
  type BiomeWeights,
  type WorldBiome,
  DEFAULT_WORLD_MAP_ID,
  WORLD_BIOMES,
  getWorldMapLayout,
} from '@covenant/shared';
import {
  ECOLOGY_RULES,
  bareShare,
  blendCarpet,
  carpetSoil,
  groveMaskAt,
  fitsSubstrate,
  sharpenBiomeWeights,
  standFitness,
  territoryBiome,
} from './world-biome-ecology.model';
import { BIOME_ECOLOGY } from './world-biome-catalog.model';
import { EMPTY_SPLAT_WEIGHTS } from './world-terrain-layers';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

function only(biome: WorldBiome, share = 1, other?: WorldBiome): BiomeWeights {
  return Object.fromEntries(
    WORLD_BIOMES.map((entry) => {
      if (entry === biome) return [entry, share];
      return [entry, entry === other ? 1 - share : 0];
    }),
  ) as BiomeWeights;
}

describe('Biome ecology', () => {
  it('leaves no grass carpet on stone, sand or lava ground', () => {
    for (const biome of ['pedreira', 'deserto', 'vulcanico'] as const) {
      expect(blendCarpet(only(biome))).toEqual([0, 0, 0, 0]);
      expect(BIOME_ECOLOGY[biome].bareGround).not.toBeNull();
    }
  });

  it('narrows the blend between two biomes and drops faint leftovers', () => {
    const sharp = sharpenBiomeWeights(only('floresta', 0.7, 'pedreira'));
    expect(sharp.floresta).toBeGreaterThan(0.9);
    expect(sharp.floresta + sharp.pedreira).toBeCloseTo(1, 9);
    expect(sharpenBiomeWeights(only('campo', 0.9, 'deserto')).deserto).toBe(0);
  });

  it('picks the dominant biome as territory owner away from the border', () => {
    const point = { x: 120, z: -40 };
    expect(territoryBiome(layout, point, only('floresta', 0.95, 'pedreira'))).toBe('floresta');
    expect(territoryBiome(layout, point, only('pedreira'))).toBe('pedreira');
  });

  it('only lets groves exist where the biome asks for them', () => {
    expect(groveMaskAt(layout, { x: 10, z: 10 }, 0)).toBe(0);
    const value = groveMaskAt(layout, { x: 10, z: 10 }, BIOME_ECOLOGY.floresta.groves);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(1);
  });

  it('reads bare ground from stone, sand and path layers and soil from the rest', () => {
    const rocky = { ...EMPTY_SPLAT_WEIGHTS, rocha: 0.6, areia: 0.3 };
    expect(bareShare(rocky)).toBeCloseTo(0.9, 9);
    expect(carpetSoil(rocky)).toBe(0);
    expect(carpetSoil({ ...EMPTY_SPLAT_WEIGHTS, folhas: 0.8 })).toBe(1);
  });

  it('puts plants on soil, stones on bare ground and thins trees at the edge', () => {
    expect(fitsSubstrate('tree', () => 0)).toBe(true);
    expect(fitsSubstrate('tree', () => 0.8)).toBe(false);
    expect(fitsSubstrate('rock', () => 0)).toBe(false);
    expect(fitsSubstrate('rock', () => 0.8)).toBe(true);
    expect(fitsSubstrate('deadTree', () => Number.NaN)).toBe(true);
    const site = { kind: 'tree' as const, ownerWeight: 1, grove: 1 };
    expect(standFitness(site)).toBe(1);
    expect(standFitness({ ...site, grove: 0 })).toBe(0);
    expect(standFitness({ ...site, ownerWeight: ECOLOGY_RULES.EDGE_START })).toBe(0);
    expect(standFitness({ ...site, kind: 'reed', grove: 0, ownerWeight: 0 })).toBe(1);
  });
});
