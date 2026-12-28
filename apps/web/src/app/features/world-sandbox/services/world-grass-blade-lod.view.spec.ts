import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Scene } from '@babylonjs/core/scene';
import { trackBladeLod } from './world-grass-blade-lod.view';

const RANGES = {
  full: { start: 0, count: 18 },
  straight: { start: 18, count: 12 },
  grouped: { start: 30, count: 6 },
} as const;

describe('trackBladeLod', () => {
  it('draws the light clump from afar and the whole one when the camera comes back', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new FreeCamera('voo', new Vector3(0, 300, 0), scene);
    const sector: Mesh = CreateBox('setor', { size: 8 }, scene);
    trackBladeLod(sector, scene, RANGES);
    const step = (y: number) => {
      camera.position.y = y;
      camera.computeWorldMatrix();
      scene.onBeforeRenderObservable.notifyObservers(scene);
      return sector.subMeshes[0]?.indexCount;
    };
    expect(step(300)).toBe(6);
    expect(sector.subMeshes[0]?.indexStart).toBe(30);
    expect(step(80)).toBe(12);
    expect(step(10)).toBe(18);
    scene.dispose();
    engine.dispose();
  });
});
