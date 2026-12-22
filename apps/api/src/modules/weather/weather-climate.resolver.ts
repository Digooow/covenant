import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  WORLD_WEATHER,
  type WorldWeatherCell,
  type WorldWeatherClimate,
} from '@covenant/shared';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import { WeatherCacheStore } from './weather-cache.store';
import {
  WEATHER_CLIMATE_SOURCE,
  type WeatherClimateSource,
} from './weather-source.port';

const CLIMATE_KEY_PREFIX = 'climate:';
const MS_PER_SECOND = 1_000;

/**
 * Chuva e frio dos últimos 30 dias da célula (estacoes-e-duracao-real.md §2): cache de 6 h,
 * busca na fonte se o orçamento deixar, dado velho de até 24 h, senão nulo (vale o calendário).
 */
@Injectable()
export class WeatherClimateResolver {
  private readonly fetchEnabled: boolean;

  constructor(
    @Inject(WEATHER_CLIMATE_SOURCE)
    private readonly source: WeatherClimateSource,
    private readonly cache: WeatherCacheStore,
    private readonly logger: StructuredLoggerService,
    config: ConfigService<ApiEnvConfig, true>,
  ) {
    this.fetchEnabled = config.get('WEATHER_FETCH_ENABLED', { infer: true });
  }

  async resolve(
    cell: WorldWeatherCell,
    nowMs = Date.now(),
  ): Promise<WorldWeatherClimate | null> {
    const key = CLIMATE_KEY_PREFIX + cell.id;
    const cached = await this.cache.read<WorldWeatherClimate>(key);
    const fresh =
      cached !== null &&
      nowMs - cached.fetchedAtMs <
        WORLD_WEATHER.CLIMATE_TTL_SEC * MS_PER_SECOND;
    if (fresh || !this.fetchEnabled) return cached?.value ?? null;
    if (!(await this.cache.spendBudget(this.source.requestWeight, nowMs))) {
      return cached?.value ?? null;
    }
    try {
      const climate = await this.cache.once(key, () =>
        this.source.fetchClimate(cell, nowMs),
      );
      await this.cache.write(key, climate, nowMs);
      return climate;
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'UnknownError';
      this.logger.warn(
        `Histórico de clima indisponível (${reason}); estação pelo calendário.`,
        WeatherClimateResolver.name,
      );
      return cached?.value ?? null;
    }
  }
}
