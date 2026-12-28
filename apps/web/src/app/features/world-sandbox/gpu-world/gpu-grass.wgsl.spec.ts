import { describe, expect, it } from 'vitest';
import { GPU_CLUMP } from './gpu-clump.model';
import { GRASS_CULL_WGSL, GRASS_EMIT_WGSL } from './gpu-grass.wgsl';

describe('contas da grama', () => {
  it('as duas passadas percorrem os mesmos blocos, com o mesmo registro', () => {
    for (const code of [GRASS_CULL_WGSL, GRASS_EMIT_WGSL]) {
      expect(code).toContain(`@workgroup_size(${GPU_CLUMP.BLOCK})`);
      expect(code).toContain(`clumps[blocks[group.x] * ${GPU_CLUMP.BLOCK}u + offset]`);
      expect(code).toContain(`const EMPTY = ${GPU_CLUMP.EMPTY}u;`);
    }
  });

  it('lugar vazio do bloco nunca vira tufo e a saída respeita o espaço', () => {
    expect(GRASS_CULL_WGSL).toContain('if (kind == EMPTY) { return; }');
    expect(GRASS_EMIT_WGSL).toContain('if (at < u32(p.pyramid.w))');
  });
});
