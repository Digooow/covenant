/**
 * O que mudou num objeto fixo do mundo. O servidor guarda só isto (cortada quando, volta quando);
 * tudo o mais sai da data, sem o servidor mexer em milhões de árvores a cada instante. Crescer e
 * mudar de estação entram aqui do mesmo jeito: uma conta sobre a data, igual em todo jogador.
 */
export interface WorldObjectChange {
  readonly objectId: string;
  readonly cutAtMs: number;
  readonly regrowAtMs: number;
}

export type WorldObjectStage = 'standing' | 'cut';

export const WORLD_OBJECT_RULES = {
  /** Alcance do machado, do centro do herói ao centro do tronco. */
  CUT_REACH_M: 5,
  /** Tempo de volta no teste: curto para dar para ver. */
  REGROW_MS: 2 * 60_000,
} as const;

export function worldObjectStageAt(
  change: Pick<WorldObjectChange, 'regrowAtMs'> | undefined,
  nowMs: number,
): WorldObjectStage {
  return change && nowMs < change.regrowAtMs ? 'cut' : 'standing';
}
