import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { createWorldSceneryBatcher } from './world-scenery-batcher.view';
import type { SceneryPlacement } from './world-scenery.model';
import { createSceneryTemplates } from './world-scenery.view';

const ROCK: SceneryPlacement = {
  kind: 'rock',
  x: 10,
  y: 0,
  z: 10,
  scale: 1,
  yawRad: 0,
  variant: 0,
};

function drawnRocks(scene: Scene): number {
  return scene.meshes
    .filter((mesh): mesh is Mesh => mesh instanceof Mesh && mesh.isEnabled() && mesh.isVisible)
    .reduce((sum, mesh) => sum + mesh.thinInstanceCount, 0);
}

describe('world-scenery-batcher.view', () => {
  it('keeps drawing a chunk in its old region until the new region is built', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const batcher = createWorldSceneryBatcher({
      scene,
      templates: createSceneryTemplates(scene),
      cast: () => undefined,
      nature: null,
    });
    batcher.setFocus({ cx: 0, cz: 0 });
    batcher.setChunk('0:0', { cx: 0, cz: 0 }, [ROCK], true);
    batcher.flush(8);
    expect(drawnRocks(scene)).toBe(1);

    batcher.setFocus({ cx: 3, cz: 0 });
    batcher.setChunkNear('0:0', false);
    for (let frame = 0; frame < 4; frame += 1) {
      batcher.flush(1);
      expect(drawnRocks(scene)).toBeGreaterThanOrEqual(1);
    }
    batcher.flush(8);
    expect(drawnRocks(scene)).toBe(1);
    scene.dispose();
    engine.dispose();
  });
});
