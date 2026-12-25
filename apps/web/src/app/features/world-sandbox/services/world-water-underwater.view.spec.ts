import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { UNDERWATER_LOOK, createUnderwaterController } from './world-water-underwater.view';

const WATER_LEVEL_M = 10;

function createFixture() {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const originalClear = new Color4(0.55, 0.72, 0.9, 1);
  const originalFogColor = new Color3(0.65, 0.78, 0.92);
  scene.clearColor = originalClear.clone();
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogDensity = 0.002;
  scene.fogColor = originalFogColor.clone();
  const camera = new FreeCamera('eye', new Vector3(0, WATER_LEVEL_M + 5, 0), scene);
  scene.activeCamera = camera;
  const controller = createUnderwaterController(scene, WATER_LEVEL_M);
  const step = (y: number): void => {
    camera.position.y = y;
    camera.getWorldMatrix();
    camera.computeWorldMatrix();
    scene.onBeforeRenderObservable.notifyObservers(scene);
  };
  return {
    scene,
    engine,
    camera,
    controller,
    originalClear,
    originalFogColor,
    step,
    dispose: () => {
      controller.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}

describe('visão subaquática (MEL-72)', () => {
  it('mantém a cena intacta acima da água', () => {
    const f = createFixture();
    f.step(WATER_LEVEL_M);
    expect(f.controller.isSubmerged()).toBe(false);
    expect(f.scene.clearColor.equals(f.originalClear)).toBe(true);
    expect(f.scene.fogMode).toBe(Scene.FOGMODE_LINEAR);
    expect(f.scene.fogDensity).toBeCloseTo(0.002);
    expect(f.scene.fogColor.equals(f.originalFogColor)).toBe(true);
    f.dispose();
  });

  it('aplica cor e névoa curtas ao submergir e restaura ao emergir sem sobrescrever baseline', () => {
    const f = createFixture();
    f.step(WATER_LEVEL_M - 0.5);
    expect(f.controller.isSubmerged()).toBe(true);
    expect(f.scene.clearColor.equals(UNDERWATER_LOOK.CLEAR_COLOR)).toBe(true);
    expect(f.scene.fogMode).toBe(UNDERWATER_LOOK.FOG_MODE);
    expect(f.scene.fogDensity).toBe(UNDERWATER_LOOK.FOG_DENSITY);
    expect(f.scene.fogColor.equals(UNDERWATER_LOOK.FOG_COLOR)).toBe(true);

    // Permanecer submerso não sobrescreve o estado salvo
    f.scene.fogDensity = 0.09;
    f.step(WATER_LEVEL_M - 12);
    expect(f.controller.isSubmerged()).toBe(true);
    expect(f.scene.fogDensity).toBeCloseTo(0.09);

    f.step(WATER_LEVEL_M);
    expect(f.controller.isSubmerged()).toBe(false);
    expect(f.scene.clearColor.equals(f.originalClear)).toBe(true);
    expect(f.scene.fogMode).toBe(Scene.FOGMODE_LINEAR);
    expect(f.scene.fogDensity).toBeCloseTo(0.002);
    expect(f.scene.fogColor.equals(f.originalFogColor)).toBe(true);
    f.dispose();
  });

  it('restaura o estado original no dispose submerso e é idempotente', () => {
    const f = createFixture();
    f.step(WATER_LEVEL_M - 3);
    expect(f.controller.isSubmerged()).toBe(true);
    f.controller.dispose();
    f.controller.dispose();
    expect(f.controller.isSubmerged()).toBe(false);
    expect(f.scene.clearColor.equals(f.originalClear)).toBe(true);
    expect(f.scene.fogMode).toBe(Scene.FOGMODE_LINEAR);
    expect(f.scene.fogDensity).toBeCloseTo(0.002);
    expect(f.scene.fogColor.equals(f.originalFogColor)).toBe(true);
    // Observador removido: descer de novo não reativa estado
    f.step(WATER_LEVEL_M - 5);
    expect(f.scene.fogMode).toBe(Scene.FOGMODE_LINEAR);
    f.dispose();
  });

  it('limpa automaticamente quando a cena é descartada', () => {
    const f = createFixture();
    f.step(WATER_LEVEL_M - 2);
    f.scene.dispose();
    expect(f.controller.isSubmerged()).toBe(false);
    expect(f.scene.fogMode).toBe(Scene.FOGMODE_LINEAR);
    f.engine.dispose();
  });
});
