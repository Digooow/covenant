import { type WorldMapLayout, sampleSurfaceHeight } from '@covenant/shared';
import type { SceneryKind } from './world-scenery.model';

/**
 * Pé das árvores em chão inclinado (doc 36 §6): o modelo nasce com a base reta, então numa
 * encosta as raízes do lado de baixo ficavam no ar. A árvore desce até o ponto mais baixo
 * do chão num anel em volta do tronco (do tamanho das raízes), sem descer mais que o teto:
 * as raízes do lado de cima entram na terra e as do lado de baixo encostam.
 */
export const SCENERY_ROOTING = {
  /** Alcance das raízes por unidade de escala da árvore (m). */
  REACH_M: 2.2,
  /** Quanto a árvore pode descer, no máximo, abaixo do chão do centro (m). */
  MAX_SINK_M: 1.6,
  /** Um pouco abaixo do ponto mais baixo, para a raiz entrar e não só encostar (m). */
  BURY_M: 0.05,
} as const;

export const ROOTED_KINDS: ReadonlySet<SceneryKind> = new Set(['tree', 'pine', 'deadTree']);

const RING: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
  [0.7071, 0.7071],
  [-0.7071, 0.7071],
  [-0.7071, -0.7071],
  [0.7071, -0.7071],
];

/** Altura do pé da árvore: o chão mais baixo em volta do tronco, até o teto de descida. */
export function rootedHeight(
  layout: WorldMapLayout,
  point: { readonly x: number; readonly z: number },
  groundY: number,
  scale: number,
): number {
  const reach = SCENERY_ROOTING.REACH_M * scale;
  let lowest = groundY;
  for (const [dx, dz] of RING) {
    const y = sampleSurfaceHeight(layout, { x: point.x + dx * reach, z: point.z + dz * reach });
    lowest = Math.min(lowest, y);
  }
  return Math.max(lowest - SCENERY_ROOTING.BURY_M, groundY - SCENERY_ROOTING.MAX_SINK_M);
}
