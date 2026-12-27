import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { ShaderLanguage } from '@babylonjs/core/Materials/shaderLanguage';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { attachNatureReveal, setNatureRevealRange } from './world-nature-reveal.plugin';

describe('world-nature-reveal.plugin', () => {
  it('keeps each trunk whole up to the safe limit, with no fade or screen dither', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const plugin = attachNatureReveal(new PBRMaterial('bark', scene));
    const vertex = plugin.getCustomCode('vertex') ?? {};
    const fragment = plugin.getCustomCode('fragment') ?? {};
    expect(vertex['CUSTOM_VERTEX_MAIN_END']).toContain('finalWorld[3].xz');
    expect(fragment['CUSTOM_FRAGMENT_MAIN_BEGIN']).toContain('> natureReveal.y) discard');
    expect(Object.values(fragment).join('\n')).not.toContain('smoothstep');
    expect(Object.values(fragment).join('\n')).not.toContain('gl_FragCoord');
    expect(plugin.isCompatible(ShaderLanguage.WGSL)).toBe(true);
    expect(plugin.getUniforms(ShaderLanguage.WGSL).fragment).toBeUndefined();
    expect(
      plugin.getCustomCode('vertex', ShaderLanguage.WGSL)?.['CUSTOM_VERTEX_MAIN_END'],
    ).toContain('vertexOutputs.vNatureRevealSeed');
    expect(
      plugin.getCustomCode('fragment', ShaderLanguage.WGSL)?.['CUSTOM_FRAGMENT_MAIN_BEGIN'],
    ).toContain('discard;');
    scene.dispose();
    engine.dispose();
  });

  it('leaves the cut out of the shader until a reveal range is set', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const material = new PBRMaterial('stone', scene);
    const plugin = attachNatureReveal(material);
    const defines = { NATURE_REVEAL: true } as never;
    plugin.prepareDefines(defines);
    expect(defines).toMatchObject({ NATURE_REVEAL: false });
    setNatureRevealRange(material, 300, 320);
    plugin.prepareDefines(defines);
    expect(defines).toMatchObject({ NATURE_REVEAL: true });
    setNatureRevealRange(material, 1_000_000, 1_000_010);
    plugin.prepareDefines(defines);
    expect(defines).toMatchObject({ NATURE_REVEAL: false });

    material.freeze();
    setNatureRevealRange(material, 250, 280);
    expect(material.isFrozen).toBe(false);
    plugin.prepareDefines(defines);
    expect(defines).toMatchObject({ NATURE_REVEAL: true });
    scene.dispose();
    engine.dispose();
  });
});
