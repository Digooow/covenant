import type { HardwareTier } from '@covenant/shared';
import detailData from './world-scenery-detail.data.json';

/**
 * Nível de detalhe da natureza pela distância até a câmera (doc 35): perto
 * usa o modelo mais caprichado, longe o mais leve, para caber mais coisa na cena.
 */
export type SceneryDetail = 'perto' | 'meio' | 'longe';

/** Tier do arquivo de árvore: os três do aparelho e `far`, a árvore de fundo (doc 35 §6). */
export type TreeFileTier = HardwareTier | 'far';

/** Arquivo de árvore do Tripo (tier do `.glb`) por nível e o último anel "meio", por hardware. */
export const TREE_FILE_TIER_BY_DETAIL = detailData.treeFileTierByDetail as Readonly<
  Record<HardwareTier, Readonly<Record<SceneryDetail, TreeFileTier>>>
>;
export const MEIO_MAX_RING: Readonly<Record<HardwareTier, number>> = detailData.meioMaxRing;

export const SCENERY_DISTANCE_M = detailData.distanceM;

/** Sorteio fixo de cada árvore (0 a 1): cada uma troca de versão numa distância própria. */
export function treeRoll(x: number, z: number): number {
  const wave = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return wave - Math.floor(wave);
}

/** Até onde (m) alguma árvore ainda pode estar no perto ou no meio. */
export function sceneryReachM(meioMaxRing: number): number {
  const { perto, meioPerRing, band } = SCENERY_DISTANCE_M;
  return perto + meioMaxRing * meioPerRing + band;
}

/** Versão de cada árvore pela distância dela até o herói, não pelo pedaço (doc 35). */
export function sceneryDetailAt(
  distanceM: number,
  roll: number,
  meioMaxRing: number,
): SceneryDetail {
  const { perto, meioPerRing, band } = SCENERY_DISTANCE_M;
  const shift = roll * band;
  if (distanceM < perto + shift) return 'perto';
  return distanceM < perto + meioMaxRing * meioPerRing + shift ? 'meio' : 'longe';
}
