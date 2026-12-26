import { WORLD_WEATHER } from '@covenant/shared';
import * as safeHttp from '../../common/http/safe-outbound-http';
import {
  OpenMeteoClimateSource,
  freezingStreak,
  openMeteoClimateUrl,
  summarizeClimateDays,
} from './open-meteo.climate-source';
import { WeatherClimateResolver } from './weather-climate.resolver';
import {
  climateSource,
  memoryCache,
  weatherConfig,
  weatherLogger,
} from '../../testing/weather-test.helpers';

const NOW = Date.parse('2026-12-22T01:00:00Z');
const HOUR_MS = 3_600_000;
const CELL = { id: 'c25_52', latDeg: -26.25, lonDeg: -48.75 };
const PAST_DAYS = WORLD_WEATHER.CLIMATE_PAST_DAYS;

function days(count: number, value: number | null): (number | null)[] {
  return Array.from({ length: count }, () => value);
}

function resolver(
  options: { fail?: boolean; budgetOk?: boolean; fetch?: boolean } = {},
) {
  const cache = memoryCache(options.budgetOk ?? true);
  const source = climateSource(options.fail);
  const config = weatherConfig({
    WEATHER_FETCH_ENABLED: options.fetch ?? true,
  });
  return {
    cache,
    source,
    climates: new WeatherClimateResolver(
      source,
      cache,
      weatherLogger(),
      config,
    ),
  };
}

describe('Histórico de clima para as estações reais', () => {
  afterEach(() => jest.restoreAllMocks());

  it('pede 30 dias passados e hoje, e pesa como 2,2 chamadas', () => {
    const url = new URL(openMeteoClimateUrl({ latDeg: -26.3, lonDeg: 311.15 }));
    expect(url.host).toBe('api.open-meteo.com');
    expect(url.searchParams.get('past_days')).toBe(String(PAST_DAYS));
    expect(url.searchParams.get('forecast_days')).toBe('1');
    expect(url.searchParams.get('daily')).toBe(
      'precipitation_sum,temperature_2m_min',
    );
    expect(url.searchParams.get('longitude')).toBe('-48.850');
    expect(new OpenMeteoClimateSource().requestWeight).toBeCloseTo(31 / 14, 9);
  });

  it('soma só os dias completos e deixa hoje de fora', () => {
    const rain = [...days(PAST_DAYS, 6), 50];
    const minimums = [...days(PAST_DAYS, 12), -5];
    const climate = summarizeClimateDays(rain, minimums, NOW);
    expect(climate.rain30dMm).toBe(180);
    expect(climate.freezingStreakDays).toBe(0);
    expect(climate.days).toBe(PAST_DAYS);
    expect(climate.observedAt).toBe('2026-12-22T01:00:00.000Z');
  });

  it('conta a geada seguida a partir do dia mais recente', () => {
    expect(freezingStreak([3, -1, -2, -4])).toBe(3);
    expect(freezingStreak([-3, -2, 0])).toBe(0);
    expect(freezingStreak([-3, null, -1])).toBe(1);
    const rain = [...days(PAST_DAYS - 1, null), 2, 0];
    expect(
      summarizeClimateDays(rain, days(PAST_DAYS + 1, -3), NOW),
    ).toMatchObject({
      rain30dMm: 2,
      freezingStreakDays: PAST_DAYS,
      days: 1,
    });
  });

  it('busca e valida a resposta diária da Open-Meteo', async () => {
    jest
      .spyOn(safeHttp, 'assertSafeOutboundUrl')
      .mockResolvedValue(new URL('https://api.open-meteo.com/v1/forecast'));
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        daily: {
          time: days(PAST_DAYS + 1, 0).map((_, i) => `2026-11-${i}`),
          precipitation_sum: [...days(PAST_DAYS, 1), 9],
          temperature_2m_min: days(PAST_DAYS + 1, 15),
        },
      }),
    );
    const climate = await new OpenMeteoClimateSource().fetchClimate(CELL, NOW);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(climate.rain30dMm).toBe(PAST_DAYS);
  });

  it('busca uma vez e serve do cache por 6 horas', async () => {
    const { climates, source, cache } = resolver();
    expect((await climates.resolve(CELL, NOW))?.rain30dMm).toBeCloseTo(
      182.4,
      9,
    );
    await climates.resolve(CELL, NOW + 5 * HOUR_MS);
    expect(source.fetchClimate).toHaveBeenCalledTimes(1);
    expect(cache.entries.has('climate:c25_52')).toBe(true);
    await climates.resolve(CELL, NOW + 7 * HOUR_MS);
    expect(source.fetchClimate).toHaveBeenCalledTimes(2);
  });

  it('sem fonte, sem orçamento ou com busca desligada: dado velho ou nulo', async () => {
    const offline = resolver({ fail: true });
    expect(await offline.climates.resolve(CELL, NOW)).toBeNull();
    const broke = resolver({ budgetOk: false });
    expect(await broke.climates.resolve(CELL, NOW)).toBeNull();
    expect(broke.source.fetchClimate).not.toHaveBeenCalled();
    const off = resolver({ fetch: false });
    expect(await off.climates.resolve(CELL, NOW)).toBeNull();

    const stale = resolver({ fail: true });
    await stale.cache.write(
      'climate:c25_52',
      { rain30dMm: 40 },
      NOW - 10 * HOUR_MS,
    );
    expect((await stale.climates.resolve(CELL, NOW))?.rain30dMm).toBe(40);
  });
});
