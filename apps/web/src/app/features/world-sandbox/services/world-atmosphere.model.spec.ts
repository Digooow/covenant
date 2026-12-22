import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import {
  WORLD_ATMOSPHERE,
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

  it('disables artificial horizon fog so the entire 10 km planet renders crystal clear', () => {
    for (const tier of ['lite', 'balanced', 'ultra'] as const) {
      const { reachM } = worldViewDistances(layout, WORLD_VIEW_PROFILES[tier]);
      const revealM = worldNatureRevealM(layout, worldNatureRadiusChunks(tier));
      const density = worldHazeDensity(reachM, revealM);
      expect(density).toBe(0);
      expect(fogAt(density, 10)).toBe(0);
      expect(fogAt(density, 500)).toBe(0);
      expect(fogAt(density, reachM)).toBe(0);
    }
  });

  it('cuts real nature at the reveal limit with no fade band', () => {
    expect(treeRevealRange(166)).toEqual([165, 166]);
  });
});
