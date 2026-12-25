import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Effect } from '@babylonjs/core/Materials/effect';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAtmosphereLuts } from './world-atmosphere-luts.view';
import {
  ATMOSPHERE_SHADER,
  atmosphereGlslConstants,
  registerAtmosphereShaders,
} from './world-atmosphere.shaders';

describe('tabelas da atmosfera (MEL-68)', () => {
  const disposables: (() => void)[] = [];
  afterEach(() => {
    while (disposables.length > 0) disposables.pop()?.();
  });

  function scene(): Scene {
    const engine = new NullEngine();
    const created = new Scene(engine);
    disposables.push(() => {
      created.dispose();
      engine.dispose();
    });
    return created;
  }

  it('gera as constantes do ar a partir do modelo da CPU', () => {
    const glsl = atmosphereGlslConstants('ultra');
    expect(glsl).toContain('const float ATMO_RADIUS = 60000.0;');
    expect(glsl).toContain('#define ATMO_VIEW_STEPS 32');
    expect(atmosphereGlslConstants('lite')).toContain('#define ATMO_VIEW_STEPS 20');
  });

  it('registra os shaders com o perfil no nome', () => {
    const names = registerAtmosphereShaders('balanced');
    expect(names.skyView).toBe(`${ATMOSPHERE_SHADER.SKY_VIEW}_balanced`);
    expect(Effect.ShadersStore[`${names.transmittance}FragmentShader`]).toContain('ATMO_TOP');
    expect(Effect.ShadersStore[`${names.skyView}FragmentShader`]).not.toContain('__ATMO_HEADER__');
  });

  it('registra os uniforms da vista do céu antes da primeira checagem de pronto', () => {
    const luts = createAtmosphereLuts(scene(), 'balanced');
    const uniforms = (luts.skyView as unknown as { readonly _uniforms: readonly string[] })
      ._uniforms;
    expect(uniforms).toEqual(
      expect.arrayContaining(['sunDir', 'moonDir', 'moonPower', 'cameraHeight']),
    );
    luts.dispose();
  });

  it('refaz a vista do céu só quando a câmera ou o sol mudam', () => {
    const luts = createAtmosphereLuts(scene(), 'ultra');
    const reset = vi.spyOn(luts.skyView, 'resetRefreshCounter');
    const frame = {
      cameraHeightM: 10,
      sunDir: [0, 1, 0] as const,
      moonDir: [0, -1, 0] as const,
      moonPower: 0,
    };
    luts.update(frame);
    luts.update({ ...frame, cameraHeightM: 11 });
    expect(reset).toHaveBeenCalledTimes(1);
    luts.update({ ...frame, cameraHeightM: 400 });
    luts.update({ ...frame, cameraHeightM: 400, sunDir: [0, 0.9, 0.43] });
    expect(reset).toHaveBeenCalledTimes(3);
    expect(luts.transmittance.refreshRate).toBe(0);
    luts.dispose();
  });
});
