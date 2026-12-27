import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { getWorldMapLayout } from '@covenant/shared';
import { describe, expect, it } from 'vitest';
import { createAtmosphereLuts } from './world-atmosphere-luts.view';
import { curvatureDropAt } from './world-curvature.model';
import { WATER_SUBDIVISIONS } from './world-view-profile.model';
import { UNDERWATER_LOOK } from './world-water-underwater.view';
import waterShaders from './world-water-shaders.data.json';
import {
  connectWaterSky,
  createFollowingWater,
  createRadialWaterMesh,
  setWaterWind,
  waterRingRadii,
  waterSubdivisionsFor,
} from './world-water.view';

describe('água do mar (MEL-72 / MEL-76)', () => {
  it('keeps the planet-curved water within a few centimetres of the curve between vertices', () => {
    const sizeM = 46_700;
    const subdivisions = waterSubdivisionsFor(sizeM, 80);
    const cellM = sizeM / subdivisions;
    const sagM = curvatureDropAt(cellM) / 4;
    expect(subdivisions).toBeGreaterThan(80);
    expect(sagM).toBeLessThan(0.05);
    expect(waterSubdivisionsFor(420, 80)).toBe(80);
  });

  it('escala triângulos lite < balanced < ultra bem abaixo de 100k frente ao grid 524.288', () => {
    const sizeM = 46_700;
    const outerRadiusM = (sizeM / 2) * Math.SQRT2;
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const lite = createRadialWaterMesh(scene, outerRadiusM, WATER_SUBDIVISIONS.lite);
    const balanced = createRadialWaterMesh(scene, outerRadiusM, WATER_SUBDIVISIONS.balanced);
    const ultra = createRadialWaterMesh(scene, outerRadiusM, WATER_SUBDIVISIONS.ultra);
    const liteTris = lite.getTotalIndices() / 3;
    const balancedTris = balanced.getTotalIndices() / 3;
    const ultraTris = ultra.getTotalIndices() / 3;
    expect(liteTris).toBeLessThan(balancedTris);
    expect(balancedTris).toBeLessThan(ultraTris);
    expect(ultraTris).toBeLessThan(20_000);
    expect(liteTris).toBeGreaterThan(2_000);
    scene.dispose();
    engine.dispose();
  });

  it('mantém passo radial <= 120 m (flecha <= 3 cm) até 5 km e cobre o canto do quadrado', () => {
    const sizeM = 46_700;
    const outerRadiusM = (sizeM / 2) * Math.SQRT2;
    const radii = waterRingRadii(outerRadiusM, WATER_SUBDIVISIONS.balanced);
    let prev = 0;
    for (const radius of radii) {
      if (radius <= 5_000) {
        const step = radius - prev;
        expect(step).toBeLessThanOrEqual(120 + 1e-6);
        expect(curvatureDropAt(step) / 4).toBeLessThanOrEqual(0.03 + 1e-6);
      }
      prev = radius;
    }
    expect(radii[radii.length - 1]).toBeGreaterThanOrEqual(sizeM / 2);
  });

  it('usa o material próprio, recebe céu/vento, evita follow redundante e descarta limpo', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const water = createFollowingWater(scene, getWorldMapLayout('atlas'), 2_000, 48);
    const mesh = scene.getMeshByName('world-water');
    const material = scene.getMaterialByName('world-water-mat');
    expect(material).toBeInstanceOf(ShaderMaterial);
    expect((material as ShaderMaterial).options.needAlphaBlending).toBe(true);
    connectWaterSky(scene, createAtmosphereLuts(scene, 'lite'));
    setWaterWind(scene, { dirX: 0, dirZ: 1, speedMps: 12 });
    setWaterWind(scene, null);
    water.follow(10, 20);
    expect(mesh?.position.x).toBe(10);
    expect(mesh?.position.z).toBe(20);
    water.follow(10, 20);
    water.dispose();
    expect(mesh?.isDisposed()).toBe(true);
    expect(scene.getMaterialByName('world-water-mat')).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it('conecta visão subaquática: troca e restaura atmosfera e limpa no dispose', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const layout = getWorldMapLayout('atlas');
    const clearColor = new Color4(0.5, 0.7, 0.9, 1);
    const fogColor = new Color3(0.6, 0.75, 0.9);
    scene.clearColor = clearColor.clone();
    scene.fogMode = Scene.FOGMODE_LINEAR;
    scene.fogDensity = 0.003;
    scene.fogColor = fogColor.clone();
    const camera = new FreeCamera('eye', new Vector3(0, layout.waterLevelM + 4, 0), scene);
    scene.activeCamera = camera;
    const step = (y: number): void => {
      camera.position.y = y;
      camera.getWorldMatrix();
      camera.computeWorldMatrix();
      scene.onBeforeRenderObservable.notifyObservers(scene);
    };
    const water = createFollowingWater(scene, layout, 2_000, 48);
    expect(water.isSubmerged?.()).toBe(false);

    step(layout.waterLevelM - 2);
    expect(water.isSubmerged?.()).toBe(true);
    expect(scene.clearColor.equals(UNDERWATER_LOOK.CLEAR_COLOR)).toBe(true);
    expect(scene.fogMode).toBe(UNDERWATER_LOOK.FOG_MODE);

    step(layout.waterLevelM + 1);
    expect(water.isSubmerged?.()).toBe(false);
    expect(scene.clearColor.equals(clearColor)).toBe(true);
    expect(scene.fogMode).toBe(Scene.FOGMODE_LINEAR);
    expect(scene.fogColor.equals(fogColor)).toBe(true);

    step(layout.waterLevelM - 5);
    expect(water.isSubmerged?.()).toBe(true);
    water.dispose();
    expect(water.isSubmerged?.()).toBe(false);
    expect(scene.clearColor.equals(clearColor)).toBe(true);
    expect(scene.fogMode).toBe(Scene.FOGMODE_LINEAR);
    step(layout.waterLevelM - 10);
    expect(water.isSubmerged?.()).toBe(false);
    expect(scene.fogMode).toBe(Scene.FOGMODE_LINEAR);
    scene.dispose();
    engine.dispose();
  });

  it('uses lossless math optimizations in the water fragment shader', () => {
    const fragment = waterShaders.fragment.join('\n');
    expect(fragment).not.toContain('pow(0.62');
    expect(fragment).not.toContain('pow(0.6,');
    expect(fragment).not.toContain('5.0)');
    expect(fragment).toContain('if (ice > 0.0)');
    expect(fragment).toContain('if (fade <= 0.0)');
  });
});
