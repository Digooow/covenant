import {
  DEFAULT_WORLD_MAP_ID,
  MACRO_RELIEF,
  WORLD_SYNC_LIMITS,
  getWorldMapLayout,
  hexColumnSpacing,
  hexRowSpacing,
  worldPeriod,
} from '@covenant/shared';
import {
  WATER_SUBDIVISIONS,
  WORLD_VIEW_PROFILES,
  type WorldViewProfile,
  worldChunkSize,
  worldViewDistances,
} from './world-view-profile.model';
import { horizonDistanceM } from './world-curvature.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

function totalDetailCells(profile: WorldViewProfile): number {
  return profile.levels.reduce(
    (sum, level) => sum + (level.radiusTiles * 2 + 1) ** 2 * level.cells * level.cells,
    0,
  );
}

describe('World view profile model', () => {
  it('covers the planet up to the horizon seen from the flight ceiling, more detail on stronger devices', () => {
    const period = worldPeriod(layout);
    const halfPlanetM = Math.max(period.x, period.z) / 2;
    const horizonM =
      horizonDistanceM(WORLD_SYNC_LIMITS.WORLD_MAX_ALTITUDE_M) +
      horizonDistanceM(MACRO_RELIEF.RANGE.PEAK_M);
    const neededM = Math.min(halfPlanetM, horizonM);
    const lite = worldViewDistances(layout, WORLD_VIEW_PROFILES.lite);
    const balanced = worldViewDistances(layout, WORLD_VIEW_PROFILES.balanced);
    const ultra = worldViewDistances(layout, WORLD_VIEW_PROFILES.ultra);
    for (const view of [lite, balanced, ultra]) {
      expect(view.reachM).toBeGreaterThanOrEqual(neededM);
      expect(view.fogStartM).toBeLessThan(view.fogEndM);
      expect(view.fogEndM).toBeLessThan(view.skyDomeDiameterM / 2);
      expect(view.skyDomeDiameterM / 2).toBeLessThan(view.cameraMaxZ);
    }
    expect(totalDetailCells(WORLD_VIEW_PROFILES.balanced)).toBeGreaterThan(
      totalDetailCells(WORLD_VIEW_PROFILES.lite),
    );
    expect(totalDetailCells(WORLD_VIEW_PROFILES.ultra)).toBeGreaterThan(
      totalDetailCells(WORLD_VIEW_PROFILES.balanced),
    );
    expect(WATER_SUBDIVISIONS.ultra).toBeGreaterThan(WATER_SUBDIVISIONS.balanced);
    expect(WATER_SUBDIVISIONS.balanced).toBeGreaterThan(WATER_SUBDIVISIONS.lite);
  });

  it('keeps outer ring tile sizes exact multiples of inner rings to prevent seam cracks', () => {
    for (const profile of Object.values(WORLD_VIEW_PROFILES)) {
      for (const level of profile.levels) {
        expect(level.tileChunks % (level.tileChunks / level.cells)).toBe(0);
      }
      for (let i = 1; i < profile.levels.length; i += 1) {
        const inner = profile.levels[i - 1];
        const outer = profile.levels[i];
        if (inner && outer) expect(outer.tileChunks % inner.tileChunks).toBe(0);
      }
    }
  });

  it('measures a chunk from the hex spacing of the map', () => {
    expect(worldChunkSize(layout)).toEqual({
      x: layout.chunkHexes * hexColumnSpacing(layout.hexRadiusM),
      z: layout.chunkHexes * hexRowSpacing(layout.hexRadiusM),
    });
  });

  it('keeps the widest level as the reach when levels overlap', () => {
    const size = worldChunkSize(layout);
    const near = { tileChunks: 4, cells: 16, radiusTiles: 3 };
    const view = worldViewDistances(layout, { levels: [near, { ...near, radiusTiles: 1 }] });
    expect(view.reachM).toBeCloseTo(3 * 4 * Math.min(size.x, size.z), 6);
  });
});
