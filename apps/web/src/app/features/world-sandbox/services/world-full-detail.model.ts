import type { HardwareTier } from '@covenant/shared';
import { isAutomatedBrowser } from '../../../core/engine-ports/babylon-backend.util';
import {
  type SceneryDetail,
  TREE_FILE_TIER_BY_DETAIL,
  type TreeFileTier,
} from './world-scenery-detail.model';

export { isAutomatedBrowser } from '../../../core/engine-ports/babylon-backend.util';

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
  FULL_DETAIL_ENABLED && !isAutomatedBrowser(globalThis.navigator as Navigator | undefined);

/**
 * Alcance máximo só no nível Ultra (pedido do Rodrigo, 2026-12-25: "pode cortar" o Lite e o
 * Equilibrado para caber em celular e PC fraco). No Lite e no Equilibrado a natureza, a grama
 * e o terreno fino vão menos longe e a câmera afasta menos; de perto a qualidade é a mesma do
 * Ultra ("priorize deixar leve aproximando a tela ao invez de piorar a qualidade grafica").
 */
export function worldFullDetailFor(
  tier: HardwareTier,
  enabled: boolean = WORLD_FULL_DETAIL,
): boolean {
  return enabled && tier === 'ultra';
}

/** Raio (em pedaços de ~69 × 60 m) da natureza de verdade com o detalhe máximo (ultra: ~260 m). */
export const FULL_DETAIL_NATURE_RADIUS_CHUNKS = 4;

/**
 * Malha de cada árvore pelo tamanho dela na tela (detalhe máximo, 2026-12-22): nenhuma árvore
 * some nem vira cartaz; só a malha fica do tamanho que a tela consegue mostrar. Uma árvore de
 * 10 m a 60 m ocupa ~180 px de altura: o arquivo de 80 mil triângulos dava ~3,5 triângulos por
 * pixel ali, e milhares delas até 550 m somavam ~490 milhões por quadro (PerfHUD de 2026-12-22,
 * 13 a 19 FPS na Arc B580). Com 15 mil triângulos de 60 a 300 m e ~700 além de 300 m, cada
 * árvore segue com cerca de 1 triângulo por pixel coberto: a imagem é a mesma e a GPU para de
 * processar triângulos menores que um pixel. `band` espalha a troca (cada árvore troca na sua
 * distância) e `refocus` é quanto o herói anda antes de reavaliar.
 *
 * O MEL-89 (2026-12-26) baixou para 32 / 95 m e a versão de ~700 triângulos aparecia a poucos
 * metros, facetada e chata vista de cima (relato do Rodrigo no mesmo dia). Agora as copas de
 * todas as versões têm cachos de folhas (`world-leaf-shell`), que escondem as facetas, e a
 * troca fica em 38 / 120 m, medida no chão (com o `-lite.glb` no meio, reduzindo triângulos
 * subpixel sem perder os tufos de folhas no estilo Zelda).
 */
export const FULL_DETAIL_TREE_DISTANCE_M = {
  perto: 28,
  meio: 88,
  band: 12,
  refocus: 8,
} as const;

/**
 * A mesma regra do tamanho na tela para o que é baixinho (até 2 m: capim, flores, samambaias,
 * pedrinhas, folhas secas). Com as distâncias das árvores, um trevo de 30 cm usava o arquivo de
 * ~3.400 triângulos até 60 m, onde ele mede ~5 px, e o de ~500 até 300 m; com ~540 mil plantas no
 * raio da natureza, o PerfHUD de 2026-12-25 marcou 51 a 67 milhões de triângulos e a grama piscava
 * em pontinhos. Aqui cada planta pequena troca no mesmo tamanho de tela de uma árvore (piso de
 * 12 m para a troca nunca ficar mais perto que o passo de reavaliação de 8 m). Nada some.
 */
export const FULL_DETAIL_SMALL_DISTANCE_M = {
  maxHeightM: 2.5,
  perto: 14,
  meio: 42,
  band: 6,
  /**
   * A troca de tufo para cartaz se espalha de `meio - cardBand / 2` a `meio + cardBand / 2`, cada
   * planta na sua distância (média igual, mesmo custo): com 3 m de faixa a troca formava um anel
   * nítido em volta do herói (relato do Rodrigo, 2026-12-26, voando a 145 m).
   */
  cardBand: 18,
  /**
   * Quanto cada metro de voo conta na troca de tufo para cartaz: visto de cima, o cartaz é a foto
   * da própria planta e cobre o chão como as de longe. Acima de ~35 m são todos cartazes, sem o
   * círculo falhado em volta do herói (relato do Rodrigo, 2026-12-27, a 209 m sobre o capim alto).
   */
  cardClimb: 2.5,
} as const;

/**
 * Arquivo de árvore por nível: com o detalhe máximo, perto usa o `-balanced.glb` (~1,3–1,5 MB,
 * eliminando o peso extremo dos `-ultra.glb` de 4 MB / 80k tris no mundo aberto), meio o
 * `-lite.glb` e longe o `-far.glb` (~700), pelas distâncias acima.
 */
export function treeFilesByDetail(
  tier: HardwareTier,
  full: boolean = worldFullDetailFor(tier),
): Readonly<Record<SceneryDetail, TreeFileTier>> {
  return full ? FULL_TREE_FILES : TREE_FILE_TIER_BY_DETAIL[tier];
}

const FULL_TREE_FILES: Readonly<Record<SceneryDetail, TreeFileTier>> = {
  perto: 'balanced',
  meio: 'lite',
  longe: 'far',
};
