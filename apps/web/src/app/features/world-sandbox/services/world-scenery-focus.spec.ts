import { describe, expect, it } from 'vitest';
import { SCENERY_DISTANCE_M } from './world-scenery-detail.model';
import {
  FULL_DETAIL_SMALL_DISTANCE_M,
  FULL_DETAIL_TREE_DISTANCE_M,
} from './world-full-detail.model';
import { movedEnough, placementDetail, regionNeedsRefocus } from './world-scenery-focus';
import type { SceneryPlacement } from './world-scenery.model';

const TREE: SceneryPlacement = { kind: 'tree', x: 0, y: 0, z: 0, scale: 1, yawRad: 0, variant: 0 };

describe('world-scenery-focus', () => {
  it('goes by size on screen with full detail and by distance rings without it', () => {
    const { perto, meio, band } = FULL_DETAIL_TREE_DISTANCE_M;
    const at = (x: number) => ({ ...TREE, x });
    expect(placementDetail({ x: 0, z: 0 }, at(perto - 1), false, 1, true)).toBe('perto');
    expect(placementDetail({ x: 0, z: 0 }, at(perto + band + 1), false, 1, true)).toBe('meio');
    expect(placementDetail({ x: 0, z: 0 }, at(meio + band + 1), false, 1, true)).toBe('longe');
    expect(placementDetail(null, at(5_000), false, 1, true)).toBe('meio');
    expect(placementDetail({ x: 0, z: 0 }, at(5_000), false, 1, false)).toBe('longe');
    const near = { ...TREE, x: SCENERY_DISTANCE_M.perto - 1 };
    expect(placementDetail({ x: 0, z: 0 }, near, true, 1, false)).toBe('perto');
  });

  it('swaps small plants at the same size on screen as a tree, without hiding any', () => {
    const { perto, meio, band, cardBand } = FULL_DETAIL_SMALL_DISTANCE_M;
    const clover = (x: number) => ({ ...TREE, kind: 'grass' as const, x });
    const detail = (x: number, heightM: number) =>
      placementDetail({ x: 0, z: 0 }, clover(x), false, 1, true, heightM);
    expect(detail(perto - 1, 0.3)).toBe('perto');
    expect(detail(perto + band + 1, 0.3)).toBe('meio');
    expect(detail(meio + cardBand / 2 + 1, 0.3)).toBe('longe');
    // A troca para cartaz se espalha dos dois lados de `meio`: sem anel nítido.
    expect(detail(meio - cardBand / 2 - 1, 0.3)).toBe('meio');
    expect(detail(24, 8)).toBe('perto');
    expect(detail(24, 2.4)).toBe('meio');
    const underFoot = { minX: 0, maxX: 30, minZ: -10, maxZ: 10 };
    expect(regionNeedsRefocus(underFoot, { x: 0, z: 0 }, { x: 8, z: 0 }, 1, true)).toBe(true);
  });

  it('uses 3D distance with focus.y so flying high switches trees below to far LOD', () => {
    const groundTree: SceneryPlacement = { ...TREE, x: 0, y: 0, z: 0 };
    expect(placementDetail({ x: 0, y: 210, z: 0 }, groundTree, true, 1, true, 18)).toBe('longe');
    expect(placementDetail({ x: 0, y: 20, z: 0 }, groundTree, true, 1, true, 18)).toBe('perto');
    expect(movedEnough({ x: 0, y: 0, z: 0 }, { x: 0, y: 20, z: 0 }, true)).toBe(true);
    const box3d = { minX: -20, maxX: 20, minY: 0, maxY: 20, minZ: -20, maxZ: 20 };
    expect(regionNeedsRefocus(box3d, { x: 0, y: 400, z: 0 }, { x: 0, y: 420, z: 0 }, 1, true)).toBe(
      false,
    );
    expect(regionNeedsRefocus(box3d, { x: 0, y: 120, z: 0 }, { x: 0, y: 110, z: 0 }, 1, true)).toBe(
      true,
    );
  });

  it('rebuilds with full detail only the regions that cross a swap, cull or shadow distance', () => {
    const box = (minX: number, maxX: number) => ({ minX, maxX, minZ: -10, maxZ: 10 });
    const step = { x: 0, z: 0 };
    const next = { x: FULL_DETAIL_TREE_DISTANCE_M.refocus, z: 0 };
    expect(regionNeedsRefocus(box(24, 50), step, next, 1, true)).toBe(true);
    expect(regionNeedsRefocus(box(85, 115), step, next, 1, true)).toBe(true);
    expect(regionNeedsRefocus(box(155, 185), step, next, 1, true)).toBe(true);
    expect(regionNeedsRefocus(box(250, 350), step, next, 1, true)).toBe(false);
    expect(regionNeedsRefocus(box(500, 600), step, next, 1, true)).toBe(false);
    expect(movedEnough(step, { x: FULL_DETAIL_TREE_DISTANCE_M.refocus - 1, z: 0 }, true)).toBe(
      false,
    );
    expect(movedEnough(step, next, true)).toBe(true);
  });
});
