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
    expect(detail(13, 2.4)).toBe('perto');
    expect(detail(22, 2.4)).toBe('meio');
    const underFoot = { minX: 0, maxX: 30, minZ: -10, maxZ: 10 };
    expect(regionNeedsRefocus(underFoot, { x: 0, z: 0 }, { x: 8, z: 0 }, 1, true)).toBe(true);
  });

  it('flying over tall grass turns the tufts below into the same cards as around them', () => {
    const { meio, cardBand, cardClimb } = FULL_DETAIL_SMALL_DISTANCE_M;
    const swapM = meio / cardClimb;
    const tuft: SceneryPlacement = { ...TREE, kind: 'tallGrass', x: 0, y: 70, z: 0 };
    const seenFrom = (climbM: number) =>
      placementDetail({ x: 0, y: 70 + climbM, z: 0 }, tuft, true, 1, true, 1.4);
    expect(seenFrom(0)).toBe('perto');
    // A pé e em voo baixo segue o tufo 3D; de ~35 m para cima, o cartaz visto de cima.
    expect(seenFrom(12)).toBe('perto');
    expect(seenFrom(swapM + cardBand / 2 / cardClimb + 1)).toBe('longe');
    expect(seenFrom(209)).toBe('longe');
    // A região debaixo do herói refaz as plantas ao passar pela altura da troca, e só aí.
    const field = { minX: -20, maxX: 20, minY: 70, maxY: 72, minZ: -20, maxZ: 20 };
    const fly = (from: number, to: number) =>
      regionNeedsRefocus(field, { x: 0, y: from, z: 0 }, { x: 0, y: to, z: 0 }, 1, true);
    expect(fly(70 + swapM - 4, 70 + swapM + 4)).toBe(true);
    expect(fly(70, 70 + 209)).toBe(true);
    // Depois de um teleporte já no alto, a primeira altura que chega troca os tufos.
    expect(movedEnough({ x: 0, z: 0 }, { x: 0, y: 279, z: 0 }, true)).toBe(true);
    expect(regionNeedsRefocus(field, { x: 0, z: 0 }, { x: 0, y: 279, z: 0 }, 1, true)).toBe(true);
  });

  it('with the camera zoomed out, the tufts around a standing hero match the far ones', () => {
    const tuft: SceneryPlacement = { ...TREE, kind: 'tallGrass', x: 0, y: 70, z: 0 };
    const seenFrom = (eyeY: number) =>
      placementDetail({ x: 0, y: 70, z: 0, eyeY }, tuft, true, 1, true, 1.4);
    expect(seenFrom(74)).toBe('perto');
    expect(seenFrom(100)).toBe('longe');
    // A câmera abaixo do herói (encosta) não conta, e as árvores não mudam com o zoom.
    expect(seenFrom(60)).toBe('perto');
    const zoomed = { x: 0, y: 0, z: 0, eyeY: 100 };
    expect(placementDetail(zoomed, TREE, true, 1, true, 18)).toBe('perto');
    const field = { minX: -20, maxX: 20, minY: 70, maxY: 72, minZ: -20, maxZ: 20 };
    const [near, far] = [74, 100].map((eyeY) => ({ x: 0, y: 70, z: 0, eyeY }));
    expect(movedEnough(near!, far!, true)).toBe(true);
    expect(regionNeedsRefocus(field, near!, far!, 1, true)).toBe(true);
  });

  it('measures on the ground, so flying high keeps the trees below as detailed as walking', () => {
    const groundTree: SceneryPlacement = { ...TREE, x: 0, y: 0, z: 0 };
    expect(placementDetail({ x: 0, y: 210, z: 0 }, groundTree, true, 1, true, 18)).toBe('perto');
    expect(placementDetail({ x: 0, y: 20, z: 0 }, groundTree, true, 1, true, 18)).toBe('perto');
    // Subir ainda reavalia (a sombra liga e desliga pela altura), mas a região não muda.
    expect(movedEnough({ x: 0, y: 0, z: 0 }, { x: 0, y: 20, z: 0 }, true)).toBe(true);
    const box3d = { minX: -20, maxX: 20, minY: 0, maxY: 20, minZ: -20, maxZ: 20 };
    expect(regionNeedsRefocus(box3d, { x: 0, y: 400, z: 0 }, { x: 0, y: 420, z: 0 }, 1, true)).toBe(
      true,
    );
  });

  it('rebuilds with full detail only the regions that cross a swap, cull or shadow distance', () => {
    const box = (minX: number, maxX: number) => ({ minX, maxX, minZ: -10, maxZ: 10 });
    const step = { x: 0, z: 0 };
    const next = { x: FULL_DETAIL_TREE_DISTANCE_M.refocus, z: 0 };
    expect(regionNeedsRefocus(box(50, 80), step, next, 1, true)).toBe(true);
    expect(regionNeedsRefocus(box(76, 102), step, next, 1, true)).toBe(true);
    expect(regionNeedsRefocus(box(135, 160), step, next, 1, true)).toBe(true);
    expect(regionNeedsRefocus(box(360, 450), step, next, 1, true)).toBe(false);
    expect(regionNeedsRefocus(box(500, 600), step, next, 1, true)).toBe(false);
    expect(movedEnough(step, { x: FULL_DETAIL_TREE_DISTANCE_M.refocus - 1, z: 0 }, true)).toBe(
      false,
    );
    expect(movedEnough(step, next, true)).toBe(true);
  });
});
