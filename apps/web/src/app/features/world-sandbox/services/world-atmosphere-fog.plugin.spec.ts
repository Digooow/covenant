import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { atmosphereFogCamera, atmosphereFogUniforms } from './world-atmosphere-fog.model';
import {
  AtmosphereFogPlugin,
  enableAtmosphereFog,
  pushAtmosphereFog,
} from './world-atmosphere-fog.plugin';
import { ATMOSPHERE_FOG_UNIFORMS } from './world-atmosphere.shaders';

describe('névoa da atmosfera nos materiais (MEL-69)', () => {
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

  it('põe o plugin só nos materiais das cenas com a atmosfera ligada', () => {
    const world = scene();
    enableAtmosphereFog(world);
    const studio = scene();
    const inWorld = new StandardMaterial('mundo', world);
    const elsewhere = new StandardMaterial('estudio', studio);
    expect(inWorld.pluginManager?.getPlugin('AtmosphereFog')).toBeInstanceOf(AtmosphereFogPlugin);
    expect(elsewhere.pluginManager?.getPlugin('AtmosphereFog') ?? null).toBeNull();
  });

  it('declara os uniformes e injeta a conta antes da névoa padrão', () => {
    const world = scene();
    enableAtmosphereFog(world);
    const material = new StandardMaterial('m', world);
    const plugin = material.pluginManager?.getPlugin<AtmosphereFogPlugin>('AtmosphereFog');
    expect(plugin).toBeInstanceOf(AtmosphereFogPlugin);
    expect(plugin?.getUniforms().ubo.map((u) => u.name)).toEqual([...ATMOSPHERE_FOG_UNIFORMS]);
    const code = plugin?.getCustomCode('fragment');
    expect(code?.['CUSTOM_FRAGMENT_BEFORE_FOG']).toContain('atmoFogCurved');
    expect(code?.['CUSTOM_FRAGMENT_DEFINITIONS']).toContain('float atmoColumn');
    expect(plugin?.getCustomCode('vertex')).toBeNull();
    expect(plugin?.isCompatible(ShaderLanguage.WGSL)).toBe(true);
    expect(plugin?.getUniforms(ShaderLanguage.WGSL).fragment).toBeUndefined();
    const wgslCode = plugin?.getCustomCode('fragment', ShaderLanguage.WGSL);
    expect(wgslCode?.['CUSTOM_FRAGMENT_DEFINITIONS']).toContain('fn atmoFogCurved');
    expect(wgslCode?.['CUSTOM_FRAGMENT_BEFORE_FOG']).toContain('fragmentInputs.vPositionW');
  });

  it('muda os valores no lugar e entrega uma vez aos shaders próprios', () => {
    const world = scene();
    const state = enableAtmosphereFog(world);
    expect(enableAtmosphereFog(world)).toBe(state);
    const shader = new ShaderMaterial('grama', world, 'x', {
      attributes: ['position'],
      uniforms: ['atmoCam', 'atmoExtR'],
    });
    const other = new ShaderMaterial('ceu', world, 'y', { attributes: [], uniforms: ['sunDir'] });
    pushAtmosphereFog(world, state);
    expect(state.fed.has(shader)).toBe(true);
    expect(state.fed.has(other)).toBe(false);
    const camera = state.values.get('atmoCam');
    state.setCamera(atmosphereFogCamera(10, 20, 30));
    expect(camera?.y).toBe(20);
    state.setAir(
      atmosphereFogUniforms({
        cameraHeightM: 20,
        sunDir: [0, 1, 0],
        moonDir: [0, -1, 0],
        moonPower: 0,
        weatherDensity: 0,
        weatherColor: [0.7, 0.7, 0.7],
      }),
    );
    expect(state.values.get('atmoExtR')?.w).toBeGreaterThan(0);
  });

  it('evita reenviar UBO quando câmera e ar não mudaram (MEL-90)', () => {
    const world = scene();
    const state = enableAtmosphereFog(world);
    const material = new StandardMaterial('fog-cache', world);
    const plugin = material.pluginManager?.getPlugin<AtmosphereFogPlugin>('AtmosphereFog');
    const buffer = {};
    const updateFloat4 = vi.fn();
    const ubo = {
      useUbo: true,
      getBuffer: () => buffer,
      updateFloat4,
    } as unknown as UniformBuffer;
    plugin?.bindForSubMesh(ubo);
    expect(updateFloat4).toHaveBeenCalledTimes(ATMOSPHERE_FOG_UNIFORMS.length);
    updateFloat4.mockClear();
    plugin?.bindForSubMesh(ubo);
    expect(updateFloat4).not.toHaveBeenCalled();
    state.setCamera(atmosphereFogCamera(1, 2, 3));
    plugin?.bindForSubMesh(ubo);
    expect(updateFloat4).toHaveBeenCalledTimes(ATMOSPHERE_FOG_UNIFORMS.length);
    updateFloat4.mockClear();
    state.setCamera(atmosphereFogCamera(1, 2, 3));
    plugin?.bindForSubMesh(ubo);
    expect(updateFloat4).not.toHaveBeenCalled();
  });
});
