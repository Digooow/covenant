import type { ConfigService } from '@nestjs/config';
import {
  type EarthCoordinates,
  type WorldWeatherSample,
  fallbackWeatherSample,
} from '@covenant/shared';
import type {
  WeatherCacheEntry,
  WeatherCacheStore,
} from '../modules/weather/weather-cache.store';
import type { WeatherClimateSource } from '../modules/weather/weather-source.port';
import type { StructuredLoggerService } from '../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../config/env.schema';

export function weatherConfig(
  overrides: Partial<Record<keyof ApiEnvConfig, unknown>> = {},
): ConfigService<ApiEnvConfig, true> {
  const values: Readonly<Record<string, unknown>> = {
    WEATHER_FETCH_ENABLED: true,
    WEATHER_CONTACT: '',
    ...overrides,
  };
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService<ApiEnvConfig, true>;
}

export function weatherLogger(): jest.Mocked<
  Pick<StructuredLoggerService, 'warn'>
> &
  StructuredLoggerService {
  return { warn: jest.fn() } as unknown as jest.Mocked<
    Pick<StructuredLoggerService, 'warn'>
  > &
    StructuredLoggerService;
}

/** Amostra "real" de teste: chuva com nuvem cheia no ponto. */
export function rainySample(point: EarthCoordinates): WorldWeatherSample {
  return {
    ...fallbackWeatherSample(point, 0),
    condition: 'rain',
    weatherCode: 63,
    cloudCover: 1,
    precipitationMmH: 4,
  };
}

/** Cache em memória com as mesmas operações do `WeatherCacheStore`. */
export function memoryCache(budgetOk = true) {
  const entries = new Map<string, WeatherCacheEntry<unknown>>();
  const cache = {
    entries,
    read: jest.fn((key: string) => Promise.resolve(entries.get(key) ?? null)),
    write: jest.fn((key: string, value: unknown, at: number) => {
      entries.set(key, { fetchedAtMs: at, value });
      return Promise.resolve();
    }),
    spendBudget: jest.fn(() => Promise.resolve(budgetOk)),
    once: jest.fn((_key: string, load: () => Promise<unknown>) => load()),
  };
  return cache as typeof cache & WeatherCacheStore;
}

/** Histórico de teste: 182,4 mm em 30 dias, sem geada. */
export function climateSource(
  fail = false,
): WeatherClimateSource & { fetchClimate: jest.Mock } {
  return {
    requestWeight: 2.3,
    fetchClimate: jest.fn((_point: EarthCoordinates, nowMs: number) =>
      fail
        ? Promise.reject(new Error('offline'))
        : Promise.resolve({
            rain30dMm: 182.4,
            freezingStreakDays: 0,
            days: 30,
            observedAt: new Date(nowMs).toISOString(),
          }),
    ),
  };
}
