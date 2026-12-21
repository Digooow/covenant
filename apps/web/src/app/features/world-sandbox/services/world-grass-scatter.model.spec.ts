import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import {
  CLOSE_GRASS_PROFILES,
  FAR_GRASS_PROFILES,
  GRASS_PROFILES,
  type GrassProfile,
  HORIZON_GRASS_PROFILES,
  NEAR_GRID,
} from './world-ground-cover.model';
import {
  MATRIX_FLOATS,
  TINT_FLOATS,
  grassHeightAt,
  scatterGrassTile,
} from './world-grass-scatter.model';
import { roadWeightAt } from './world-terrain-surface.model';

const TRAIL_POINT = { x: -54, z: 0 };

function grassOnTrailCore(profile: GrassProfile): number {
  const { tileM } = profile.grid;
  const tile = { tx: Math.floor(TRAIL_POINT.x / tileM), tz: Math.floor(TRAIL_POINT.z / tileM) };
  const { grass, turf } = scatterGrassTile(layout, tile, profile);
  let onTrail = 0;
  for (const batch of [grass, turf]) {
    for (let i = 0; i < batch.count; i += 1) {
      const x = batch.matrices[i * MATRIX_FLOATS + 12] ?? 0;
      const z = batch.matrices[i * MATRIX_FLOATS + 14] ?? 0;
      if (roadWeightAt(layout, { x, z }) > 0.9) onTrail += 1;
    }
  }
  return onTrail;
}

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const meadow = { tx: -39, tz: 2 };

describe('Grass scatter model', () => {
  it('fills a meadow tile with grass clumps, low turf and tinted flowers', () => {
    const scatter = scatterGrassTile(layout, meadow, GRASS_PROFILES.ultra);
    expect(scatter.grass.count).toBeGreaterThan(100);
    expect(scatter.turf.count).toBeGreaterThan(80);
    expect(scatter.grass.matrices).toHaveLength(scatter.grass.count * MATRIX_FLOATS);
    expect(scatter.grass.tints).toHaveLength(scatter.grass.count * TINT_FLOATS);
    expect(scatter.flowers.count).toBeGreaterThan(0);
  });

  it('carpets the meadow floor with clover and low weeds only in the near ring', () => {
    const near = scatterGrassTile(layout, meadow, GRASS_PROFILES.ultra);
    expect(near.clover.count + near.weeds.count).toBeGreaterThan(40);
    expect(near.clover.tints).toHaveLength(near.clover.count * TINT_FLOATS);
    const far = scatterGrassTile(layout, { tx: -13, tz: 0 }, FAR_GRASS_PROFILES.ultra);
    expect(far.clover.count + far.weeds.count).toBe(0);
    const lite = scatterGrassTile(layout, meadow, GRASS_PROFILES.lite);
    expect(lite.clover.count + lite.weeds.count).toBeLessThan(near.clover.count + near.weeds.count);
    expect(far.seedGrass.count + far.broadleaf.count + far.lawnMat.count).toBe(0);
    expect(near.lawnMat.count).toBeGreaterThan(near.grass.count);
  });

  it('varies clump heights inside the same tile', () => {
    const { grass } = scatterGrassTile(layout, meadow, GRASS_PROFILES.ultra);
    const lifts = Array.from(
      { length: grass.count },
      (_, i) => grass.matrices[i * MATRIX_FLOATS + 5] ?? 0,
    );
    expect(Math.max(...lifts) / Math.min(...lifts)).toBeGreaterThan(2);
  });

  it('packs the close ring with more fine grass and a low mat, and no flowers or herbs', () => {
    const close = scatterGrassTile(layout, meadow, CLOSE_GRASS_PROFILES.ultra);
    const near = scatterGrassTile(layout, meadow, GRASS_PROFILES.ultra);
    expect(close.grass.count).toBeGreaterThan(near.grass.count * 1.5);
    expect(close.lawnMat.count).toBeGreaterThan(near.lawnMat.count);
    const extras = close.flowers.count + close.weeds.count + close.clover.count;
    expect(extras + close.seedGrass.count + close.shafts.count).toBe(0);
  });

  it('fills a far tile with fewer, wider clumps per square metre', () => {
    const far = scatterGrassTile(layout, { tx: -13, tz: 0 }, FAR_GRASS_PROFILES.ultra);
    const near = scatterGrassTile(layout, meadow, GRASS_PROFILES.ultra);
    const farDensity = far.grass.count / FAR_GRASS_PROFILES.ultra.grid.tileM ** 2;
    const nearDensity = near.grass.count / NEAR_GRID.tileM ** 2;
    expect(far.grass.count).toBeGreaterThan(0);
    expect(farDensity).toBeLessThan(nearDensity);
    expect(far.ferns.count).toBe(0);
  });

  it('grows taller grass in dry and forest ground than on a lawn', () => {
    expect(grassHeightAt(10, 10, 1, 1)).toBeGreaterThan(grassHeightAt(10, 10, 0, 0));
    const heights = Array.from({ length: 40 }, (_, i) => grassHeightAt(i * 7, i * 3, 0, 0));
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.5);
  });

  it('fills the forest floor gaps with short grass', () => {
    const forestTile = { tx: -7, tz: -50 };
    const profile = GRASS_PROFILES.ultra;
    const scatter = scatterGrassTile(layout, forestTile, profile);
    const without = scatterGrassTile(layout, forestTile, { ...profile, lowPerM2: 0 });
    expect(scatter.grass.count).toBeGreaterThan(without.grass.count);
    const heights = Array.from({ length: scatter.grass.count }, (_, i) =>
      Math.hypot(...[4, 5, 6].map((k) => scatter.grass.matrices[i * MATRIX_FLOATS + k] ?? 0)),
    );
    expect(Math.min(...heights)).toBeLessThan(0.7);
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
    const size = NEAR_GRID.tileM;
    for (let i = 0; i < grass.count; i += 1) {
      const x = grass.matrices[i * MATRIX_FLOATS + 12] ?? Number.NaN;
      const z = grass.matrices[i * MATRIX_FLOATS + 14] ?? Number.NaN;
      expect(x).toBeGreaterThanOrEqual(meadow.tx * size - 1);
      expect(x).toBeLessThanOrEqual((meadow.tx + 1) * size + 1);
      expect(z).toBeGreaterThanOrEqual(meadow.tz * size - 1);
      expect(z).toBeLessThanOrEqual((meadow.tz + 1) * size + 1);
    }
  });

  it('keeps the trail core free of grass in the near, far and horizon rings', () => {
    expect(roadWeightAt(layout, TRAIL_POINT)).toBeGreaterThan(0.9);
    for (const profile of [
      GRASS_PROFILES.ultra,
      FAR_GRASS_PROFILES.ultra,
      HORIZON_GRASS_PROFILES.ultra,
    ]) {
      expect(grassOnTrailCore(profile)).toBe(0);
    }
  });
});
