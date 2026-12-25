import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WORLD_MAP_ID,
  WORLD_WEATHER,
  type WorldWeatherReport,
  fallbackWeatherSample,
  getWorldMapLayout,
  weatherCellFor,
  weatherNeighborCells,
  worldPeriod,
} from '@covenant/shared';
import { type WeatherFetch, startWorldWeatherFeed, weatherUrl } from './world-weather.client';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const JOINVILLE = { latDeg: -26.3, lonDeg: -48.85 };

function report(): WorldWeatherReport {
  const rainy = { ...fallbackWeatherSample(JOINVILLE, 0), condition: 'rain' as const };
  return {
    cell: weatherCellFor(JOINVILLE),
    observedAt: '2026-12-22T00:00:00.000Z',
    source: 'open-meteo',
    stale: false,
    current: rainy,
    neighbors: weatherNeighborCells(JOINVILLE).map((cell) => fallbackWeatherSample(cell, 0)),
    alerts: [],
    climate: {
      rain30dMm: 182.4,
      freezingStreakDays: 0,
      days: 30,
      observedAt: '2026-12-22T00:00:00.000Z',
    },
  };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('startWorldWeatherFeed', () => {
  it('monta a URL do ponto', () => {
    expect(weatherUrl(layout, { x: 1.234, z: -5 })).toBe(
      '/api/v1/world/weather?mapId=atlas&x=1.2&z=-5.0',
    );
  });

  it('busca na primeira vez, mistura e não repete dentro do intervalo', async () => {
    const fetchFn = vi.fn(() => Promise.resolve(Response.json(report())));
    const feed = startWorldWeatherFeed(layout, fetchFn);
    feed.tick({ x: 0, z: 0 }, 0);
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(feed.current()?.condition).toBe('rain');
    expect(feed.climate()?.days).toBe(30);
    expect(feed.alerts()).toEqual([]);
    feed.tick({ x: 0, z: 0 }, 20_000);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    feed.tick({ x: 0, z: 0 }, WORLD_WEATHER.CLIENT_REFRESH_MS + 10_000);
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    feed.dispose();
  });

  it('busca de novo ao mudar de célula após resposta válida', async () => {
    const fetchFn = vi.fn(() => Promise.resolve(Response.json(report())));
    const feed = startWorldWeatherFeed(layout, fetchFn);
    feed.tick({ x: 0, z: 0 }, 0);
    await flush();
    feed.tick({ x: worldPeriod(layout).x * 0.03, z: 0 }, 11_000);
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    feed.dispose();
  });

  it('ignora AbortError sem log e sem agendar backoff', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const abortError = new DOMException('aborted', 'AbortError');
    const fetchFn = vi
      .fn<WeatherFetch>()
      .mockRejectedValueOnce(abortError)
      .mockResolvedValueOnce(Response.json(report()));
    const feed = startWorldWeatherFeed(layout, fetchFn);
    feed.tick({ x: 0, z: 0 }, 0);
    await flush();
    expect(warnSpy).not.toHaveBeenCalled();
    expect(feed.current()).toBeNull();
    feed.tick({ x: 0, z: 0 }, 10_000);
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(feed.current()?.condition).toBe('rain');
    feed.dispose();
  });

  it('aplica backoff curto exponencial em erro de rede, HTTP 500 e payload inválido', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetchFn = vi
      .fn<WeatherFetch>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response('fail', { status: 500 }))
      .mockResolvedValueOnce(Response.json({ errado: true }))
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(Response.json(report()));
    const feed = startWorldWeatherFeed(layout, fetchFn);

    // 1ª tentativa (t=0) -> falha de rede -> backoff 15s (next=15_000)
    feed.tick({ x: 0, z: 0 }, 0);
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith('[WorldWeather] Falha ao buscar clima.', {
      reason: 'network_error',
    });

    // Não repete antes de 15s
    feed.tick({ x: 0, z: 0 }, 10_000);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    // 2ª tentativa (t=20_000) -> HTTP 500 -> backoff 30s (next=50_000)
    feed.tick({ x: 0, z: 0 }, 20_000);
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(warnSpy).toHaveBeenCalledWith('[WorldWeather] Falha ao buscar clima.', {
      reason: 'http_500',
    });

    // Não repete antes de 50s
    feed.tick({ x: 0, z: 0 }, 40_000);
    expect(fetchFn).toHaveBeenCalledTimes(2);

    // 3ª tentativa (t=50_000) -> payload inválido -> backoff 60s (next=110_000)
    feed.tick({ x: 0, z: 0 }, 50_000);
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(warnSpy).toHaveBeenCalledWith('[WorldWeather] Falha ao buscar clima.', {
      reason: 'invalid_payload',
    });

    // Não repete antes de 110s
    feed.tick({ x: 0, z: 0 }, 100_000);
    expect(fetchFn).toHaveBeenCalledTimes(3);

    // 4ª tentativa (t=110_000) -> falha -> backoff 120s (next=230_000)
    feed.tick({ x: 0, z: 0 }, 110_000);
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(4);

    // Não repete antes de 230s
    feed.tick({ x: 0, z: 0 }, 220_000);
    expect(fetchFn).toHaveBeenCalledTimes(4);

    // 5ª tentativa (t=230_000) -> sucesso antes dos 5 min, e reseta backoff
    feed.tick({ x: 0, z: 0 }, 230_000);
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(5);
    expect(feed.current()?.condition).toBe('rain');

    // Após sucesso volta ao intervalo de 5 min (CLIENT_REFRESH_MS)
    feed.tick({ x: 0, z: 0 }, 230_000 + 60_000);
    expect(fetchFn).toHaveBeenCalledTimes(5);
    feed.tick({ x: 0, z: 0 }, 230_000 + WORLD_WEATHER.CLIENT_REFRESH_MS);
    await flush();
    expect(fetchFn).toHaveBeenCalledTimes(6);
    feed.dispose();
  });

  it('dispose aborta requisição em voo e suprime resposta tardia', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let capturedSignal: AbortSignal | undefined;
    let resolveLate: ((value: Response) => void) | undefined;
    const fetchFn = vi.fn((_url: string, init: RequestInit) => {
      capturedSignal = init.signal ?? undefined;
      return new Promise<Response>((resolve) => {
        resolveLate = resolve;
      });
    });
    const feed = startWorldWeatherFeed(layout, fetchFn);
    feed.tick({ x: 0, z: 0 }, 0);
    expect(capturedSignal?.aborted).toBe(false);

    feed.dispose();
    expect(capturedSignal?.aborted).toBe(true);

    resolveLate?.(Response.json(report()));
    await flush();
    expect(feed.current()).toBeNull();
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
