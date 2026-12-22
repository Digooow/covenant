import type {
  EarthCoordinates,
  WorldWeatherAlert,
  WorldWeatherClimate,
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

/** Fonte da chuva e do frio dos últimos 30 dias por ponto, para as estações reais. */
export interface WeatherClimateSource {
  /** Peso de uma chamada (um ponto) no limite grátis da fonte. */
  readonly requestWeight: number;
  readonly fetchClimate: (
    point: EarthCoordinates,
    nowMs: number,
  ) => Promise<WorldWeatherClimate>;
}

export const WEATHER_SAMPLES_SOURCE = Symbol('WEATHER_SAMPLES_SOURCE');
export const WEATHER_ALERTS_SOURCE = Symbol('WEATHER_ALERTS_SOURCE');
export const WEATHER_CLIMATE_SOURCE = Symbol('WEATHER_CLIMATE_SOURCE');

/** Tempo máximo de uma chamada externa de clima. */
export const WEATHER_FETCH_TIMEOUT_MS = 5_000;
