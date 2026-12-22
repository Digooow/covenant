import { Injectable } from '@nestjs/common';
import {
  type EarthCoordinates,
  WORLD_WEATHER,
  type WorldWeatherClimate,
  wrapLongitude,
} from '@covenant/shared';
import { z } from 'zod';
import { fetchWeatherJson } from './weather-http.util';
import type { WeatherClimateSource } from './weather-source.port';

const OPEN_METEO_HOST = 'api.open-meteo.com';
const OPEN_METEO_URL = `https://${OPEN_METEO_HOST}/v1/forecast`;

/** Variáveis diárias do histórico (estacoes-e-duracao-real.md §2). */
export const OPEN_METEO_CLIMATE_FIELDS = [
  'precipitation_sum',
  'temperature_2m_min',
] as const;

/** Hoje vem junto, ainda incompleto, e fica de fora da soma. */
const FORECAST_DAYS = 1;
const VARIABLES_PER_WEIGHT = 10;
const DAYS_PER_WEIGHT = 14;
const FREEZING_C = 0;
const MAX_RAIN_MM = 20_000;

const dailyValues = z.array(z.number().nullable());

const OpenMeteoDailySchema = z.object({
  daily: z.object({
    time: z.array(z.string()),
    precipitation_sum: dailyValues,
    temperature_2m_min: dailyValues,
  }),
});

export function openMeteoClimateUrl(point: EarthCoordinates): string {
  const params = new URLSearchParams({
    latitude: point.latDeg.toFixed(3),
    longitude: wrapLongitude(point.lonDeg).toFixed(3),
    daily: OPEN_METEO_CLIMATE_FIELDS.join(','),
    past_days: String(WORLD_WEATHER.CLIMATE_PAST_DAYS),
    forecast_days: String(FORECAST_DAYS),
    timezone: 'GMT',
  });
  return `${OPEN_METEO_URL}?${params.toString()}`;
}

/** Dias seguidos abaixo de 0 °C, contando do dia completo mais recente para trás. */
export function freezingStreak(minimums: readonly (number | null)[]): number {
  let streak = 0;
  for (let index = minimums.length - 1; index >= 0; index -= 1) {
    const minimum = minimums[index];
    if (minimum === null || minimum === undefined || minimum >= FREEZING_C) {
      break;
    }
    streak += 1;
  }
  return streak;
}

/** Soma a chuva dos dias completos e conta a geada seguida (dia de hoje fica de fora). */
export function summarizeClimateDays(
  rain: readonly (number | null)[],
  minimums: readonly (number | null)[],
  nowMs: number,
): WorldWeatherClimate {
  const pastDays = WORLD_WEATHER.CLIMATE_PAST_DAYS;
  const pastRain = rain.slice(0, -FORECAST_DAYS).slice(-pastDays);
  const pastMinimums = minimums.slice(0, -FORECAST_DAYS).slice(-pastDays);
  const total = pastRain.reduce<number>(
    (sum, value) => sum + Math.max(0, value ?? 0),
    0,
  );
  return {
    rain30dMm: Math.min(MAX_RAIN_MM, Math.round(total * 10) / 10),
    freezingStreakDays: freezingStreak(pastMinimums),
    days: pastRain.filter((value) => value !== null).length,
    observedAt: new Date(nowMs).toISOString(),
  };
}

/** Histórico diário da Open-Meteo (mesma API grátis do clima atual, `past_days`). */
@Injectable()
export class OpenMeteoClimateSource implements WeatherClimateSource {
  readonly requestWeight =
    Math.max(1, OPEN_METEO_CLIMATE_FIELDS.length / VARIABLES_PER_WEIGHT) *
    Math.max(
      1,
      (WORLD_WEATHER.CLIMATE_PAST_DAYS + FORECAST_DAYS) / DAYS_PER_WEIGHT,
    );

  async fetchClimate(
    point: EarthCoordinates,
    nowMs: number,
  ): Promise<WorldWeatherClimate> {
    const raw = await fetchWeatherJson(
      openMeteoClimateUrl(point),
      OPEN_METEO_HOST,
      { Accept: 'application/json' },
    );
    const { daily } = OpenMeteoDailySchema.parse(raw);
    return summarizeClimateDays(
      daily.precipitation_sum,
      daily.temperature_2m_min,
      nowMs,
    );
  }
}
