import {
  DEFAULT_WORLD_MAP_ID,
  type PlanarPoint,
  type WorldBiome,
  dominantBiome,
  findBiomeSite,
  getWorldMapLayout,
  isInsidePlaza,
  sampleBiomeWeights,
  sampleSurfaceHeight,
  sampleTrailWeight,
} from '@covenant/shared';
import { bareFloorDecides, bareShare, fitsSubstrate } from './world-biome-ecology.model';
import { chunkKeyAt } from './world-hex-chunk.model';
import {
  type SceneryPlacement,
  WORLD_SCENERY_RULES,
  generateChunkScenery,
  groundFitsKind,
} from './world-scenery.model';
import {
  bareFloorFromHeight,
  splatWeightsAt,
  surfaceGradientAt,
} from './world-terrain-surface.model';
import { treeCrown } from './world-tree-canopy.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const PURE_SHARE = 0.95;
/** Um pedaço de chão tem ~70 m; a folga cobre o pedaço inteiro. */
const CHUNK_MARGIN_M = 80;

/** Os biomas saem do clima e do relevo, então o teste procura um lugar de cada um. */
function siteOf(biome: WorldBiome): PlanarPoint {
  const site = findBiomeSite(layout, biome, { minShare: PURE_SHARE, marginM: CHUNK_MARGIN_M });
  if (!site) throw new Error(`nenhum lugar de ${biome} no mapa`);
  return site;
}

const FOREST_POINT = siteOf('floresta');
const DESERT_POINT = siteOf('deserto');
const QUARRY_POINT = siteOf('pedreira');
/** Os pesos dos biomas são interpolados numa grade, então a trilha varia milésimos no ponto. */
const TRAIL_EPSILON = 1e-3;
const TALL_KINDS = new Set(['tree', 'pine', 'deadTree']);
/** Pedaço de 16 × 16 hexágonos de 2,5 m (área de cada hexágono: 3√3/2 · r²). */
const CHUNK_AREA_M2 = 16 * 16 * ((3 * Math.sqrt(3)) / 2) * 2.5 ** 2;
const CLOSED_CANOPY_SHARE = 0.15;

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
    // Copas que encostam umas nas outras (2026-12-26): menos troncos, cada um com copa larga.
    const crownShare = (trees: readonly SceneryPlacement[]) =>
      trees.reduce((sum, tree) => sum + Math.PI * treeCrown(tree).radiusM ** 2, 0) / CHUNK_AREA_M2;
    expect(crownShare(forestTrees)).toBeGreaterThan(CLOSED_CANOPY_SHARE);
    expect(forestTrees.length).toBeGreaterThan(4);
    expect(crownShare(desertTrees)).toBeLessThan(crownShare(forestTrees) / 4);
  });

  it('keeps trails clear of scenery but scatters loose 3D stones on them', () => {
    const forest = sceneryAround(FOREST_POINT);
    const onTrail = forest.filter(
      (item) => item.kind === 'pebbles' && sampleTrailWeight(layout, item) > 0.2,
    );
    expect(onTrail.length).toBeGreaterThan(0);
    for (const item of forest.filter((entry) => entry.kind !== 'pebbles')) {
      expect(sampleTrailWeight(layout, item)).toBeLessThanOrEqual(
        WORLD_SCENERY_RULES.TRAIL_CLEARANCE + TRAIL_EPSILON,
      );
    }
  });

  it('places only the forest set in the forest and only stones and cacti in the desert', () => {
    const forestKinds = new Set(sceneryAround(FOREST_POINT).map((item) => item.kind));
    const desertKinds = new Set(sceneryAround(DESERT_POINT).map((item) => item.kind));
    for (const kind of ['rock', 'boulder', 'flowers', 'tallGrass', 'reed']) {
      expect(forestKinds.has(kind as never)).toBe(false);
    }
    for (const kind of desertKinds) {
      expect(['rock', 'boulder', 'deadTree', 'cactus', 'pebbles']).toContain(kind);
    }
    expect(desertKinds.has('cactus')).toBe(true);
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
