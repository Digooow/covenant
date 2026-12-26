import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import {
  PLANET_CURVATURE,
  PLANET_CURVE_PLUGIN_NAME,
  PLANET_CURVE_UNIFORM,
  PlanetCurvaturePlugin,
  adaptiveCameraMinZ,
  attachPlanetCurvature,
  curvatureDropAt,
  readSceneCurveVector,
} from './world-curvature.model';

function createTestScene() {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  return {
    scene,
    dispose: () => {
      scene.dispose();
      engine.dispose();
    },
  };
}

describe('world-curvature.model', () => {
  it('computes parabolic spherical drop imperceptible nearby and visible across 10 km', () => {
    expect(curvatureDropAt(0)).toBe(0);
    expect(curvatureDropAt(20)).toBeLessThan(0.01);
    expect(curvatureDropAt(500)).toBeCloseTo(2.083, 2);
    expect(curvatureDropAt(5_000)).toBeCloseTo(208.33, 1);
  });

  it('scales camera minZ by orbit and altitude without clipping the avatar', () => {
    expect(adaptiveCameraMinZ(4, 9)).toBeCloseTo(1.08, 4);
    expect(adaptiveCameraMinZ(4, 30)).toBeCloseTo(PLANET_CURVATURE.MAX_ORBIT_NEAR_M, 4);
    expect(adaptiveCameraMinZ(300, 9)).toBeCloseTo(2.25, 4);
    expect(adaptiveCameraMinZ(300, 30)).toBeCloseTo(7.5, 4);
    expect(adaptiveCameraMinZ(1000, 200)).toBe(PLANET_CURVATURE.MAX_CAMERA_NEAR_M);
    expect(adaptiveCameraMinZ(2, 2)).toBe(PLANET_CURVATURE.MIN_CAMERA_NEAR_M);
    expect(adaptiveCameraMinZ(1, 1)).toBe(PLANET_CURVATURE.MIN_CAMERA_NEAR_M);
  });

  it('reads camera XZ and invTwoR from the active scene camera', () => {
    const { scene, dispose } = createTestScene();
    const camera = new ArcRotateCamera('cam', 0, Math.PI / 2, 10, new Vector3(120, 0, -45), scene);
    scene.activeCamera = camera;
    const out = readSceneCurveVector(scene, new Vector4());
    expect(out.x).toBeCloseTo(camera.globalPosition.x, 4);
    expect(out.y).toBeCloseTo(camera.globalPosition.z, 4);
    expect(out.z).toBeCloseTo(PLANET_CURVATURE.INV_TWO_RADIUS, 10);
    dispose();
  });

  it('attaches PlanetCurvaturePlugin once to StandardMaterial and PBRMaterial', () => {
    const { scene, dispose } = createTestScene();
    const std = new StandardMaterial('water', scene);
    const pbr = new PBRMaterial('trunk', scene);
    const first = attachPlanetCurvature(std);
    const again = attachPlanetCurvature(std);
    expect(first).toBeInstanceOf(PlanetCurvaturePlugin);
    expect(again).toBe(first);
    expect(pbr.pluginManager?.getPlugin(PLANET_CURVE_PLUGIN_NAME)).toBeNull();
    expect(attachPlanetCurvature(pbr)).toBeInstanceOf(PlanetCurvaturePlugin);
    expect(first?.getUniforms().ubo[0]?.name).toBe(PLANET_CURVE_UNIFORM);
    expect(first?.getCustomCode('vertex')?.['CUSTOM_VERTEX_UPDATE_WORLDPOS']).toContain(
      'worldPos.y -=',
    );
    expect(first?.isCompatible(ShaderLanguage.WGSL)).toBe(true);
    expect(first?.getUniforms(ShaderLanguage.WGSL).vertex).toBeUndefined();
    expect(
      first?.getCustomCode('vertex', ShaderLanguage.WGSL)?.['CUSTOM_VERTEX_UPDATE_WORLDPOS'],
    ).toContain(`uniforms.${PLANET_CURVE_UNIFORM}`);
    expect(first?.getCustomCode('fragment')).toBeNull();
    dispose();
  });
});
