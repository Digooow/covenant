import { WORLD_SYNC_LIMITS } from '../schemas/world-sync.schemas';

/**
 * Teto de voo no topo da atmosfera (MEL-70, docs/38-ceu-atmosfera-nuvens-e-agua.md §7):
 * a subida perde força no último trecho até parar no teto, sem parede seca.
 */
export const FLIGHT_CEILING = {
  /** Altitude máxima do voo (m acima do nível do mar), igual ao limite do servidor. */
  CEILING_M: WORLD_SYNC_LIMITS.WORLD_MAX_ALTITUDE_M,
  /** Faixa abaixo do teto em que a subida vai perdendo força. */
  SOFT_ZONE_M: 1_000,
} as const;

/**
 * Velocidade vertical permitida na altitude: descer é sempre livre; subir cai suave
 * (curva em S) de 100% no começo da faixa até 0 no teto.
 */
export function ceilingLimitedClimb(altitudeM: number, verticalMps: number): number {
  if (verticalMps <= 0) return verticalMps;
  const left = FLIGHT_CEILING.CEILING_M - altitudeM;
  if (left <= 0) return 0;
  const t = Math.min(1, left / FLIGHT_CEILING.SOFT_ZONE_M);
  return verticalMps * t * t * (3 - 2 * t);
}
