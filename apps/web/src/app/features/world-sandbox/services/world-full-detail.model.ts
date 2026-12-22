import type { HardwareTier } from '@covenant/shared';

/**
 * Chave única do detalhe máximo (pedido do Rodrigo, 2026-12-22): ligada, nada
 * troca para versão mais leve pela distância, a natureza de verdade vai bem mais
 * longe e o terreno distante tem malha fina até muito além. Para voltar aos
 * níveis por aparelho, troque para `false`.
 */
export const WORLD_FULL_DETAIL = true;

/** Raio (em pedaços de ~69 × 60 m) da natureza de verdade com o detalhe máximo. */
export const FULL_DETAIL_NATURE_RADIUS_CHUNKS = 8;

/** Árvores sempre no arquivo mais caprichado com o detalhe máximo. */
export function fullDetailTreeTier(
  tier: HardwareTier,
  full: boolean = WORLD_FULL_DETAIL,
): HardwareTier {
  return full ? 'ultra' : tier;
}
