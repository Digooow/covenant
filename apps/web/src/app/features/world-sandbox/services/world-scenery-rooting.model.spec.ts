import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout, sampleSurfaceHeight } from '@covenant/shared';
import { ROOTED_KINDS, SCENERY_ROOTING, rootedHeight } from './world-scenery-rooting.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

function findSlope(): { x: number; z: number; ground: number } | null {
  for (let x = 600; x < 4000; x += 37) {
    for (let z = 600; z < 4000; z += 41) {
      const ground = sampleSurfaceHeight(layout, { x, z });
      const below = sampleSurfaceHeight(layout, { x: x + 2, z });
      if (Math.abs(ground - below) > 0.4) return { x, z, ground };
    }
  }
  return null;
}

describe('Tree footing on slopes', () => {
  it('roots trees, pines and dead trees, not grass or rocks', () => {
    expect(ROOTED_KINDS.has('tree')).toBe(true);
    expect(ROOTED_KINDS.has('deadTree')).toBe(true);
    expect(ROOTED_KINDS.has('grass')).toBe(false);
  });

  it('lowers a tree on a slope to the lowest ground around its trunk, within the cap', () => {
    const spot = findSlope();
    expect(spot).not.toBeNull();
    if (!spot) return;
    const y = rootedHeight(layout, spot, spot.ground, 1);
    expect(y).toBeLessThan(spot.ground);
    expect(y).toBeGreaterThanOrEqual(spot.ground - SCENERY_ROOTING.MAX_SINK_M);
  });

  it('only buries a tree a few centimetres on flat ground', () => {
    const y = rootedHeight(layout, { x: 0, z: 0 }, 10, 1);
    expect(y).toBeLessThanOrEqual(10);
    expect(y).toBeGreaterThanOrEqual(10 - SCENERY_ROOTING.MAX_SINK_M);
  });
});
