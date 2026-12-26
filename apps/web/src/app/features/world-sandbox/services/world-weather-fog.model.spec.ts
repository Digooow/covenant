import { describe, expect, it } from 'vitest';
import { WEATHER_FOG, weatherFogFor } from './world-weather-fog.model';

describe('névoa e neblina do clima', () => {
  it('não põe névoa nenhuma com o tempo limpo', () => {
    expect(weatherFogFor(24_000)).toEqual({
      kind: 'clear',
      density: 0,
      scaleM: WEATHER_FOG.MIST_SCALE_M,
    });
    expect(weatherFogFor(Number.NaN).density).toBe(0);
  });

  it('faz neblina densa e rente ao chão com pouca visibilidade', () => {
    const fog = weatherFogFor(400);
    expect(fog.kind).toBe('fog');
    expect(fog.density).toBeCloseTo(-Math.log(WEATHER_FOG.CONTRAST) / 400, 9);
    expect(fog.scaleM).toBe(WEATHER_FOG.FOG_SCALE_M);
  });

  it('deixa a névoa úmida leve e alta, sem esconder o que está longe', () => {
    const mist = weatherFogFor(5_000);
    expect(mist.kind).toBe('mist');
    expect(mist.scaleM).toBe(WEATHER_FOG.MIST_SCALE_M);
    expect(mist.density).toBeCloseTo(
      -Math.log(WEATHER_FOG.CONTRAST) / (5_000 * WEATHER_FOG.MIST_STRETCH),
      9,
    );
    // 5 km de visibilidade real: a 3 km ainda passa mais da metade da luz.
    expect(Math.exp(-mist.density * 3_000)).toBeGreaterThan(0.5);
  });

  it('vai sumindo sem degrau até a visibilidade de tempo limpo', () => {
    let last = Number.POSITIVE_INFINITY;
    for (let visibility = 100; visibility < 10_000; visibility += 100) {
      const { density } = weatherFogFor(visibility);
      expect(density).toBeLessThanOrEqual(last + 1e-12);
      last = density;
    }
    expect(weatherFogFor(9_990).density).toBeLessThan(1e-5);
  });
});
