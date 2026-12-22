import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { PLANT_BEND_MAX_HEIGHT_M, attachPlantBend } from './world-plant-bend.plugin';

describe('world-plant-bend.plugin', () => {
  it('pushes low plants away from the hero, from the base to the tip', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const plugin = attachPlantBend(new PBRMaterial('flower', scene), 0.5);
    const vertex = plugin?.getCustomCode('vertex')?.['CUSTOM_VERTEX_UPDATE_WORLDPOS'] ?? '';
    expect(plugin?.heightM).toBe(0.5);
    expect(vertex).toContain('worldPos.xz += plantAway');
    expect(vertex).toContain('finalWorld[3].y');
    expect(attachPlantBend(new PBRMaterial('tall', scene), PLANT_BEND_MAX_HEIGHT_M + 1)).toBeNull();
    scene.dispose();
    engine.dispose();
  });
});
