import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout, sampleSurfaceHeight } from '@covenant/shared';
import {
  BatchWriter,
  type CellContext,
  MATRIX_FLOATS,
  cellCover,
  jitter,
  tileHeightGrid,
  tileSampleGrid,
} from './world-grass-batch.model';
import { FAR_GRID, GRASS_PROFILES, type GroundCover } from './world-ground-cover.model';

const cover = (soil: number, lush: number): GroundCover => ({
  height: 1,
  lush,
  dry: 0,
  forest: 0,
  flowers: 0,
  bare: Math.max(0, soil - lush),
  soil,
});

const flatGrid = tileSampleGrid({ tx: 0, tz: 0 }, [8, 1], () => 0);

function cellWith(soil: CellContext['soil'], road = flatGrid): CellContext {
  return {
    cx: 1,
    cz: 1,
    cover: cover(Math.max(...soil), 1),
    soil,
    road,
    grid: flatGrid,
    profile: GRASS_PROFILES.ultra,
  };
}

const kept = (cell: CellContext) =>
  Array.from({ length: 200 }, (_, i) => jitter(cell, i, 0)).filter(Boolean).length;

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

describe('Grass batch model', () => {
  it('writes one matrix and one tint per instance', () => {
    const writer = new BatchWriter();
    writer.add(1, 2, 3, 0, 1, 1);
    writer.tint(1, 0.5, 0.25, 1);
    const batch = writer.build();
    expect(batch.count).toBe(1);
    expect(batch.matrices).toHaveLength(MATRIX_FLOATS);
    expect(Array.from(batch.matrices.slice(12, 15))).toEqual([1, 2, 3]);
    expect(Array.from(batch.tints)).toEqual([1, 0.5, 0.25, 1]);
  });

  it('matches the surface height on the sample points of a far tile', () => {
    const tile = { tx: -13, tz: 0 };
    const grid = tileHeightGrid(layout, tile, FAR_GRID);
    const x = tile.tx * FAR_GRID.tileM + FAR_GRID.sampleM;
    const z = tile.tz * FAR_GRID.tileM + FAR_GRID.sampleM;
    expect(grid.at(x, z)).toBeCloseTo(sampleSurfaceHeight(layout, { x, z }), 5);
  });

  it('interpolates the samples between the grid points', () => {
    const grid = tileSampleGrid({ tx: 0, tz: 0 }, [4, 2], ({ x, z }) =>
      x === 2 && z === 2 ? 1 : 0,
    );
    expect(grid.at(1, 1)).toBeCloseTo(0.25, 9);
    expect(grid.at(2, 2)).toBeCloseTo(1, 9);
  });

  it('keeps clumps where the soil is and drops them on roads and bare corners', () => {
    expect(kept(cellWith([1, 1, 1, 1]))).toBe(200);
    expect(kept(cellWith([0, 0, 0, 1]))).toBeLessThan(100);
    const road = tileSampleGrid({ tx: 0, tz: 0 }, [8, 1], () => 1);
    expect(kept(cellWith([1, 1, 1, 1], road))).toBe(0);
    const trailEdge = tileSampleGrid({ tx: 0, tz: 0 }, [8, 1], () => 0.3);
    expect(kept(cellWith([1, 1, 1, 1], trailEdge))).toBe(200);
  });

  it('merges four corners into the richest cover and keeps each corner soil', () => {
    expect(cellCover([null, null, null, null])).toBeNull();
    expect(cellCover([cover(0, 0), cover(0, 0), null, null])).toBeNull();
    const merged = cellCover([cover(1, 0.4), cover(0.2, 0.9), null, cover(0.6, 0)]);
    expect(merged?.cover.lush).toBeCloseTo(0.9, 9);
    expect(merged?.cover.soil).toBe(1);
    expect(merged?.soil).toEqual([1, 0.2, 0, 0.6]);
  });
});
