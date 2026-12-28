import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Effect } from '@babylonjs/core/Materials/effect';
import type { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import type { WorldCloud } from '@covenant/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { createAtmosphereLuts } from './world-atmosphere-luts.view';
import { cloudInstanceBuffers, createWorldClouds, farthestFirst } from './world-clouds.view';

function cloud(frameX: number, frameZ: number, layer: WorldCloud['layer'] = 'low'): WorldCloud {
  return {
    frameX,
    frameZ,
    baseM: 1500,
    topM: 2700,
    radiusXM: 800,
    radiusZM: 600,
    layer,
    seed: 0.25,
    life: 0.5,
  };
}

describe('nuvens como elementos do mundo (MEL-71)', () => {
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

  it('estica a caixa de cada instância até o tamanho e a altura da nuvem', () => {
    const { matrices, data } = cloudInstanceBuffers([cloud(100, -50), cloud(0, 0, 'high')]);
    expect(matrices).toHaveLength(32);
    expect([matrices[0], matrices[5], matrices[10]]).toEqual([1600, 1200, 1200]);
    expect([matrices[12], matrices[13], matrices[14], matrices[15]]).toEqual([100, 2100, -50, 1]);
    expect(data[1]).toBeCloseTo(0.5);
    expect(data[7]).toBe(1);
    expect(data[5]).toBeLessThan(data[1] ?? 0);
  });

  it('ordena da nuvem mais longe para a mais perto', () => {
    const sorted = farthestFirst([cloud(10, 0), cloud(5000, 0), cloud(900, 0)], 0, 0);
    expect(sorted.map((item) => item.frameX)).toEqual([5000, 900, 10]);
  });

  it('cria as nuvens fora do domo e preenche as instâncias pela cobertura real', () => {
    const created = scene();
    const clouds = createWorldClouds(
      created,
      'balanced',
      createAtmosphereLuts(created, 'balanced'),
    );
    expect(Effect.ShadersStore['covenantClouds_balancedFragmentShader']).toContain(
      '#define CLOUD_STEPS 20',
    );
    const frame = { eye: new Vector3(0, 30, 0), nowMs: 1_800_000_000_000, flash: 0 };
    clouds.update({ ...frame, cover: { low: 0, mid: 0, high: 0 } });
    expect(clouds.mesh.thinInstanceCount).toBe(0);
    clouds.update({ ...frame, nowMs: frame.nowMs + 10, cover: { low: 0.9, mid: 0.6, high: 0.5 } });
    expect(clouds.mesh.thinInstanceCount).toBeGreaterThan(0);
    const share = clouds.precipitationShare(frame.eye, frame.nowMs + 10);
    expect(share).toBeGreaterThanOrEqual(0);
    expect(share).toBeLessThanOrEqual(1);
    expect(clouds.precipitationShare(new Vector3(0, 11_000, 0), frame.nowMs + 10)).toBe(0);
    const material = clouds.mesh.material as ShaderMaterial;
    expect(material.cullBackFaces).toBe(false);
    expect(material.options.uniforms).toContain('atmoCam');
    const shader = Effect.ShadersStore['covenantClouds_balancedFragmentShader'] ?? '';
    expect(shader).toContain('struct CloudParams');
    expect(shader).toContain('sampleCloudLut(');
    expect(shader).not.toContain('float fbm3(');
    expect(shader).not.toContain('pow(max(mu, 0.0), 8.0)');
    clouds.dispose();
    expect(clouds.mesh.isDisposed()).toBe(true);
  });
});
