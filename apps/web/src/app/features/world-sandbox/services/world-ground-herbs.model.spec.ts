import type { PlantGeometry } from './world-botanical-primitives.model';
import { BatchWriter, type CellContext, tileSampleGrid } from './world-grass-batch.model';
import { FAR_GRASS_PROFILES, GRASS_PROFILES, type GroundCover } from './world-ground-cover.model';
import { PLANT_PAINT } from './world-flower-species.model';
import {
  broadleafGeometry,
  scatterGroundHerbs,
  seedGrassGeometry,
} from './world-ground-herbs.model';

const flatGrid = tileSampleGrid({ tx: 0, tz: 0 }, [64, 1], () => 0);

function cellAt(
  [cx, cz]: readonly [number, number],
  cover: Omit<GroundCover, 'height'>,
  profile = GRASS_PROFILES.ultra,
): CellContext {
  return {
    cx,
    cz,
    cover: { height: 1, ...cover },
    soil: [cover.soil, cover.soil, cover.soil, cover.soil],
    road: flatGrid,
    grid: flatGrid,
    profile,
  };
}

const DRY = { lush: 0.3, dry: 0.7, forest: 0, flowers: 0, bare: 0, soil: 1 } as const;
const WET = { lush: 1, dry: 0, forest: 0.8, flowers: 0, bare: 0, soil: 1 } as const;
const DESERT = { lush: 0, dry: 0, forest: 0, flowers: 0, bare: 1, soil: 1 } as const;

function herbCounts(
  cover: Omit<GroundCover, 'height'>,
  profile = GRASS_PROFILES.ultra,
): readonly [number, number] {
  const seed = new BatchWriter();
  const broad = new BatchWriter();
  for (let i = 0; i < 400; i += 1) {
    scatterGroundHerbs(
      cellAt([(i % 20) * 3 + 1, Math.floor(i / 20) * 3 + 1], cover, profile),
      seed,
      broad,
    );
  }
  return [seed.build().count, broad.build().count];
}

function maxHeight(geometry: PlantGeometry): number {
  return Math.max(...geometry.positions.filter((_, index) => index % 3 === 1));
}

describe('Ground herbs model', () => {
  it('builds a tall seed grass and a mid broadleaf herb with consistent meshes', () => {
    for (const geometry of [seedGrassGeometry(), broadleafGeometry()]) {
      const vertices = geometry.positions.length / 3;
      expect(geometry.normals).toHaveLength(geometry.positions.length);
      expect(geometry.uvs).toHaveLength(vertices * 2);
      expect(Math.max(...geometry.indices)).toBeLessThan(vertices);
      expect(geometry.indices.length / 3).toBeLessThanOrEqual(70);
    }
    expect(maxHeight(seedGrassGeometry())).toBeGreaterThan(0.5);
    expect(maxHeight(broadleafGeometry())).toBeGreaterThan(0.1);
    expect(maxHeight(broadleafGeometry())).toBeLessThan(maxHeight(seedGrassGeometry()));
  });

  it('paints the seed heads with the instance tint', () => {
    const heads = seedGrassGeometry().uvs.filter(
      (value, index) => index % 2 === 0 && value === PLANT_PAINT.TINT,
    );
    expect(heads.length).toBeGreaterThan(0);
  });

  it('favours seed grass on dry ground and leaves the broad leaves to the Tripo plants', () => {
    const [dryGrass, dryLeaf] = herbCounts(DRY);
    const [wetGrass, wetLeaf] = herbCounts(WET);
    expect(dryGrass).toBeGreaterThan(wetGrass);
    expect(dryLeaf + wetLeaf).toBe(0);
  });

  it('grows nothing in the desert or in the far ring and less on lite', () => {
    expect(herbCounts(DESERT)).toEqual([0, 0]);
    expect(herbCounts(WET, FAR_GRASS_PROFILES.ultra)).toEqual([0, 0]);
    const lite = herbCounts(WET, GRASS_PROFILES.lite);
    const ultra = herbCounts(WET);
    expect(lite[0]).toBeLessThan(ultra[0]);
  });
});
