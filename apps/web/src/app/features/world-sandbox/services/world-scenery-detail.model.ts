import type { HardwareTier } from '@covenant/shared';
import type { ChunkKey } from './world-hex-chunk.model';
import detailData from './world-scenery-detail.data.json';

/**
 * Nível de detalhe da natureza pela distância até a câmera (doc 33): perto
 * usa o modelo mais caprichado, longe o mais leve, para caber mais coisa na cena.
 */
export type SceneryDetail = 'perto' | 'meio' | 'longe';

/** Tier do arquivo de árvore: os três do aparelho e `far`, a árvore de fundo (doc 33 §6). */
export type TreeFileTier = HardwareTier | 'far';

/** Arquivo de árvore do Tripo (tier do `.glb`) por nível e o último anel "meio", por hardware. */
export const TREE_FILE_TIER_BY_DETAIL = detailData.treeFileTierByDetail as Readonly<
  Record<HardwareTier, Readonly<Record<SceneryDetail, TreeFileTier>>>
>;
export const MEIO_MAX_RING: Readonly<Record<HardwareTier, number>> = detailData.meioMaxRing;

export function chunkRing(center: ChunkKey, key: ChunkKey): number {
  return Math.max(Math.abs(key.cx - center.cx), Math.abs(key.cz - center.cz));
}

/** Pedaço do jogador = perto; anéis até `meioMaxRing` = meio; o resto = longe. */
export function sceneryDetailFor(ring: number, meioMaxRing: number): SceneryDetail {
  if (ring <= 0) return 'perto';
  return ring <= meioMaxRing ? 'meio' : 'longe';
}
