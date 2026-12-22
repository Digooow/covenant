import {
  type EarthCoordinates,
  WORLD_WEATHER,
  WorldWeatherGlobalSchema,
  WorldWeatherReportSchema,
} from '@covenant/shared';
import type {
  WeatherCacheEntry,
  WeatherCacheStore,
} from './weather-cache.store';
import { WeatherSampleResolver } from './weather-sample.resolver';
import type {
  WeatherAlertsSource,
  WeatherSamplesSource,
} from './weather-source.port';
import { WeatherController } from './weather.controller';
import { WeatherService } from './weather.service';
import {
  rainySample,
  weatherConfig,
  weatherLogger,
} from './weather-test.helpers';

const NOW = Date.parse('2026-12-22T00:00:00Z');
const PLAZA = { mapId: 'atlas' as const, x: 0, z: 0 };

function memoryCache(budgetOk = true) {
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

function pointsOfCall(mock: jest.Mock, index = 0): readonly unknown[] {
  const calls = mock.mock.calls as unknown[][];
  return (calls[index]?.[0] as readonly unknown[] | undefined) ?? [];
}

function samplesSource(fail = false): WeatherSamplesSource & {
  fetchSamples: jest.Mock;
} {
  return {
    requestWeight: (n: number) => n * 1.2,
    fetchSamples: jest.fn((points: readonly EarthCoordinates[]) =>
      fail
        ? Promise.reject(new Error('offline'))
        : Promise.resolve(points.map(rainySample)),
    ),
  };
}

function alertsSource(): WeatherAlertsSource & { fetchAlerts: jest.Mock } {
  return {
    fetchAlerts: jest.fn(() =>
      Promise.resolve([
        {
          kind: 'tornado' as const,
          latDeg: -27,
          lonDeg: -49,
          radiusKm: 20,
          expiresAt: '2026-12-22T01:00:00.000Z',
          headline: 'teste',
        },
        {
          kind: 'tornado' as const,
          latDeg: 35.5,
          lonDeg: -97.5,
          radiusKm: 20,
          expiresAt: '2026-12-22T01:00:00.000Z',
          headline: 'longe',
        },
      ]),
    ),
  };
}

function build(
  options: { fail?: boolean; budgetOk?: boolean; fetch?: boolean } = {},
) {
  const cache = memoryCache(options.budgetOk ?? true);
  const source = samplesSource(options.fail);
  const alerts = alertsSource();
  const config = weatherConfig({
    WEATHER_FETCH_ENABLED: options.fetch ?? true,
  });
  const resolver = new WeatherSampleResolver(
    source,
    cache,
    weatherLogger(),
    config,
  );
  const service = new WeatherService(
    resolver,
    cache,
    alerts,
    weatherLogger(),
    config,
  );
  return { cache, source, alerts, service };
}

describe('WeatherService', () => {
  it('busca a célula da praça e as 8 vizinhas numa chamada só', async () => {
    const { service, source } = build();
    const report = await service.reportFor(PLAZA, NOW);
    expect(WorldWeatherReportSchema.parse(report)).toEqual(report);
    expect(report.cell.id).toBe('c25_52');
    expect(report.source).toBe('open-meteo');
    expect(report.current.condition).toBe('rain');
    expect(report.neighbors).toHaveLength(8);
    expect(source.fetchSamples).toHaveBeenCalledTimes(1);
    expect(pointsOfCall(source.fetchSamples)).toHaveLength(9);
  });

  it('entrega só os alertas perto do ponto', async () => {
    const { service } = build();
    const report = await service.reportFor(PLAZA, NOW);
    expect(report.alerts.map((a) => a.headline)).toEqual(['teste']);
  });

  it('usa o cache fresco sem chamar a fonte de novo', async () => {
    const { service, source } = build();
    await service.reportFor(PLAZA, NOW);
    await service.reportFor(PLAZA, NOW + 60_000);
    expect(source.fetchSamples).toHaveBeenCalledTimes(1);
  });

  it('serve dado velho marcado quando a fonte cai depois da validade', async () => {
    const { service, source, cache } = build();
    await service.reportFor(PLAZA, NOW);
    source.fetchSamples.mockRejectedValue(new Error('offline'));
    const later = NOW + (WORLD_WEATHER.CELL_TTL_SEC + 60) * 1_000;
    const report = await service.reportFor(PLAZA, later);
    expect(report.stale).toBe(true);
    expect(report.source).toBe('open-meteo');
    expect(cache.write).toHaveBeenCalled();
  });

  it('cai no clima de reserva sem internet e sem cache', async () => {
    const { service } = build({ fail: true });
    const report = await service.reportFor(PLAZA, NOW);
    expect(report.source).toBe('fallback');
    expect(report.current.precipitationMmH).toBe(0);
  });

  it('não chama a fonte com o orçamento estourado nem com a busca desligada', async () => {
    for (const options of [{ budgetOk: false }, { fetch: false }]) {
      const { service, source } = build(options);
      const report = await service.reportFor(PLAZA, NOW);
      expect(source.fetchSamples).not.toHaveBeenCalled();
      expect(report.source).toBe('fallback');
    }
  });

  it('monta a grade global de 162 pontos', async () => {
    const { service, source } = build();
    const report = await service.globalReport(NOW);
    expect(WorldWeatherGlobalSchema.parse(report).samples).toHaveLength(162);
    expect(pointsOfCall(source.fetchSamples)).toHaveLength(162);
  });

  it('o controller só repassa ao serviço', async () => {
    const { service } = build();
    const controller = new WeatherController(service);
    const report = await controller.report(PLAZA);
    expect(report.cell.id).toBe('c25_52');
    const global = await controller.global();
    expect(global.samples).toHaveLength(162);
  });

  it('mantém os alertas antigos quando a NWS falha', async () => {
    const { service, alerts } = build();
    await service.reportFor(PLAZA, NOW);
    alerts.fetchAlerts.mockRejectedValue(new Error('down'));
    const later = NOW + (WORLD_WEATHER.ALERT_TTL_SEC + 10) * 1_000;
    const report = await service.reportFor(PLAZA, later);
    expect(report.alerts).toHaveLength(1);
  });
});
