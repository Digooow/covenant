import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Effect } from '@babylonjs/core/Materials/effect';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAtmosphereLuts } from './world-atmosphere-luts.view';
import { createWorldSkyDome } from './world-sky-dome.view';

describe('world-sky-dome.view (MEL-80)', () => {
  const disposables: (() => void)[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    while (disposables.length > 0) {
      disposables.pop()?.();
    }
  });

  function createTestScene(): Scene {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    disposables.push(() => {
      scene.dispose();
      engine.dispose();
    });
    return scene;
  }

  function createFixture(tier: HardwareTier = 'balanced') {
    const scene = createTestScene();
    const luts = createAtmosphereLuts(scene, tier);
    const dome = createWorldSkyDome(scene, 2_000, tier, luts);
    return { scene, luts, dome };
  }

  it('cria o domo com malha, material, shaders e LUTs ligadas', () => {
    const setTexture = vi.spyOn(ShaderMaterial.prototype, 'setTexture');
    const { luts, dome } = createFixture('balanced');
    const material = dome.mesh.material;

    expect(dome.mesh.name).toBe('world-sky-real');
    expect(dome.mesh.infiniteDistance).toBe(true);
    expect(dome.mesh.isPickable).toBe(false);
    expect(dome.mesh.applyFog).toBe(false);
    expect(dome.mesh.alwaysSelectAsActiveMesh).toBe(true);
    expect(dome.mesh.getTotalVertices()).toBeGreaterThan(0);

    expect(material).toBeInstanceOf(ShaderMaterial);
    if (material instanceof ShaderMaterial) {
      expect(material.name).toBe('world-sky-real-mat');
      expect(material.backFaceCulling).toBe(false);
      expect(material.fogEnabled).toBe(false);
      expect(material.options.uniforms).toEqual([
        'worldViewProjection',
        'sunDir',
        'cameraPos',
        'atmoCam',
        'atmoExtR',
        'atmoExtM',
        'atmoInSun',
        'atmoInAway',
        'atmoSun',
      ]);
      expect(material.options.samplers).toEqual(['skyViewLut', 'transmittanceLut']);
    }

    expect(setTexture).toHaveBeenCalledWith('skyViewLut', luts.skyView);
    expect(setTexture).toHaveBeenCalledWith('transmittanceLut', luts.transmittance);

    const vertexSource = Effect.ShadersStore['covenantSkyDomeVertexShader'];
    const fragmentSource = Effect.ShadersStore['covenantSkyDomeFragmentShader'];
    expect(vertexSource).toContain('varying vec3 vDir;');
    expect(fragmentSource).toContain('skyViewLut');
    expect(fragmentSource).toContain('transmittanceLut');
    expect(fragmentSource).not.toContain('__ATMO_HEADER__');
    expect(fragmentSource).toContain('uniform vec4 atmoInSun;');
    expect(fragmentSource).toContain('horizonAir');
  });

  it('cria o domo sem erro em todos os perfis de hardware', () => {
    const tiers: readonly HardwareTier[] = ['ultra', 'balanced', 'lite'];
    for (const tier of tiers) {
      const { dome } = createFixture(tier);
      expect(dome.mesh.isDisposed()).toBe(false);
      expect(dome.mesh.material).toBeInstanceOf(ShaderMaterial);
      dome.dispose();
      expect(dome.mesh.isDisposed()).toBe(true);
    }
  });

  it('atualiza os uniforms sunDir e cameraPos em diferentes horas e altitudes', () => {
    const { dome } = createFixture('ultra');
    const material = dome.mesh.material;
    expect(material).toBeInstanceOf(ShaderMaterial);
    if (!(material instanceof ShaderMaterial)) return;

    const recorded = new Map<string, [number, number, number][]>();
    vi.spyOn(material, 'setVector3').mockImplementation((name, value) => {
      const list = recorded.get(name) ?? [];
      list.push([value.x, value.y, value.z]);
      recorded.set(name, list);
      return material;
    });

    dome.update({ sunDir: [0, 0.98, 0.2], cameraPos: new Vector3(0, 2, 0) });
    dome.update({ sunDir: [0.99, 0.05, 0.1], cameraPos: new Vector3(120, 4_500, -80) });
    dome.update({ sunDir: [-0.2, -0.7, 0.68], cameraPos: new Vector3(-50, 0, 30) });

    expect(recorded.get('sunDir')).toEqual([
      [0, 0.98, 0.2],
      [0.99, 0.05, 0.1],
      [-0.2, -0.7, 0.68],
    ]);
    expect(recorded.get('cameraPos')).toEqual([
      [0, 2, 0],
      [120, 4_500, -80],
      [-50, 0, 30],
    ]);
  });

  it('descarta malha e material sem descartar as LUTs externas', () => {
    const { luts, dome } = createFixture('balanced');
    const material = dome.mesh.material;
    expect(material).toBeInstanceOf(ShaderMaterial);
    if (!(material instanceof ShaderMaterial)) return;

    const meshDispose = vi.spyOn(dome.mesh, 'dispose');
    const materialDispose = vi.spyOn(material, 'dispose');
    const skyViewDispose = vi.spyOn(luts.skyView, 'dispose');
    const transmittanceDispose = vi.spyOn(luts.transmittance, 'dispose');

    dome.dispose();

    expect(meshDispose).toHaveBeenCalledWith(false, false);
    expect(materialDispose).toHaveBeenCalledTimes(1);
    expect(dome.mesh.isDisposed()).toBe(true);
    expect(skyViewDispose).not.toHaveBeenCalled();
    expect(transmittanceDispose).not.toHaveBeenCalled();
    expect(() => dome.dispose()).not.toThrow();
  });
});
