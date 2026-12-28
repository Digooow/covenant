import { describe, expect, it } from 'vitest';
import { CULL_WGSL, EMIT_WGSL } from './gpu-cull.wgsl';
import { GPU_LEVEL_RULES } from './gpu-level.model';
import { GPU_OBJECT } from './gpu-object.model';
import { ARRANGE_WGSL, GPU_CULL, PARAM_AT, pyramidFirstWgsl } from './gpu-visibility.wgsl';

describe('contas da placa', () => {
  it('os campos dos parâmetros cabem no bloco e seguem a ordem do shader', () => {
    const starts = Object.values(PARAM_AT);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
    expect(PARAM_AT.PYRAMID + 4).toBe(GPU_CULL.PARAM_FLOATS);
    const fields = ['planes', 'previousView', 'eye', 'focus', 'sizes', 'pyramid'];
    const at = fields.map((field) => CULL_WGSL.indexOf(`  ${field}:`));
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('usam as mesmas regras de tamanho da CPU', () => {
    expect(CULL_WGSL).toContain(String(GPU_LEVEL_RULES.SPREAD));
    expect(CULL_WGSL).toContain(String(GPU_LEVEL_RULES.STONE_MIN_PX));
    expect(CULL_WGSL).toContain(`${GPU_OBJECT.NONE}u`);
    expect(ARRANGE_WGSL).toContain(`i * ${GPU_CULL.ARG_INTS}u`);
    expect(EMIT_WGSL).toContain(`@workgroup_size(${GPU_CULL.WORKGROUP})`);
  });

  it('a pirâmide lê todas as amostras quando o quadro tem bordas lisas', () => {
    expect(pyramidFirstWgsl(4)).toContain('s < 4');
    expect(pyramidFirstWgsl(1)).not.toContain('multisampled');
  });
});
