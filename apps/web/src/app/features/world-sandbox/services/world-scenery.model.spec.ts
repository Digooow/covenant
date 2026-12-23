import {
  DEFAULT_WORLD_MAP_ID,
  dominantBiome,
  getWorldMapLayout,
  isInsidePlaza,
  sampleBiomeWeights,
  sampleSurfaceHeight,
  sampleTrailWeight,
} from '@covenant/shared';
import { bareFloorDecides, bareShare, fitsSubstrate } from './world-biome-ecology.model';
import { chunkKeyAt } from './world-hex-chunk.model';
import { WORLD_SCENERY_RULES, generateChunkScenery, groundFitsKind } from './world-scenery.model';
import {
  bareFloorFromHeight,
  splatWeightsAt,
  surfaceGradientAt,
} from './world-terrain-surface.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const FOREST_POINT = { x: -52, z: -395 };
const DESERT_POINT = { x: 697, z: -1474 };
const QUARRY_POINT = { x: 250, z: -560 };
const TALL_KINDS = new Set(['tree', 'pine', 'deadTree']);

function sceneryAround(point: { x: number; z: number }) {
  return generateChunkScenery(layout, chunkKeyAt(layout, point.x, point.z));
}

describe('World scenery by biome', () => {
  it('uses forest and desert reference points that really sit in those biomes', () => {
    expect(dominantBiome(sampleBiomeWeights(layout, FOREST_POINT))).toBe('floresta');
    expect(dominantBiome(sampleBiomeWeights(layout, DESERT_POINT))).toBe('deserto');
    expect(dominantBiome(sampleBiomeWeights(layout, QUARRY_POINT))).toBe('pedreira');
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

  it('places only the forest set in the forest and only stones in the desert', () => {
    const forestKinds = new Set(sceneryAround(FOREST_POINT).map((item) => item.kind));
    const desertKinds = new Set(sceneryAround(DESERT_POINT).map((item) => item.kind));
    for (const kind of ['rock', 'boulder', 'flowers', 'tallGrass', 'reed']) {
      expect(forestKinds.has(kind as never)).toBe(false);
    }
    for (const kind of desertKinds) expect(['rock', 'boulder', 'deadTree']).toContain(kind);
  });

  it('never grows a tree in a quarry chunk', () => {
    const quarry = sceneryAround(QUARRY_POINT);
    expect(quarry.length).toBeGreaterThan(20);
    expect(quarry.filter((item) => item.kind === 'tree' || item.kind === 'pine')).toEqual([]);
  });

  it('is deterministic for every client', () => {
    expect(sceneryAround(FOREST_POINT)).toEqual(sceneryAround(FOREST_POINT));
  });

  it('decides a far card ground exactly like the full splat, with the height shortcut', () => {
    for (let i = 0; i < 400; i += 1) {
      const point = { x: ((i * 137.3) % 6000) - 3000, z: ((i * 311.9) % 6000) - 3000 };
      const biomes = sampleBiomeWeights(layout, point);
      const y = sampleSurfaceHeight(layout, point);
      const bare = bareShare(
        splatWeightsAt(layout, point, y, surfaceGradientAt(layout, point), biomes),
      );
      const floor = bareFloorFromHeight(y, biomes);
      expect(floor).toBeLessThanOrEqual(bare + 1e-9);
      if (bareFloorDecides(floor)) expect(fitsSubstrate('tree', () => bare)).toBe(false);
      const clear =
        !isInsidePlaza(layout, point) &&
        sampleTrailWeight(layout, point, biomes) <= WORLD_SCENERY_RULES.TRAIL_CLEARANCE;
      for (const kind of ['tree', 'flowers', 'boulder'] as const) {
        expect(groundFitsKind(layout, point, kind, biomes)).toBe(
          clear && fitsSubstrate(kind, () => bare),
        );
      }
    }
  });
});
