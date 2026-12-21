import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import {
  WORLD_ATMOSPHERE,
  clampRevealRange,
  treeRevealRange,
  worldHazeDensity,
  worldNatureRadiusChunks,
  worldNatureRevealM,
} from './world-atmosphere.model';
import {
  WORLD_VIEW_PROFILES,
  worldChunkSize,
  worldViewDistances,
} from './world-view-profile.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const chunkSide = Math.min(worldChunkSize(layout).x, worldChunkSize(layout).z);

function fogAt(density: number, distanceM: number): number {
  return 1 - Math.exp(-density * distanceM);
}

describe('World atmosphere', () => {
  it('streams nature 2 chunks on phones and lite, 3 on PC and 4 on ultra', () => {
    expect(worldNatureRadiusChunks('lite')).toBe(2);
    expect(worldNatureRadiusChunks('balanced', true)).toBe(2);
    expect(worldNatureRadiusChunks('balanced')).toBe(3);
    expect(worldNatureRadiusChunks('ultra')).toBe(4);
  });

  it('ends the reveal before the edge of the loaded chunks, so nothing pops in', () => {
    for (const radius of [2, 3, 4]) {
      const revealM = worldNatureRevealM(layout, radius);
      expect(revealM).toBeLessThan(radius * chunkSide);
      expect(revealM).toBeGreaterThanOrEqual(WORLD_ATMOSPHERE.MIN_REVEAL_M);
    }
  });

  it('keeps the horizon clear with gentle aerial perspective instead of white-out fog', () => {
    for (const tier of ['lite', 'balanced', 'ultra'] as const) {
      const { reachM } = worldViewDistances(layout, WORLD_VIEW_PROFILES[tier]);
      const revealM = worldNatureRevealM(layout, worldNatureRadiusChunks(tier));
      const density = worldHazeDensity(reachM, revealM);
      expect(fogAt(density, reachM)).toBeGreaterThanOrEqual(WORLD_ATMOSPHERE.HORIZON_FOG_SHARE);
      expect(fogAt(density, 10)).toBeLessThan(0.01);
      expect(fogAt(density, 500)).toBeLessThan(0.08);
      expect(fogAt(density, 1000)).toBeLessThan(0.15);
      expect(fogAt(density, reachM)).toBeLessThan(0.6);
    }
  });

  it('keeps each fade band width while fitting it inside the reveal limit', () => {
    expect(treeRevealRange(166)).toEqual([122, 166]);
    expect(clampRevealRange([110, 148], 106)).toEqual([68, 106]);
    expect(clampRevealRange([64, 92], 166)).toEqual([64, 92]);
    expect(clampRevealRange([20, 60], 30)).toEqual([0, 30]);
  });
});
