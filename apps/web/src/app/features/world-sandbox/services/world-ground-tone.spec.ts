import { CARPET_GAIN, glslVec3, groundToneGlsl } from './world-ground-tone';
import { TERRAIN_CARPET, TERRAIN_FRAGMENT_CODE } from './world-terrain-splat-code.util';

describe('groundToneGlsl', () => {
  const glsl = groundToneGlsl('#467a2d', '#86b446');

  it('gives the grass the very same carpet colour functions as the ground', () => {
    expect(glsl).toContain('float terrainValue(vec2 q) {');
    expect(glsl).toContain('vec3 terrainGrassPatches(vec3 tone, vec2 p, float px) {');
    expect(glsl).toContain('vec3 terrainCarpetField(vec2 p, float dry, float ribbon) {');
    expect(glsl).toContain('float terrainGrassSweep(vec2 p, float px) {');
    expect(glsl).toContain('vec3 terrainGrassFar(');
    expect(glsl).toContain(glslVec3('#467a2d'));
    expect(TERRAIN_CARPET.GAIN).toBe(CARPET_GAIN);
  });

  it('draws the patches from the very same noise as the ground', () => {
    const noise = /float terrainValue\([^]*?\n\}/.exec(glsl)?.[0] ?? 'missing';
    expect(noise).toContain('textureLod(terrainNoiseLut,');
    expect(TERRAIN_FRAGMENT_CODE['CUSTOM_FRAGMENT_DEFINITIONS']).toContain(noise);
  });

  it('leaves no token behind and closes every function it opens', () => {
    expect(glsl).not.toMatch(/__[A-Z]/);
    expect(glsl.split('{')).toHaveLength(glsl.split('}').length);
  });
});
