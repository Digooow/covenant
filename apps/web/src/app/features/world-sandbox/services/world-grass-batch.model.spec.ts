import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout, sampleSurfaceHeight } from '@covenant/shared';
import { BatchWriter, MATRIX_FLOATS, tileHeightGrid } from './world-grass-batch.model';
import { FAR_GRID } from './world-ground-cover.model';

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
});
