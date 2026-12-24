import type { WorldWeatherClimate } from '@covenant/shared';

/**
 * Gelo na água no inverno (MEL-72, doc 38 §9.3). Lago e beira de mar congelam pelos dias
 * seguidos abaixo de zero da célula (`freezingStreakDays`, clima real dos últimos 30 dias),
 * não pela temperatura de um instante: um dia frio não cobre o lago de gelo. A água rasa
 * congela primeiro e o gelo avança para o fundo conforme o frio dura.
 */
export const WATER_ICE = {
  /** Dias seguidos abaixo de zero para o gelo começar e para ficar cheio. */
  START_DAYS: 2,
  FULL_DAYS: 12,
  /** Acima disso (°C) o gelo derrete, mesmo com o histórico frio. */
  THAW_FROM_C: 1,
  THAW_TO_C: 6,
  /** Sem histórico: só o frio forte de agora dá um pouco de gelo, até esta parte. */
  FALLBACK_COLD_C: -4,
  FALLBACK_HARD_C: -16,
  FALLBACK_MAX: 0.5,
  /** Até que profundidade (m) a água congela com o gelo cheio. */
  MAX_DEPTH_M: 12,
} as const;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Quanto da água rasa está coberta de gelo agora (0 a 1). */
export function waterIceShare(
  climate: WorldWeatherClimate | null,
  temperatureC: number | null,
): number {
  const thaw =
    temperatureC === null
      ? 1
      : 1 - smoothstep(WATER_ICE.THAW_FROM_C, WATER_ICE.THAW_TO_C, temperatureC);
  if (climate) {
    return smoothstep(WATER_ICE.START_DAYS, WATER_ICE.FULL_DAYS, climate.freezingStreakDays) * thaw;
  }
  if (temperatureC === null) return 0;
  return (
    smoothstep(-WATER_ICE.FALLBACK_COLD_C, -WATER_ICE.FALLBACK_HARD_C, -temperatureC) *
    WATER_ICE.FALLBACK_MAX
  );
}
