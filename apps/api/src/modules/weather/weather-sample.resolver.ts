import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type WorldWeatherCell,
  type WorldWeatherSample,
  fallbackWeatherSample,
} from '@covenant/shared';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import {
  type WeatherCacheEntry,
  WeatherCacheStore,
} from './weather-cache.store';
import {
  WEATHER_SAMPLES_SOURCE,
  type WeatherSamplesSource,
} from './weather-source.port';

const MS_PER_SECOND = 1_000;

/** Amostra resolvida de uma célula: real (fresca ou velha) ou de reserva. */
export interface ResolvedWeatherSample {
  readonly sample: WorldWeatherSample;
  readonly real: boolean;
  readonly stale: boolean;
  readonly fetchedAtMs: number;
}

interface CellLookup {
  readonly cell: WorldWeatherCell;
  readonly cached: WeatherCacheEntry<WorldWeatherSample> | null;
}

/**
 * Resolve o clima de uma lista de células (ceu-e-clima-real.md §4.3 e §4.4): cache fresco,
 * senão busca só as que faltam numa chamada (se o orçamento deixar), senão dado velho de até
 * 24 h, senão clima de reserva.
 */
@Injectable()
export class WeatherSampleResolver {
  private readonly fetchEnabled: boolean;

  constructor(
    @Inject(WEATHER_SAMPLES_SOURCE)
    private readonly source: WeatherSamplesSource,
    private readonly cache: WeatherCacheStore,
    private readonly logger: StructuredLoggerService,
    config: ConfigService<ApiEnvConfig, true>,
  ) {
    this.fetchEnabled = config.get('WEATHER_FETCH_ENABLED', { infer: true });
  }

  async resolve(
    cells: readonly WorldWeatherCell[],
    ttlSec: number,
    nowMs = Date.now(),
  ): Promise<readonly ResolvedWeatherSample[]> {
    const lookups: CellLookup[] = await Promise.all(
      cells.map(async (cell) => ({
        cell,
        cached: await this.cache.read<WorldWeatherSample>(cell.id),
      })),
    );
    const isFresh = (entry: WeatherCacheEntry<WorldWeatherSample> | null) =>
      entry !== null && nowMs - entry.fetchedAtMs < ttlSec * MS_PER_SECOND;
    const missing = lookups
      .filter((l) => !isFresh(l.cached))
      .map((l) => l.cell);
    const fetched = await this.fetchMissing(missing, nowMs);
    return lookups.map(({ cell, cached }) => {
      const fresh = fetched.get(cell.id);
      if (fresh) {
        return { sample: fresh, real: true, stale: false, fetchedAtMs: nowMs };
      }
      if (cached) {
        return {
          sample: cached.value,
          real: true,
          stale: !isFresh(cached),
          fetchedAtMs: cached.fetchedAtMs,
        };
      }
      return {
        sample: fallbackWeatherSample(cell, nowMs),
        real: false,
        stale: false,
        fetchedAtMs: nowMs,
      };
    });
  }

  private async fetchMissing(
    missing: readonly WorldWeatherCell[],
    nowMs: number,
  ): Promise<ReadonlyMap<string, WorldWeatherSample>> {
    const empty = new Map<string, WorldWeatherSample>();
    if (!this.fetchEnabled || missing.length === 0) return empty;
    const allowed = await this.cache.spendBudget(
      this.source.requestWeight(missing.length),
      nowMs,
    );
    if (!allowed) return empty;
    const key = missing.map((cell) => cell.id).join(',');
    try {
      const samples = await this.cache.once(key, () =>
        this.source.fetchSamples(missing),
      );
      const result = new Map<string, WorldWeatherSample>();
      await Promise.all(
        missing.map(async (cell, index) => {
          const sample = samples[index];
          if (!sample) return;
          result.set(cell.id, sample);
          await this.cache.write(cell.id, sample, nowMs);
        }),
      );
      return result;
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'UnknownError';
      this.logger.warn(
        `Fonte de clima indisponível (${reason}); servindo cache ou reserva.`,
        WeatherSampleResolver.name,
      );
      return empty;
    }
  }
}
