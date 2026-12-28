import { describe, expect, it } from 'vitest';
import { GPU_CULL, PYRAMID_NEXT_WGSL, VISIBILITY_WGSL, wgslFloat } from './gpu-visibility.wgsl';

describe('regras de visibilidade', () => {
  it('escreve números do jeito que o WGSL aceita', () => {
    expect(wgslFloat(4)).toBe('4.0');
    expect(wgslFloat(0.16)).toBe('0.16');
  });

  it('as faixas vão de perto para longe a partir da mesma distância', () => {
    expect(VISIBILITY_WGSL).toContain(`distance / ${wgslFloat(GPU_CULL.NEAREST_BIN_M)}`);
  });

  it('a pirâmide guarda o que está mais longe', () => {
    expect(PYRAMID_NEXT_WGSL).toContain('max(');
    expect(PYRAMID_NEXT_WGSL).not.toContain('min(');
  });
});
