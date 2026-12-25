import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Scene } from '@babylonjs/core/scene';
import { measureWorldGpuBreakdown } from './world-gpu-breakdown';

async function renderUntil<T>(scene: Scene, task: Promise<T>): Promise<T> {
  let settled = false;
  let value: T | undefined;
  void task.then((result) => {
    settled = true;
    value = result;
  });
  for (let frame = 0; frame < 3000 && !settled; frame += 1) {
    scene.render();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return value as T;
}

describe('World GPU breakdown', () => {
  it('measures how much GPU time each layer costs and leaves every mesh as it was', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    scene.activeCamera = new FreeCamera('cam', new Vector3(0, 0, -10), scene);
    const grass = CreateBox('world-grass-near-0,0', {}, scene);
    const chunk = CreateBox('world-chunk-3,4', {}, scene);
    const hiddenRock = CreateBox('world-rock-1', {}, scene);
    hiddenRock.isVisible = false;
    const readNs = () => (10 + (grass.isVisible ? 4 : 0) + (chunk.isVisible ? 3 : 0)) * 1_000_000;

    const result = await renderUntil(scene, measureWorldGpuBreakdown(scene, readNs));

    expect(result?.baselineMs).toBe(17);
    expect(result?.layers).toEqual([
      { layer: 'grama', meshes: 1, savedMs: 4 },
      { layer: 'terreno perto', meshes: 1, savedMs: 3 },
    ]);
    expect(grass.isVisible).toBe(true);
    expect(chunk.isVisible).toBe(true);
    expect(hiddenRock.isVisible).toBe(false);
    scene.dispose();
    engine.dispose();
  });

  it('gives up without a GPU timer reading', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    scene.activeCamera = new FreeCamera('cam', new Vector3(0, 0, -10), scene);
    const result = await renderUntil(
      scene,
      measureWorldGpuBreakdown(scene, () => 0),
    );
    expect(result).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it('resolves null immediately if the scene is disposed mid-measurement (MEL-75)', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    scene.activeCamera = new FreeCamera('cam', new Vector3(0, 0, -10), scene);
    const pending = measureWorldGpuBreakdown(scene, () => 10_000_000);
    scene.render();
    scene.dispose();
    await expect(pending).resolves.toBeNull();
    engine.dispose();
  });
});
