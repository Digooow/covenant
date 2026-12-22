import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type EarthCoordinates,
  WORLD_WEATHER,
  type WorldWeatherAlert,
  type WorldWeatherGlobal,
  type WorldWeatherQuery,
  type WorldWeatherReport,
  earthCoordinatesAt,
  getWorldMapLayout,
  globalWeatherCells,
  weatherCellFor,
  weatherNeighborCells,
} from '@covenant/shared';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import { WeatherCacheStore } from './weather-cache.store';
import { WeatherClimateResolver } from './weather-climate.resolver';
import {
  type ResolvedWeatherSample,
  WeatherSampleResolver,
} from './weather-sample.resolver';
import {
  WEATHER_ALERTS_SOURCE,
  type WeatherAlertsSource,
} from './weather-source.port';

const ALERTS_CACHE_KEY = 'alerts:nws';
const GLOBAL_KEY_PREFIX = 'global:';
/** Até onde um alerta interessa ao jogador: ~3.000 km (o horizonte cobre o mapa todo). */
const WEATHER_ALERT_REACH_KM = 3_000;
const MS_PER_SECOND = 1_000;
const EARTH_RADIUS_KM = 6_371;
const DEG = Math.PI / 180;

function greatCircleKm(a: EarthCoordinates, b: EarthCoordinates): number {
  const cos =
    Math.sin(a.latDeg * DEG) * Math.sin(b.latDeg * DEG) +
    Math.cos(a.latDeg * DEG) *
      Math.cos(b.latDeg * DEG) *
      Math.cos((b.lonDeg - a.lonDeg) * DEG);
  return EARTH_RADIUS_KM * Math.acos(Math.max(-1, Math.min(1, cos)));
}

function summarize(resolved: readonly ResolvedWeatherSample[]) {
  const head = resolved[0];
  return {
    observedAt: new Date(head?.fetchedAtMs ?? Date.now()).toISOString(),
    source: head?.real ? ('open-meteo' as const) : ('fallback' as const),
    stale: head?.stale ?? false,
  };
}

/** Clima real por ponto do mapa (MEL-62, ceu-e-clima-real.md §4). */
@Injectable()
export class WeatherService {
  private readonly fetchEnabled: boolean;

  constructor(
    private readonly samples: WeatherSampleResolver,
    private readonly climates: WeatherClimateResolver,
    private readonly cache: WeatherCacheStore,
    @Inject(WEATHER_ALERTS_SOURCE)
    private readonly alertsSource: WeatherAlertsSource,
    private readonly logger: StructuredLoggerService,
    config: ConfigService<ApiEnvConfig, true>,
  ) {
    this.fetchEnabled = config.get('WEATHER_FETCH_ENABLED', { infer: true });
  }

  async reportFor(
    query: WorldWeatherQuery,
    nowMs = Date.now(),
  ): Promise<WorldWeatherReport> {
    const layout = getWorldMapLayout(query.mapId);
    const earth = earthCoordinatesAt(layout, { x: query.x, z: query.z });
    const cell = weatherCellFor(earth);
    const [resolved, climate] = await Promise.all([
      this.samples.resolve(
        [cell, ...weatherNeighborCells(earth)],
        WORLD_WEATHER.CELL_TTL_SEC,
        nowMs,
      ),
      this.climates.resolve(cell, nowMs),
    ]);
    const [current, ...neighbors] = resolved.map((entry) => entry.sample);
    if (!current) throw new Error('Resolução de clima sem a célula do ponto.');
    return {
      cell,
      ...summarize(resolved),
      current,
      neighbors,
      alerts: [...(await this.alertsNear(earth, nowMs))],
      climate,
    };
  }

  async globalReport(nowMs = Date.now()): Promise<WorldWeatherGlobal> {
    const cells = globalWeatherCells().map((cell) => ({
      ...cell,
      id: GLOBAL_KEY_PREFIX + cell.id,
    }));
    const resolved = await this.samples.resolve(
      cells,
      WORLD_WEATHER.GLOBAL_TTL_SEC,
      nowMs,
    );
    return {
      ...summarize(resolved),
      samples: resolved.map((entry) => entry.sample),
    };
  }

  private async alertsNear(
    point: EarthCoordinates,
    nowMs: number,
  ): Promise<readonly WorldWeatherAlert[]> {
    const alerts = await this.currentAlerts(nowMs);
    return alerts.filter(
      (alert) =>
        Date.parse(alert.expiresAt) > nowMs &&
        greatCircleKm(point, alert) - alert.radiusKm <= WEATHER_ALERT_REACH_KM,
    );
  }

  private async currentAlerts(
    nowMs: number,
  ): Promise<readonly WorldWeatherAlert[]> {
    const cached =
      await this.cache.read<readonly WorldWeatherAlert[]>(ALERTS_CACHE_KEY);
    const fresh =
      cached !== null &&
      nowMs - cached.fetchedAtMs < WORLD_WEATHER.ALERT_TTL_SEC * MS_PER_SECOND;
    if (fresh || !this.fetchEnabled) return cached?.value ?? [];
    try {
      const alerts = await this.cache.once(ALERTS_CACHE_KEY, () =>
        this.alertsSource.fetchAlerts(),
      );
      await this.cache.write(ALERTS_CACHE_KEY, alerts, nowMs);
      return alerts;
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'UnknownError';
      this.logger.warn(
        `Alertas de clima indisponíveis (${reason}); servindo os últimos.`,
        WeatherService.name,
      );
      return cached?.value ?? [];
    }
  }
}
