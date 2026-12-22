import type { ConfigService } from '@nestjs/config';
import {
  type EarthCoordinates,
  type WorldWeatherSample,
  fallbackWeatherSample,
} from '@covenant/shared';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../../config/env.schema';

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
