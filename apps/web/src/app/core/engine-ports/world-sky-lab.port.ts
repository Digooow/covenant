import type { WorldPlanarPoint, WorldWeatherCondition } from '@covenant/shared';

/** Clima de teste: os mesmos números que o céu lê do clima real. */
export interface SkyLabWeather {
  readonly condition: WorldWeatherCondition;
  readonly cloudLow: number;
  readonly cloudMid: number;
  readonly cloudHigh: number;
  readonly precipitationMmH: number;
  readonly snowfallCmH: number;
  readonly visibilityM: number;
  readonly windSpeedMps: number;
  /** Para onde o vento sopra, em graus a partir do norte (leste = 90). */
  readonly windToDeg: number;
}

/**
 * Céu de teste do criador: vale só na tela de quem mexe (nada vai ao servidor). Cada mudança
 * cria um objeto novo, então o céu compara a referência a cada quadro e não faz mais nada.
 */
export interface SkyLabState {
  /** Diferença entre o instante do céu e o relógio de verdade; 0 é o tempo real. */
  readonly clockOffsetMs: number;
  /** Nulo segue o clima real da região. */
  readonly weather: SkyLabWeather | null;
  /** Funil de tornado de teste neste ponto do mapa. */
  readonly tornadoAt: WorldPlanarPoint | null;
  /** Congela a água rasa como num inverno longo. */
  readonly frozenWater: boolean;
}

export interface SkyLabSource {
  readonly read: () => SkyLabState;
}
