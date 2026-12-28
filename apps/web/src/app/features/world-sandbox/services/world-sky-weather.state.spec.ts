import { describe, expect, it } from 'vitest';
import { type BlendedWeather, fallbackWeatherSample } from '@covenant/shared';
import { skyLabPreset } from './world-sky-lab.model';
import { createSkyWeatherState, lightningStrikes } from './world-sky-weather.state';

function blend(overrides: Partial<BlendedWeather> = {}): BlendedWeather {
  const base = fallbackWeatherSample({ latDeg: -26.3, lonDeg: -48.85 }, 0);
  return {
    ...base,
    windToX: 1,
    windToZ: 0,
    condition: 'rain',
    cloudLow: 1,
    cloudMid: 1,
    precipitationMmH: 5,
    ...overrides,
  };
}

describe('createSkyWeatherState', () => {
  it('começa parcialmente nublado e sem vento real', () => {
    const target = createSkyWeatherState().step(null, 0.016, 0);
    expect(target.condition).toBe('partly');
    expect(target.wind).toBeNull();
    expect(target.cloudLow).toBeCloseTo(0.25, 6);
  });

  it('vai ao clima real com transição de ~20 s', () => {
    const state = createSkyWeatherState();
    const first = state.step(blend(), 1, 0);
    expect(first.cloudLow).toBeGreaterThan(0.25);
    expect(first.cloudLow).toBeLessThan(0.5);
    let last = first;
    for (let s = 1; s <= 40; s += 1) last = state.step(blend(), 1, s * 1000);
    expect(last.cloudLow).toBeGreaterThan(0.99);
    expect(last.condition).toBe('rain');
    expect(last.wind?.dirX).toBeCloseTo(1, 6);
    expect(last.wind?.speedMps).toBeGreaterThan(3);
  });

  it('põe o clima de teste em ~2 s, no lugar do clima real', () => {
    const state = createSkyWeatherState();
    state.step(blend(), 1, 0);
    state.force({ ...skyLabPreset('snow'), windSpeedMps: 10, windToDeg: 180 });
    let last = state.step(blend(), 0.25, 0);
    for (let s = 1; s <= 8; s += 1) last = state.step(blend(), 0.25, s * 250);
    expect(last.condition).toBe('snow');
    expect(last.snowfallCmH).toBeGreaterThan(1.1);
    expect(last.wind?.dirZ).toBeCloseTo(-1, 1);
    expect(last.wind?.speedMps).toBeGreaterThan(9);
  });

  it('volta ao clima real, ou ao padrão quando o real ainda não chegou', () => {
    const state = createSkyWeatherState();
    state.force(skyLabPreset('thunderstorm'));
    for (let s = 0; s < 12; s += 1) state.step(null, 0.25, s * 250);
    state.force(null);
    let last = state.step(null, 0.25, 3_000);
    for (let s = 0; s < 12; s += 1) last = state.step(null, 0.25, 3_250 + s * 250);
    expect(last.condition).toBe('partly');
    expect(last.precipitationMmH).toBeLessThan(0.1);
    expect(last.wind).toBeNull();
    state.force(skyLabPreset('clear'));
    state.force(null);
    for (let s = 0; s < 12; s += 1) last = state.step(blend(), 0.25, 9_000 + s * 250);
    expect(last.condition).toBe('rain');
    expect(last.precipitationMmH).toBeGreaterThan(4.5);
  });

  it('solta relâmpagos só em tempestade, com clarão que apaga', () => {
    const storm = createSkyWeatherState();
    storm.force(skyLabPreset('thunderstorm'));
    let flashes = 0;
    for (let s = 0; s < 200; s += 1) {
      if (storm.step(null, 1, s * 1000).flash > 0) flashes += 1;
    }
    expect(flashes).toBeGreaterThan(5);
    const calm = createSkyWeatherState();
    calm.force(skyLabPreset('clear'));
    for (let s = 0; s < 200; s += 1) expect(calm.step(null, 1, s * 1000).flash).toBe(0);
  });

  it('sorteia relâmpagos de forma estável', () => {
    expect(lightningStrikes(42)).toBe(lightningStrikes(42));
  });
});
