import { describe, expect, it } from 'vitest';
import { SCENERY_DISTANCE_M } from './world-scenery-detail.model';
import { placementDetail } from './world-scenery-focus';
import type { SceneryPlacement } from './world-scenery.model';

const TREE: SceneryPlacement = { kind: 'tree', x: 0, y: 0, z: 0, scale: 1, yawRad: 0, variant: 0 };

describe('world-scenery-focus', () => {
  it('keeps the close model everywhere with full detail, and goes by distance without it', () => {
    const far = { ...TREE, x: 5_000 };
    expect(placementDetail({ x: 0, z: 0 }, far, false, 1, true)).toBe('perto');
    expect(placementDetail({ x: 0, z: 0 }, far, false, 1, false)).toBe('longe');
    const near = { ...TREE, x: SCENERY_DISTANCE_M.perto - 1 };
    expect(placementDetail({ x: 0, z: 0 }, near, true, 1, false)).toBe('perto');
  });
});
