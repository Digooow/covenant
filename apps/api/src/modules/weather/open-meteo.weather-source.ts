import { Injectable } from '@nestjs/common';
import {
  type EarthCoordinates,
  type WorldWeatherSample,
  weatherConditionForCode,
  wrapLongitude,
} from '@covenant/shared';
import { z } from 'zod';
import { fetchWeatherJson } from './weather-http.util';
import type { WeatherSamplesSource } from './weather-source.port';

const OPEN_METEO_HOST = 'api.open-meteo.com';
const OPEN_METEO_URL = `https://${OPEN_METEO_HOST}/v1/forecast`;

/** Variáveis da condição atual pedidas à Open-Meteo (12 = peso 1,2 por ponto). */
export const OPEN_METEO_CURRENT_FIELDS = [
  'temperature_2m',
  'weather_code',
  'cloud_cover',
  'cloud_cover_low',
  'cloud_cover_mid',
  'cloud_cover_high',
  'precipitation',
  'snowfall',
  'wind_speed_10m',
  'wind_direction_10m',
  'wind_gusts_10m',
  'visibility',
] as const;

const VARIABLES_PER_WEIGHT = 10;
const PERCENT = 100;
const SECONDS_PER_HOUR = 3_600;
const DEFAULT_INTERVAL_SEC = 900;
const DEFAULT_VISIBILITY_M = 24_000;
const MAX_VISIBILITY_M = 200_000;

const optionalNumber = z.number().nullable().optional();

const OpenMeteoLocationSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  current: z.object({
    interval: z.number().positive().optional(),
    temperature_2m: optionalNumber,
    weather_code: optionalNumber,
    cloud_cover: optionalNumber,
    cloud_cover_low: optionalNumber,
    cloud_cover_mid: optionalNumber,
    cloud_cover_high: optionalNumber,
    precipitation: optionalNumber,
    snowfall: optionalNumber,
    wind_speed_10m: optionalNumber,
    wind_direction_10m: optionalNumber,
    wind_gusts_10m: optionalNumber,
    visibility: optionalNumber,
  }),
});

type OpenMeteoLocation = z.infer<typeof OpenMeteoLocationSchema>;

const OpenMeteoResponseSchema = z.union([
  z.array(OpenMeteoLocationSchema),
  OpenMeteoLocationSchema.transform((location) => [location]),
]);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function share(percent: number | null | undefined): number {
  return clamp((percent ?? 0) / PERCENT, 0, 1);
}

/** Converte uma localização da resposta na amostra do jogo, no ponto pedido. */
export function toWeatherSample(
  location: OpenMeteoLocation,
  point: EarthCoordinates,
): WorldWeatherSample {
  const current = location.current;
  const perHour = SECONDS_PER_HOUR / (current.interval ?? DEFAULT_INTERVAL_SEC);
  const code = clamp(Math.round(current.weather_code ?? 0), 0, 99);
  const wind = clamp(current.wind_speed_10m ?? 0, 0, 150);
  return {
    latDeg: clamp(point.latDeg, -90, 90),
    lonDeg: wrapLongitude(point.lonDeg),
    condition: weatherConditionForCode(code),
    weatherCode: code,
    cloudCover: share(current.cloud_cover),
    cloudLow: share(current.cloud_cover_low),
    cloudMid: share(current.cloud_cover_mid),
    cloudHigh: share(current.cloud_cover_high),
    precipitationMmH: clamp((current.precipitation ?? 0) * perHour, 0, 500),
    snowfallCmH: clamp((current.snowfall ?? 0) * perHour, 0, 100),
    temperatureC: clamp(current.temperature_2m ?? 15, -100, 70),
    windSpeedMps: wind,
    windGustMps: clamp(current.wind_gusts_10m ?? wind, 0, 200),
    windFromDeg: clamp(current.wind_direction_10m ?? 0, 0, 360),
    visibilityM: clamp(
      current.visibility ?? DEFAULT_VISIBILITY_M,
      0,
      MAX_VISIBILITY_M,
    ),
  };
}

export function openMeteoUrl(points: readonly EarthCoordinates[]): string {
  const params = new URLSearchParams({
    latitude: points.map((p) => p.latDeg.toFixed(3)).join(','),
    longitude: points.map((p) => wrapLongitude(p.lonDeg).toFixed(3)).join(','),
    current: OPEN_METEO_CURRENT_FIELDS.join(','),
    wind_speed_unit: 'ms',
    timezone: 'GMT',
  });
  return `${OPEN_METEO_URL}?${params.toString()}`;
}

@Injectable()
export class OpenMeteoWeatherSource implements WeatherSamplesSource {
  readonly requestWeight = (points: number): number =>
    points *
    Math.max(1, OPEN_METEO_CURRENT_FIELDS.length / VARIABLES_PER_WEIGHT);

  async fetchSamples(
    points: readonly EarthCoordinates[],
  ): Promise<readonly WorldWeatherSample[]> {
    if (points.length === 0) return [];
    const raw = await fetchWeatherJson(openMeteoUrl(points), OPEN_METEO_HOST, {
      Accept: 'application/json',
    });
    const locations = OpenMeteoResponseSchema.parse(raw);
    if (locations.length !== points.length) {
      throw new Error(
        `Open-Meteo devolveu ${locations.length} pontos para ${points.length} pedidos.`,
      );
    }
    return locations.map((location, index) =>
      toWeatherSample(
        location,
        points[index] ?? {
          latDeg: location.latitude,
          lonDeg: location.longitude,
        },
      ),
    );
  }
}
