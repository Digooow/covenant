import { describe, expect, it } from 'vitest';
import {
  WorldWeatherClimateSchema,
  WorldWeatherSampleSchema,
} from '../schemas/world-weather.schemas';
import {
  WORLD_WEATHER,
  blendWeatherSamples,
  fallbackWeatherSample,
  globalWeatherCells,
  weatherCellFor,
  weatherConditionForCode,
  weatherNeighborCells,
} from './world-weather';

const JOINVILLE = { latDeg: -26.3, lonDeg: -48.85 };

describe('world-weather', () => {
  it('acha a célula fina com id estável e centro dentro dela', () => {
    const cell = weatherCellFor(JOINVILLE);
    expect(cell.id).toBe('c25_52');
    expect(Math.abs(cell.latDeg - JOINVILLE.latDeg)).toBeLessThanOrEqual(
      WORLD_WEATHER.CELL_DEG / 2,
    );
    expect(Math.abs(cell.lonDeg - JOINVILLE.lonDeg)).toBeLessThanOrEqual(
      WORLD_WEATHER.CELL_DEG / 2,
    );
  });

  it('devolve 8 vizinhas e menos no polo, dando a volta no antimeridiano', () => {
    expect(weatherNeighborCells(JOINVILLE)).toHaveLength(8);
    expect(weatherNeighborCells({ latDeg: 89.9, lonDeg: 0 })).toHaveLength(5);
    const ids = weatherNeighborCells({ latDeg: 0, lonDeg: 179.9 }).map((c) => c.id);
    expect(ids).toContain('c36_0');
  });

  it('monta a grade global de 162 pontos', () => {
    expect(globalWeatherCells()).toHaveLength(162);
  });

  it('traduz os códigos WMO', () => {
    expect(weatherConditionForCode(0)).toBe('clear');
    expect(weatherConditionForCode(45)).toBe('fog');
    expect(weatherConditionForCode(63)).toBe('rain');
    expect(weatherConditionForCode(75)).toBe('snow');
    expect(weatherConditionForCode(95)).toBe('thunderstorm');
  });

  it('gera clima de reserva válido e sem chuva', () => {
    const sample = fallbackWeatherSample(JOINVILLE, Date.parse('2026-12-21T15:00:00Z'));
    expect(WorldWeatherSampleSchema.parse(sample)).toEqual(sample);
    expect(sample.precipitationMmH).toBe(0);
    expect(['clear', 'partly', 'overcast']).toContain(sample.condition);
  });

  it('mistura as amostras e mantém a condição da mais próxima', () => {
    const near = {
      ...fallbackWeatherSample(JOINVILLE, 0),
      condition: 'rain' as const,
      cloudCover: 1,
    };
    const far = {
      ...fallbackWeatherSample({ latDeg: -30, lonDeg: -52 }, 0),
      cloudCover: 0,
      condition: 'clear' as const,
    };
    const blend = blendWeatherSamples(JOINVILLE, [near, far]);
    expect(blend?.condition).toBe('rain');
    expect(blend?.cloudCover).toBeGreaterThan(0.5);
    expect(blendWeatherSamples(JOINVILLE, [])).toBeNull();
  });

  it('valida o histórico de 30 dias da célula', () => {
    const climate = {
      rain30dMm: 182.4,
      freezingStreakDays: 0,
      days: WORLD_WEATHER.CLIMATE_PAST_DAYS,
      observedAt: '2026-12-22T01:00:00.000Z',
    };
    expect(WorldWeatherClimateSchema.parse(climate)).toEqual(climate);
    expect(() => WorldWeatherClimateSchema.parse({ ...climate, rain30dMm: -1 })).toThrow();
    expect(() => WorldWeatherClimateSchema.parse({ ...climate, extra: 1 })).toThrow();
  });
});
