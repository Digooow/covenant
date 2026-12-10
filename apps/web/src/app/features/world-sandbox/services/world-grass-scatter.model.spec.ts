import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { GRASS_PROFILES, GROUND_COVER_RULES } from './world-ground-cover.model';
import { MATRIX_FLOATS, TINT_FLOATS, scatterGrassTile } from './world-grass-scatter.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const meadow = { tx: -39, tz: 2 };

describe('Grass scatter model', () => {
  it('fills a meadow tile with grass clumps and tinted flowers', () => {
    const scatter = scatterGrassTile(layout, meadow, GRASS_PROFILES.ultra);
    expect(scatter.grass.count).toBeGreaterThan(100);
    expect(scatter.grass.matrices).toHaveLength(scatter.grass.count * MATRIX_FLOATS);
    expect(scatter.grass.tints).toHaveLength(scatter.grass.count * TINT_FLOATS);
    expect(scatter.flowers.count).toBeGreaterThan(0);
  });

  it('is deterministic for the same tile', () => {
    const first = scatterGrassTile(layout, meadow, GRASS_PROFILES.balanced);
    const second = scatterGrassTile(layout, meadow, GRASS_PROFILES.balanced);
    expect(Array.from(second.grass.matrices)).toEqual(Array.from(first.grass.matrices));
  });

  it('places fewer clumps on lite than on ultra', () => {
    const ultra = scatterGrassTile(layout, meadow, GRASS_PROFILES.ultra);
    const lite = scatterGrassTile(layout, meadow, GRASS_PROFILES.lite);
    expect(lite.grass.count).toBeLessThan(ultra.grass.count);
    expect(lite.shafts.count).toBe(0);
  });

  it('keeps every clump inside its tile', () => {
    const { grass } = scatterGrassTile(layout, meadow, GRASS_PROFILES.ultra);
    const size = GROUND_COVER_RULES.TILE_M;
    for (let i = 0; i < grass.count; i += 1) {
      const x = grass.matrices[i * MATRIX_FLOATS + 12] ?? Number.NaN;
      const z = grass.matrices[i * MATRIX_FLOATS + 14] ?? Number.NaN;
      expect(x).toBeGreaterThanOrEqual(meadow.tx * size - 1);
      expect(x).toBeLessThanOrEqual((meadow.tx + 1) * size + 1);
      expect(z).toBeGreaterThanOrEqual(meadow.tz * size - 1);
      expect(z).toBeLessThanOrEqual((meadow.tz + 1) * size + 1);
    }
  });
});
