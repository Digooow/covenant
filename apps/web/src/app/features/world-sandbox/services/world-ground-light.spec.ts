import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ColorCurves } from '@babylonjs/core/Materials/colorCurves';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it } from 'vitest';
import { SCREEN_LOOK_GLSL, groundLightOf, syncGroundLight } from './world-ground-light';
import { addWorldSandboxLights } from './world-sandbox-terrain';

describe('luz do chão para grama e plantas', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);

  afterEach(() => {
    groundLightOf(scene).cloud.set(0, 0, 0, 0);
  });

  it('sem ajuste de tela a cor passa igual', () => {
    const { tone, neutral } = syncGroundLight(scene);
    expect(tone.asArray()).toEqual([1, 0, 0, 0]);
    expect(neutral.asArray()).toEqual([1, 1, 1, 1]);
  });

  it('segue o ajuste de tela, as luzes e a nuvem, e só muda a versão quando algo muda', () => {
    const sun = addWorldSandboxLights(scene);
    const look = scene.imageProcessingConfiguration;
    look.contrast = 1.1;
    look.exposure = 1.04;
    look.vignetteEnabled = true;
    look.vignetteWeight = 0.7;
    look.colorCurvesEnabled = true;
    look.colorCurves = new ColorCurves();
    look.colorCurves.globalSaturation = 18;
    const light = syncGroundLight(scene);
    expect(light.tone.x).toBeCloseTo(1.04);
    expect(light.tone.y).toBeCloseTo(0.1);
    expect(light.tone.z).toBeCloseTo(-1.4);
    expect(light.neutral.w).toBeCloseTo(1.18 * 1, 1);
    expect(light.screen.x).toBeCloseTo(1 / engine.getRenderWidth());
    expect(light.flat.r).toBeLessThanOrEqual(1);
    const { version } = light;
    expect(syncGroundLight(scene).version).toBe(version);
    sun.intensity *= 0.5;
    expect(syncGroundLight(scene).version).toBe(version + 1);
    light.cloud.set(0, 0, 0.5, 1);
    expect(syncGroundLight(scene).version).toBe(version + 2);
  });

  it('acende um lado do campo mesmo com o sol quase a pino, sempre o lado de onde vem a luz', () => {
    const other = new Scene(engine);
    const sun = addWorldSandboxLights(other);
    sun.direction.set(0.1, -0.99, 0);
    expect(syncGroundLight(other).sun.x).toBeCloseTo(-0.7);
    expect(syncGroundLight(other).sun.y).toBeCloseTo(0);
    sun.direction.set(0, -0.6, -0.8);
    expect(syncGroundLight(other).sun.y).toBeCloseTo(0.8);
    other.dispose();
  });

  it('declara tudo o que a conta da tela usa', () => {
    for (const name of ['screenArea', 'screenTone', 'screenNeutral', 'groundCloud']) {
      expect(SCREEN_LOOK_GLSL).toContain(`uniform vec4 ${name};`);
    }
  });
});
