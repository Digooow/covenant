import { describe, expect, it } from 'vitest';
import { GPU_CLUMP } from './gpu-clump.model';
import { CLUMP_ATTRIBUTES, CLUMP_GRASS_SHADER } from './gpu-grass.shader';

describe('CLUMP_GRASS_SHADER', () => {
  it('lê o tufo compacto e não pede matriz por cópia', () => {
    const { vertex, instanceAttributes } = CLUMP_GRASS_SHADER;
    for (const name of Object.values(CLUMP_ATTRIBUTES)) {
      expect(instanceAttributes).toContain(name);
      expect(vertex).toContain(name);
    }
    expect(vertex).not.toContain('instancesDeclaration');
    expect(vertex).not.toContain('instancesVertex');
    expect(vertex).not.toContain('attribute vec4 tint;');
  });

  it('monta a matriz antes do primeiro uso, nas medidas do registro', () => {
    const { vertex } = CLUMP_GRASS_SHADER;
    const main = vertex.slice(vertex.indexOf('void main'));
    expect(main.indexOf('mat4 finalWorld = mat4(')).toBe(main.indexOf('finalWorld') - 5);
    expect(main).toContain(`clumpTurn.z * ${GPU_CLUMP.LIFT_MAX}.0`);
  });
});
