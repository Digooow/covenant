import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { attachNatureReveal } from './world-nature-reveal.plugin';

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
    scene.dispose();
    engine.dispose();
  });
});
