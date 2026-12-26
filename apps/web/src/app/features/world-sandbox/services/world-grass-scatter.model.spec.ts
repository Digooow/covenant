import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout, worldSpawnSite } from '@covenant/shared';
import {
  CLOSE_GRASS_PROFILES,
  FAR_GRASS_PROFILES,
  GRASS_PROFILES,
  type GrassProfile,
  HORIZON_GRASS_PROFILES,
  NEAR_GRID,
} from './world-ground-cover.model';
import {
  TRANSFORM_FLOATS,
  TINT_FLOATS,
  grassHeightAt,
  scatterGrassTile,
} from './world-grass-scatter.model';
import { roadWeightAt } from './world-terrain-surface.model';

const TRAIL_POINT = trailCorePoint();

/** Um ponto no miolo da trilha que sai da praça (a praça muda de lugar com o tamanho do mapa). */
function trailCorePoint(): { readonly x: number; readonly z: number } {
  const center = worldSpawnSite(getWorldMapLayout(DEFAULT_WORLD_MAP_ID)).center;
  for (let radius = 40; radius < 400; radius += 2) {
    for (let step = 0; step < 72; step += 1) {
      const angle = (step / 72) * Math.PI * 2;
      const point = {
        x: center.x + Math.cos(angle) * radius,
        z: center.z + Math.sin(angle) * radius,
      };
      if (roadWeightAt(getWorldMapLayout(DEFAULT_WORLD_MAP_ID), point) > 0.95) return point;
    }
  }
  throw new Error('trilha não encontrada perto da praça');
}

function grassOnTrailCore(profile: GrassProfile): number {
  const { tileM } = profile.grid;
  const tile = { tx: Math.floor(TRAIL_POINT.x / tileM), tz: Math.floor(TRAIL_POINT.z / tileM) };
  const { grass, turf } = scatterGrassTile(layout, tile, profile);
  let onTrail = 0;
  for (const batch of [grass, turf]) {
    for (let i = 0; i < batch.count; i += 1) {
      const x = batch.transforms[i * TRANSFORM_FLOATS + 3] ?? 0;
      const z = batch.transforms[i * TRANSFORM_FLOATS + 5] ?? 0;
      if (roadWeightAt(layout, { x, z }) > 0.9) onTrail += 1;
    }
  }
  return onTrail;
}

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const meadow = { tx: -39, tz: 2 };

describe('Grass scatter model', () => {
  it('fills a meadow tile with grass clumps and low turf, leaving near flowers to the Tripo models', () => {
    const scatter = scatterGrassTile(layout, meadow, GRASS_PROFILES.ultra);
    expect(scatter.grass.count).toBeGreaterThan(100);
    expect(scatter.turf.count).toBeGreaterThan(80);
    expect(scatter.grass.transforms).toHaveLength(scatter.grass.count * TRANSFORM_FLOATS);
    expect(scatter.grass.tints).toHaveLength(scatter.grass.count * TINT_FLOATS);
    expect(scatter.flowers.count).toBe(0);
    expect(
      scatterGrassTile(layout, { tx: -13, tz: 0 }, FAR_GRASS_PROFILES.ultra).flowers.count,
    ).toBeGreaterThan(0);
  });

  it('carpets the near floor with the low blade mat and no geometric clover, weeds or ferns', () => {
    const near = scatterGrassTile(layout, meadow, GRASS_PROFILES.ultra);
    expect(near.clover.count + near.weeds.count + near.broadleaf.count + near.ferns.count).toBe(0);
    const far = scatterGrassTile(layout, { tx: -13, tz: 0 }, FAR_GRASS_PROFILES.ultra);
    expect(far.seedGrass.count + far.broadleaf.count + far.lawnMat.count).toBe(0);
    expect(near.lawnMat.count).toBeGreaterThan(near.grass.count);
  });

  it('varies clump heights inside the same tile', () => {
    const { grass } = scatterGrassTile(layout, meadow, GRASS_PROFILES.ultra);
    const lifts = Array.from(
      { length: grass.count },
      (_, i) => grass.transforms[i * TRANSFORM_FLOATS + 2] ?? 0,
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
      Math.abs(scatter.grass.transforms[i * TRANSFORM_FLOATS + 2] ?? 0),
    );
    expect(Math.min(...heights)).toBeLessThan(0.7);
  });

  it('is deterministic for the same tile', () => {
    const first = scatterGrassTile(layout, meadow, GRASS_PROFILES.balanced);
    const second = scatterGrassTile(layout, meadow, GRASS_PROFILES.balanced);
    expect(Array.from(second.grass.transforms)).toEqual(Array.from(first.grass.transforms));
  });

  it('places as many clumps per tile on lite as on ultra (lite only reaches less far)', () => {
    const ultra = scatterGrassTile(layout, meadow, GRASS_PROFILES.ultra);
    const lite = scatterGrassTile(layout, meadow, GRASS_PROFILES.lite);
    expect(lite.grass.count).toBe(ultra.grass.count);
    expect(lite.shafts.count).toBe(ultra.shafts.count);
  });

  it('keeps every clump inside its tile', () => {
    const { grass } = scatterGrassTile(layout, meadow, GRASS_PROFILES.ultra);
    const size = NEAR_GRID.tileM;
    for (let i = 0; i < grass.count; i += 1) {
      const x = grass.transforms[i * TRANSFORM_FLOATS + 3] ?? Number.NaN;
      const z = grass.transforms[i * TRANSFORM_FLOATS + 5] ?? Number.NaN;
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
