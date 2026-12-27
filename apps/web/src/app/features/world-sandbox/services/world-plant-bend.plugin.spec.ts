import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it, vi } from 'vitest';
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
    expect(plugin?.isCompatible(ShaderLanguage.WGSL)).toBe(true);
    expect(plugin?.getUniforms(ShaderLanguage.WGSL).vertex).toBeUndefined();
    expect(
      plugin?.getCustomCode('vertex', ShaderLanguage.WGSL)?.['CUSTOM_VERTEX_UPDATE_WORLDPOS'],
    ).toContain('uniforms.plantBend');
    expect(attachPlantBend(new PBRMaterial('tall', scene), PLANT_BEND_MAX_HEIGHT_M + 1)).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it('skips redundant UBO uploads when camera target and plant height are unchanged (MEL-90)', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new ArcRotateCamera('cam', 0, 1, 5, new Vector3(1, 0, 2), scene);
    scene.activeCamera = camera;
    const plugin = attachPlantBend(new PBRMaterial('grass-bend', scene), 0.6);
    const buffer = {};
    const updateFloat4 = vi.fn();
    const ubo = {
      useUbo: true,
      getBuffer: () => buffer,
      updateFloat4,
    } as unknown as UniformBuffer;
    plugin?.bindForSubMesh(ubo);
    expect(updateFloat4).toHaveBeenCalledTimes(1);
    updateFloat4.mockClear();
    plugin?.bindForSubMesh(ubo);
    expect(updateFloat4).not.toHaveBeenCalled();
    scene.incrementRenderId();
    camera.target.set(3, 0, 4);
    plugin?.bindForSubMesh(ubo);
    expect(updateFloat4).toHaveBeenCalledTimes(1);
    scene.dispose();
    engine.dispose();
  });
});
