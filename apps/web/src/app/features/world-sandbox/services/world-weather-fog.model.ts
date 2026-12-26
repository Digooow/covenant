/**
 * Névoa e neblina do clima real (pedido do responsável, 26/12: a névoa tapava o cenário e
 * estava na hora de trabalhar névoa e neblina de verdade). A visibilidade real da região
 * (Open-Meteo) vira dois fenômenos:
 *
 * - **Neblina (nevoeiro)**, visibilidade abaixo de ~1 km (ou `?clima=fog`): densa e rente ao
 *   chão, com escala de altura curta. Quem voa por cima vê um mar branco com os morros furando;
 *   vales e beira d'água (mais baixos) ficam mais fechados que as encostas.
 * - **Névoa úmida**, de 1 a 10 km: só um véu leve. A visibilidade dos modelos de previsão é
 *   conservadora e o planeta do jogo é pequeno, então a distância é esticada para a névoa não
 *   esconder árvores, monstros e biomas ao longe.
 */
export const WEATHER_FOG = {
  /** Acima disso o tempo está limpo (sem névoa do clima). */
  CLEAR_FROM_M: 10_000,
  /** A névoa úmida some de vez entre estas visibilidades. */
  FADE_FROM_M: 6_000,
  /** Abaixo disso é neblina de verdade; acima, névoa úmida (com transição até `MIST_FROM_M`). */
  FOG_BELOW_M: 800,
  MIST_FROM_M: 2_000,
  /** Fração de luz que sobra na distância da visibilidade (2%: definição meteorológica). */
  CONTRAST: 0.02,
  /** Quanto a névoa úmida estica a visibilidade real. */
  MIST_STRETCH: 4,
  /** Escala de altura (m): neblina rente ao chão, névoa úmida mais alta. */
  FOG_SCALE_M: 150,
  MIST_SCALE_M: 450,
  /** Visibilidade mínima considerada (m). */
  MIN_VISIBILITY_M: 50,
} as const;

export type WeatherFogKind = 'clear' | 'mist' | 'fog';

export interface WeatherFogShape {
  readonly kind: WeatherFogKind;
  /** Densidade no nível do mar (1/m). */
  readonly density: number;
  /** Altura em que a densidade cai a 1/e (m). */
  readonly scaleM: number;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Névoa ou neblina para a visibilidade real (m). */
export function weatherFogFor(visibilityM: number): WeatherFogShape {
  const fog = WEATHER_FOG;
  if (!Number.isFinite(visibilityM) || visibilityM >= fog.CLEAR_FROM_M) {
    return { kind: 'clear', density: 0, scaleM: fog.MIST_SCALE_M };
  }
  const visibility = Math.max(visibilityM, fog.MIN_VISIBILITY_M);
  const mist = smoothstep(fog.FOG_BELOW_M, fog.MIST_FROM_M, visibility);
  const stretch = 1 + (fog.MIST_STRETCH - 1) * mist;
  const fade = 1 - smoothstep(fog.FADE_FROM_M, fog.CLEAR_FROM_M, visibility);
  return {
    kind: visibility < fog.FOG_BELOW_M ? 'fog' : 'mist',
    density: (-Math.log(fog.CONTRAST) / (visibility * stretch)) * fade,
    scaleM: fog.FOG_SCALE_M + (fog.MIST_SCALE_M - fog.FOG_SCALE_M) * mist,
  };
}
