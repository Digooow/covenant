import type { HardwareTier, WorldMapLayout } from '@covenant/shared';
import { worldChunkSize } from './world-view-profile.model';

/**
 * Atmosfera do mundo (MEL-59): visão planetária totalmente limpa sem neblina
 * artificial (`HORIZON_FOG_SHARE = 0`, `REVEAL_FOG_SHARE = 0`). Névoa
 * atmosférica opcional por altitude/bioma/clima fica para o `MEL-60`.
 */
export const WORLD_ATMOSPHERE = {
  /** Sem neblina artificial no horizonte planetário. */
  HORIZON_FOG_SHARE: 0,
  /** Sem neblina artificial na faixa de transição dos impostores. */
  REVEAL_FOG_SHARE: 0,
  REVEAL_HAZE_SPAN: 3,
  /** Folga para o pedaço chegar do worker antes de entrar na vista (andando). */
  REVEAL_SAFETY_M: 14,
  /** Faixa em que árvores e pedras se dissolvem ao entrar ou sair do raio. */
  MIN_REVEAL_M: 48,
} as const;

/** Raio do streaming de pedaços com natureza: celular e lite 2, PC 3, ultra 4. */
export function worldNatureRadiusChunks(tier: HardwareTier, coarsePointer = false): number {
  if (tier === 'lite' || coarsePointer) return 2;
  return tier === 'ultra' ? 4 : 3;
}

/**
 * Distância até onde a natureza pode aparecer: o lado menor do pedaço vezes o
 * raio, menos a folga. Antes disso o pedaço novo ainda pode estar chegando.
 */
export function worldNatureRevealM(layout: WorldMapLayout, radiusChunks: number): number {
  const size = worldChunkSize(layout);
  const reach = radiusChunks * Math.min(size.x, size.z) - WORLD_ATMOSPHERE.REVEAL_SAFETY_M;
  return Math.max(WORLD_ATMOSPHERE.MIN_REVEAL_M, reach);
}

function densityFor(share: number, distanceM: number): number {
  if (share <= 0) return 0;
  return -Math.log(1 - share) / Math.max(distanceM, 1);
}

/**
 * Densidade da neblina exponencial (a mesma fórmula dos shaders de folhagem e
 * grama): a maior entre a que esconde o horizonte e a que acompanha o raio da
 * natureza, para o chão vazio além das árvores sumir aos poucos no céu.
 */
export function worldHazeDensity(reachM: number, revealM: number): number {
  return Math.max(
    densityFor(WORLD_ATMOSPHERE.HORIZON_FOG_SHARE, reachM),
    densityFor(WORLD_ATMOSPHERE.REVEAL_FOG_SHARE, revealM * WORLD_ATMOSPHERE.REVEAL_HAZE_SPAN),
  );
}

/**
 * Limite das árvores e pedras de verdade: até `revealM` elas ficam inteiras e
 * dali em diante o cartaz do horizonte assume, numa troca só, sem dissolver.
 */
export function treeRevealRange(revealM: number): readonly [number, number] {
  return [Math.max(0, revealM - 1), revealM];
}
