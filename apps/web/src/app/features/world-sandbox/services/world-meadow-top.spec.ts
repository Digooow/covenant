import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { groundToneToWgsl } from './world-ground-tone-wgsl.util';
import {
  BLADE_MEADOW_GLSL,
  MEADOW_SAMPLER,
  TERRAIN_MEADOW_GLSL,
  meadowTextureOf,
} from './world-meadow-top';

/** A conta do campo sem a leitura da textura, que é a única diferença entre chão e grama. */
const mathOf = (glsl: string): string =>
  glsl.slice(glsl.indexOf('vec3 meadowLayer')).replace(/vec3 s = [^\n]+/, '');

describe('capinzal visto de cima', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);

  afterEach(() => vi.restoreAllMocks());

  it('dá ao chão e à grama a mesma luz no mesmo ponto do mundo', () => {
    expect(mathOf(BLADE_MEADOW_GLSL)).toBe(mathOf(TERRAIN_MEADOW_GLSL));
    expect(TERRAIN_MEADOW_GLSL).toContain(`texture2D(${MEADOW_SAMPLER}, q)`);
    expect(BLADE_MEADOW_GLSL).toContain(`textureLod(${MEADOW_SAMPLER}, q, `);
    expect(BLADE_MEADOW_GLSL + TERRAIN_MEADOW_GLSL).not.toMatch(/__[A-Z]/);
  });

  it('não depende do herói: só do ponto, da secura, da câmera e do sol', () => {
    expect(TERRAIN_MEADOW_GLSL).toContain(
      'vec3 meadowLight(vec2 p, float dry, float dist, vec2 sun)',
    );
    expect(TERRAIN_MEADOW_GLSL).not.toContain('focusPos');
  });

  it('vira WGSL com a textura e o amostrador declarados', () => {
    const wgsl = groundToneToWgsl(BLADE_MEADOW_GLSL, [MEADOW_SAMPLER]);
    expect(wgsl).toContain(`var ${MEADOW_SAMPLER}: texture_2d<f32>;`);
    expect(wgsl).toContain(`textureSampleLevel(${MEADOW_SAMPLER}, ${MEADOW_SAMPLER}Sampler, q, `);
    expect(wgsl).not.toMatch(/\b(float|vec[234])[ (]|uniform sampler2D/);
  });

  it('carrega uma vez por cena e, sem o arquivo, deixa o campo liso em vez de quadriculado', () => {
    const create = vi.spyOn(engine, 'createTexture');
    const texture = meadowTextureOf(scene);
    expect(meadowTextureOf(scene)).toBe(texture);
    expect(create).toHaveBeenCalledTimes(1);
    expect(texture.gammaSpace).toBe(false);
    const swap = vi.spyOn(texture, 'updateURL').mockImplementation(() => undefined);
    const failed = create.mock.calls[0]?.[6];
    failed?.('404', null);
    expect(swap).toHaveBeenCalledWith(expect.stringMatching(/^data:image\/png/));
  });
});
