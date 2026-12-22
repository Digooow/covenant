import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { attachNatureReveal } from './world-nature-reveal.plugin';

describe('world-nature-reveal.plugin', () => {
  it('keeps or drops each trunk whole by its instance roll, with no screen dither', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const plugin = attachNatureReveal(new PBRMaterial('bark', scene));
    const vertex = plugin.getCustomCode('vertex') ?? {};
    const fragment = plugin.getCustomCode('fragment') ?? {};
    expect(vertex['CUSTOM_VERTEX_MAIN_END']).toContain('finalWorld[3].xz');
    expect(vertex['CUSTOM_VERTEX_MAIN_END']).toContain('vec2(27.619, 57.583)');
    expect(fragment['CUSTOM_FRAGMENT_MAIN_BEGIN']).toContain(
      'vNatureRevealSeed.z > natureRevealKeep',
    );
    expect(Object.values(fragment).join('\n')).not.toContain('gl_FragCoord');
    scene.dispose();
    engine.dispose();
  });
});
