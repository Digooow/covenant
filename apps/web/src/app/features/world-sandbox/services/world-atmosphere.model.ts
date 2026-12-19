import type { HardwareTier, WorldMapLayout } from '@covenant/shared';
import { worldChunkSize } from './world-view-profile.model';

/**
 * Atmosfera do mundo: a neblina de distância e o raio em que a natureza aparece
 * andam juntos. Árvores, arbustos e pedras só aparecem dentro da distância em
 * que o pedaço já está carregado, então nunca "brotam" do nada; a neblina já
 * cobre parte da cor nesse anel e engole o horizonte antes do fim do terreno.
 */
export const WORLD_ATMOSPHERE = {
  /** Quanto da cor vira neblina no alcance máximo do terreno distante. */
  HORIZON_FOG_SHARE: 0.9,
  /** Quanto da cor vira neblina a `REVEAL_HAZE_SPAN` vezes o raio da natureza. */
  REVEAL_FOG_SHARE: 0.5,
  REVEAL_HAZE_SPAN: 3,
  /** Folga para o pedaço chegar do worker antes de entrar na vista (andando). */
  REVEAL_SAFETY_M: 14,
  /** Faixa em que árvores e pedras se dissolvem ao entrar ou sair do raio. */
  REVEAL_BAND_M: 44,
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

/** Faixa de dissolução das árvores e pedras, terminando no limite seguro. */
export function treeRevealRange(revealM: number): readonly [number, number] {
  return [Math.max(0, revealM - WORLD_ATMOSPHERE.REVEAL_BAND_M), revealM];
}

/**
 * Encaixa uma faixa de dissolução dentro do limite seguro, mantendo a largura
 * (arbusto de 110–148 m num raio de 106 m vira 68–106 m).
 */
export function clampRevealRange(
  range: readonly [number, number],
  revealM: number,
): readonly [number, number] {
  const [startM, endM] = range;
  const end = Math.min(endM, revealM);
  return [Math.max(0, Math.min(startM, end - (endM - startM))), end];
}
