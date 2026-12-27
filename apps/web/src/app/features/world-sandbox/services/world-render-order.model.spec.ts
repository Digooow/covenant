import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import {
  applyWorldRenderOrder,
  distanceBand,
  markWorldOccluder,
  worldNearFirstCompare,
} from './world-render-order.model';

function sub(distance: number, materialId: number, infiniteDistance = false) {
  const mesh = {
    uniqueId: materialId * 100,
    infiniteDistance,
    material: { uniqueId: materialId },
  };
  return {
    _distanceToCamera: distance,
    getMesh: () => mesh,
  };
}

describe('World render order', () => {
  it('groups distances into four coarse bands without log2', () => {
    expect(distanceBand(0)).toBe(0);
    expect(distanceBand(24)).toBe(0);
    expect(distanceBand(25)).toBe(1);
    expect(distanceBand(96)).toBe(1);
    expect(distanceBand(97)).toBe(2);
    expect(distanceBand(320)).toBe(2);
    expect(distanceBand(321)).toBe(3);
    expect(distanceBand(1e9)).toBe(3);
    expect(distanceBand(Number.NaN)).toBe(0);
  });

  it('draws near bands first, groups materials inside a band, occluders first, and sky last', () => {
    const occluder = sub(500, 9);
    markWorldOccluder(occluder.getMesh());
    const sky = sub(0, 1, true);
    const farA = sub(900, 2);
    const nearB = sub(18, 3);
    const nearA = sub(20, 2);
    const midA = sub(40, 2);
    const sorted = [sky, farA, nearB, midA, nearA, occluder].sort(worldNearFirstCompare);
    expect(sorted).toEqual([occluder, nearA, nearB, midA, farA, sky]);
  });

  it('installs the order on the opaque and cutout queues of the world group', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const spy = vi.spyOn(scene, 'setRenderingOrder');
    applyWorldRenderOrder(scene);
    expect(spy).toHaveBeenCalledWith(0, expect.any(Function), expect.any(Function), null);
    scene.dispose();
    engine.dispose();
  });
});
