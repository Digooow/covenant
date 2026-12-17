import {
  DEFAULT_WORLD_MAP_ID,
  getWorldMapLayout,
  hexColumnSpacing,
  hexRowSpacing,
} from '@covenant/shared';
import {
  WORLD_VIEW_PROFILES,
  worldChunkSize,
  worldViewDistances,
} from './world-view-profile.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

describe('World view profile model', () => {
  it('sees farther on stronger devices and keeps fog and sky inside the camera range', () => {
    const lite = worldViewDistances(layout, WORLD_VIEW_PROFILES.lite);
    const balanced = worldViewDistances(layout, WORLD_VIEW_PROFILES.balanced);
    const ultra = worldViewDistances(layout, WORLD_VIEW_PROFILES.ultra);
    expect(lite.reachM).toBeGreaterThan(400);
    expect(balanced.reachM).toBeGreaterThan(lite.reachM);
    expect(ultra.reachM).toBeGreaterThan(balanced.reachM);
    for (const view of [lite, balanced, ultra]) {
      expect(view.fogStartM).toBeLessThan(view.fogEndM);
      expect(view.fogEndM).toBeLessThan(view.skyDomeDiameterM / 2);
      expect(view.skyDomeDiameterM / 2).toBeLessThan(view.cameraMaxZ);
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
