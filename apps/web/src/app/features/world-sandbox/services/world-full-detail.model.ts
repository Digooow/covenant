import type { HardwareTier } from '@covenant/shared';
import {
  type SceneryDetail,
  TREE_FILE_TIER_BY_DETAIL,
  type TreeFileTier,
} from './world-scenery-detail.model';

/** Navegador controlado por teste (Playwright no CI, sem placa de vídeo). */
export function isAutomatedBrowser(nav: { readonly webdriver?: boolean } | undefined): boolean {
  return nav?.webdriver === true;
}

/**
 * Chave única do detalhe máximo (pedido do Rodrigo, 2026-12-22): ligada, nada
 * troca para versão mais leve pela distância, a natureza de verdade vai bem mais
 * longe e o terreno distante tem malha fina até muito além. Para voltar aos
 * níveis por aparelho, troque `FULL_DETAIL_ENABLED` para `false`. Nos testes de
 * navegador do CI, que desenham sem placa de vídeo, fica desligada: com ela o
 * mundo travava a página e os testes do voo e do mapa estouravam o tempo.
 */
const FULL_DETAIL_ENABLED = true;

export const WORLD_FULL_DETAIL =
  FULL_DETAIL_ENABLED &&
  !isAutomatedBrowser(typeof navigator === 'undefined' ? undefined : navigator);

/** Raio (em pedaços de ~69 × 60 m) da natureza de verdade com o detalhe máximo. */
export const FULL_DETAIL_NATURE_RADIUS_CHUNKS = 8;

/**
 * Arquivo de árvore por nível: com o detalhe máximo, perto, meio e longe usam o
 * `-ultra.glb` (o de perto mais fiel, até 80 mil triângulos nas árvores novas).
 */
export function treeFilesByDetail(
  tier: HardwareTier,
  full: boolean = WORLD_FULL_DETAIL,
): Readonly<Record<SceneryDetail, TreeFileTier>> {
  return full ? FULL_TREE_FILES : TREE_FILE_TIER_BY_DETAIL[tier];
}

const FULL_TREE_FILES: Readonly<Record<SceneryDetail, TreeFileTier>> = {
  perto: 'ultra',
  meio: 'ultra',
  longe: 'ultra',
};
