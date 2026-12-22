import type {
  EarthCoordinates,
  WorldWeatherAlert,
  WorldWeatherSample,
} from '@covenant/shared';

/** Fonte de clima atual por ponto (MEL-62): hoje a Open-Meteo. */
export interface WeatherSamplesSource {
  /** Peso da chamada no limite grátis da fonte, para o orçamento diário. */
  readonly requestWeight: (points: number) => number;
  readonly fetchSamples: (
    points: readonly EarthCoordinates[],
  ) => Promise<readonly WorldWeatherSample[]>;
}

/** Fonte de alertas oficiais (tornado, tempestade severa): hoje a NWS. */
export interface WeatherAlertsSource {
  readonly fetchAlerts: () => Promise<readonly WorldWeatherAlert[]>;
}

export const WEATHER_SAMPLES_SOURCE = Symbol('WEATHER_SAMPLES_SOURCE');
export const WEATHER_ALERTS_SOURCE = Symbol('WEATHER_ALERTS_SOURCE');

/** Tempo máximo de uma chamada externa de clima. */
export const WEATHER_FETCH_TIMEOUT_MS = 5_000;
