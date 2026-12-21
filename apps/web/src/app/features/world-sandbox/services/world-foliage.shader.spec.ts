import { Effect } from '@babylonjs/core/Materials/effect';
import {
  FOLIAGE_SHADER_NAME,
  PAINTED_TREE_LOOK,
  ensureFoliageShaderRegistered,
} from './world-foliage.shader';

const VERTEX_KEY = `${FOLIAGE_SHADER_NAME}VertexShader`;
const FRAGMENT_KEY = `${FOLIAGE_SHADER_NAME}FragmentShader`;

describe('Foliage shader', () => {
  afterEach(() => {
    delete Effect.ShadersStore[VERTEX_KEY];
    delete Effect.ShadersStore[FRAGMENT_KEY];
  });

  it('registers the instanced vertex and the painted fragment shaders', () => {
    ensureFoliageShaderRegistered();

    expect(Effect.ShadersStore[VERTEX_KEY]).toContain('#include<instancesDeclaration>');
    expect(Effect.ShadersStore[VERTEX_KEY]).toContain('#include<instancesVertex>');
    expect(Effect.ShadersStore[FRAGMENT_KEY]).toContain('gl_FragColor');
  });

  it('bakes the shadow lift gamma of the painted look into the fragment', () => {
    ensureFoliageShaderRegistered();

    expect(Effect.ShadersStore[FRAGMENT_KEY]).toContain(
      `vec3(${PAINTED_TREE_LOOK.SHADOW_LIFT_GAMMA})`,
    );
  });

  it('culls plants beyond the reach edge in vertex and smoothly dissolves inside the crossfade band', () => {
    ensureFoliageShaderRegistered();

    const vertex = Effect.ShadersStore[VERTEX_KEY];
    const fragment = Effect.ShadersStore[FRAGMENT_KEY];
    expect(vertex).toContain('if (distFade <= 0.001)');
    expect(vertex).toContain('gl_Position = vec4(2.0, 2.0, 2.0, 1.0);');
    expect(vertex).not.toContain('instRoll > distFade');
    expect(fragment).toContain('if (vDistFade < 0.999)');
    expect(fragment).toContain('if (fadeDither > vDistFade) discard;');
  });

  it('keeps a shader that is already registered', () => {
    Effect.ShadersStore[VERTEX_KEY] = 'existing vertex';
    Effect.ShadersStore[FRAGMENT_KEY] = 'existing fragment';

    ensureFoliageShaderRegistered();

    expect(Effect.ShadersStore[VERTEX_KEY]).toBe('existing vertex');
    expect(Effect.ShadersStore[FRAGMENT_KEY]).toBe('existing fragment');
  });

  it('keeps the painted look gentle enough to read as one tree', () => {
    expect(PAINTED_TREE_LOOK.WIND_SHARE).toBeLessThan(1);
    expect(PAINTED_TREE_LOOK.SHADE_FLOOR).toBeGreaterThan(0);
    expect(PAINTED_TREE_LOOK.SHADOW_LIFT_GAMMA).toBeLessThanOrEqual(1);
  });
});
