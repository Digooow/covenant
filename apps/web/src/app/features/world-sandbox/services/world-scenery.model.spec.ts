import {
  DEFAULT_WORLD_MAP_ID,
  dominantBiome,
  getWorldMapLayout,
  sampleBiomeWeights,
  sampleTrailWeight,
} from '@covenant/shared';
import { chunkKeyAt } from './world-hex-chunk.model';
import { BIOME_FLORA, WORLD_SCENERY_RULES, generateChunkScenery } from './world-scenery.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const FOREST_POINT = { x: -52, z: -395 };
const DESERT_POINT = { x: 697, z: -1474 };
const TALL_KINDS = new Set(['tree', 'pine', 'deadTree']);

function sceneryAround(point: { x: number; z: number }) {
  return generateChunkScenery(layout, chunkKeyAt(layout, point.x, point.z));
}

describe('World scenery by biome', () => {
  it('uses forest and desert reference points that really sit in those biomes', () => {
    expect(dominantBiome(sampleBiomeWeights(layout, FOREST_POINT))).toBe('floresta');
    expect(dominantBiome(sampleBiomeWeights(layout, DESERT_POINT))).toBe('deserto');
  });

  it('grows a closed forest where the forest biome rules and almost no trees in the desert', () => {
    const forestTrees = sceneryAround(FOREST_POINT).filter((item) => TALL_KINDS.has(item.kind));
    const desertTrees = sceneryAround(DESERT_POINT).filter((item) => TALL_KINDS.has(item.kind));
    expect(forestTrees.length).toBeGreaterThan(60);
    expect(desertTrees.length).toBeLessThan(forestTrees.length / 10);
  });

  it('keeps trails clear of scenery', () => {
    for (const item of sceneryAround(FOREST_POINT)) {
      expect(sampleTrailWeight(layout, item)).toBeLessThanOrEqual(
        WORLD_SCENERY_RULES.TRAIL_CLEARANCE,
      );
    }
  });

  it('keeps every biome flora table below one roll per hex', () => {
    for (const flora of Object.values(BIOME_FLORA)) {
      for (const odds of [flora.props, flora.cover]) {
        expect(odds.reduce((sum, [, chance]) => sum + chance, 0)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('is deterministic for every client', () => {
    expect(sceneryAround(FOREST_POINT)).toEqual(sceneryAround(FOREST_POINT));
  });
});
