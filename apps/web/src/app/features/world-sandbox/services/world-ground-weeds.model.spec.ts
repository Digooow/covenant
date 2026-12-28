import { BatchWriter, type CellContext, tileSampleGrid } from './world-grass-batch.model';
import { FAR_GRASS_PROFILES, GRASS_PROFILES, type GroundCover } from './world-ground-cover.model';
import {
  cloverPatchGeometry,
  lowWeedGeometry,
  scatterGroundWeeds,
  scatterLawnMat,
} from './world-ground-weeds.model';
import type { PlantGeometry } from './world-botanical-primitives.model';
import { PLANT_PAINT } from './world-flower-species.model';

const flatGrid = tileSampleGrid({ tx: 0, tz: 0 }, [8, 1], () => 0);

function cellWith(cover: Omit<GroundCover, 'height'>, profile = GRASS_PROFILES.ultra): CellContext {
  return {
    cx: 3,
    cz: 5,
    cover: { height: 1, ...cover },
    soil: [cover.soil, cover.soil, cover.soil, cover.soil],
    road: flatGrid,
    grid: flatGrid,
    profile,
  };
}

const MEADOW = { lush: 1, dry: 0, forest: 0, flowers: 0, bare: 0, soil: 1, golden: 0 } as const;

function weedCount(cell: CellContext): number {
  const clover = new BatchWriter();
  const weeds = new BatchWriter();
  scatterGroundWeeds(cell, clover, weeds);
  return clover.build().count + weeds.build().count;
}

function expectConsistent(geometry: PlantGeometry): void {
  const vertices = geometry.positions.length / 3;
  expect(geometry.normals).toHaveLength(geometry.positions.length);
  expect(geometry.uvs).toHaveLength(vertices * 2);
  expect(geometry.indices.length % 3).toBe(0);
  expect(Math.max(...geometry.indices)).toBeLessThan(vertices);
}

describe('Ground weeds model', () => {
  it('builds low, wide clover and weed meshes with a small triangle budget', () => {
    for (const geometry of [cloverPatchGeometry(), lowWeedGeometry()]) {
      expectConsistent(geometry);
      expect(geometry.indices.length / 3).toBeLessThanOrEqual(90);
      const heights = geometry.positions.filter((_, index) => index % 3 === 1);
      expect(Math.max(...heights)).toBeLessThan(0.2);
      const spread = geometry.positions.filter((_, index) => index % 3 === 0);
      expect(Math.max(...spread) - Math.min(...spread)).toBeGreaterThan(0.2);
    }
  });

  it('lays a dense lawn mat under the clumps on green soil only', () => {
    const mat = (cell: CellContext) => {
      const out = new BatchWriter();
      scatterLawnMat(cell, out);
      return out.build().count;
    };
    expect(mat(cellWith(MEADOW))).toBeGreaterThan(weedCount(cellWith(MEADOW)));
    expect(
      mat(cellWith({ lush: 0, dry: 0, forest: 0, flowers: 0, bare: 1, soil: 1, golden: 0 })),
    ).toBe(0);
    expect(mat(cellWith(MEADOW, GRASS_PROFILES.lite))).toBe(mat(cellWith(MEADOW)));
  });

  it('paints a small yellow floret on the low weed', () => {
    const heads = lowWeedGeometry().uvs.filter(
      (value, index) => index % 2 === 0 && value === PLANT_PAINT.YELLOW,
    );
    expect(heads.length).toBeGreaterThan(0);
  });

  it('fills green soil and leaves desert and quarry ground bare', () => {
    expect(weedCount(cellWith(MEADOW))).toBeGreaterThan(6);
    const desert = { lush: 0, dry: 0, forest: 0, flowers: 0, bare: 1, soil: 1, golden: 0 };
    expect(weedCount(cellWith(desert))).toBe(0);
    expect(weedCount(cellWith(MEADOW, FAR_GRASS_PROFILES.ultra))).toBe(0);
  });

  it('keeps the same weeds up close on every tier and stays deterministic', () => {
    expect(weedCount(cellWith(MEADOW, GRASS_PROFILES.lite))).toBe(
      weedCount(cellWith(MEADOW, GRASS_PROFILES.ultra)),
    );
    expect(weedCount(cellWith(MEADOW))).toBe(weedCount(cellWith(MEADOW)));
  });
});
