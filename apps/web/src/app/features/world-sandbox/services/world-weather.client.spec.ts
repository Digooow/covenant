import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WORLD_MAP_ID,
  type WorldWeatherReport,
  fallbackWeatherSample,
  getWorldMapLayout,
  weatherCellFor,
  weatherNeighborCells,
  worldPeriod,
} from '@covenant/shared';
import { startWorldWeatherFeed, weatherUrl } from './world-weather.client';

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
    feed.tick({ x: 0, z: 0 }, 20_000);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    feed.tick({ x: 0, z: 0 }, 6 * 60_000);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    feed.dispose();
  });

  it('busca de novo ao mudar de célula e ignora resposta inválida', async () => {
    const fetchFn = vi.fn(() => Promise.resolve(Response.json({ errado: true })));
    const feed = startWorldWeatherFeed(layout, fetchFn);
    feed.tick({ x: 0, z: 0 }, 0);
    await flush();
    feed.tick({ x: worldPeriod(layout).x * 0.03, z: 0 }, 11_000);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(feed.current()).toBeNull();
    expect(feed.alerts()).toEqual([]);
    expect(feed.climate()).toBeNull();
    feed.dispose();
  });

  it('sobrevive a erro de rede', async () => {
    const fetchFn = vi.fn(() => Promise.reject(new Error('offline')));
    const feed = startWorldWeatherFeed(layout, fetchFn);
    feed.tick({ x: 0, z: 0 }, 0);
    await flush();
    expect(feed.current()).toBeNull();
    feed.dispose();
  });
});
