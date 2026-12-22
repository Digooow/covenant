import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import {
  applyWorldRenderOrder,
  distanceBand,
  worldNearFirstCompare,
} from './world-render-order.model';

function sub(distance: number, materialId: number, infiniteDistance = false) {
  return {
    _distanceToCamera: distance,
    getMesh: () => ({
      uniqueId: materialId * 100,
      infiniteDistance,
      material: { uniqueId: materialId },
    }),
  };
}

describe('World render order', () => {
  it('doubles each distance band from 8 m and caps the far ones', () => {
    expect(distanceBand(0)).toBe(0);
    expect(distanceBand(8)).toBe(0);
    expect(distanceBand(9)).toBe(1);
    expect(distanceBand(16)).toBe(1);
    expect(distanceBand(17)).toBe(2);
    expect(distanceBand(1e9)).toBe(16);
    expect(distanceBand(Number.NaN)).toBe(0);
  });

  it('draws near bands first, groups materials inside a band and leaves the sky for last', () => {
    const sky = sub(0, 1, true);
    const farA = sub(900, 2);
    const nearB = sub(5, 3);
    const nearA = sub(6, 2);
    const midA = sub(40, 2);
    const sorted = [sky, farA, nearB, midA, nearA].sort(worldNearFirstCompare);
    expect(sorted).toEqual([nearA, nearB, midA, farA, sky]);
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
