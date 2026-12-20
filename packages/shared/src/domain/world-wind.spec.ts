import { describe, expect, it } from 'vitest';
import { WORLD_WIND, windBaseAt, windCalmFactor, windResponse } from './world-wind';

const SEED = 9_173;

describe('world-wind', () => {
  it('é determinístico: o mesmo instante dá o mesmo vento', () => {
    expect(windBaseAt(SEED, 1_766_000_123.5)).toEqual(windBaseAt(SEED, 1_766_000_123.5));
  });

  it('direção é unitária e a força fica dentro da faixa', () => {
    for (let t = 0; t < 7_200; t += 37) {
      const wind = windBaseAt(SEED, t);
      expect(Math.hypot(wind.dirX, wind.dirZ)).toBeCloseTo(1, 6);
      expect(wind.speedMps).toBeGreaterThanOrEqual(0);
      expect(wind.speedMps).toBeLessThanOrEqual(
        WORLD_WIND.BASE_SPEED_MPS * (1 + WORLD_WIND.STRENGTH_SWING),
      );
    }
  });

  it('muda devagar: um segundo não vira a direção de repente', () => {
    const a = windBaseAt(SEED, 5_000);
    const b = windBaseAt(SEED, 5_001);
    expect(Math.hypot(a.dirX - b.dirX, a.dirZ - b.dirZ)).toBeLessThan(0.01);
  });

  it('tem calmaria em cerca de 20% dos trechos e transição suave', () => {
    let calm = 0;
    const segments = 2_000;
    for (let k = 0; k < segments; k += 1) {
      if (windCalmFactor(SEED, (k + 0.5) * WORLD_WIND.CALM_SEGMENT_S) === 0) calm += 1;
    }
    expect(calm / segments).toBeGreaterThan(0.15);
    expect(calm / segments).toBeLessThan(0.25);
    const edge = windCalmFactor(SEED, 7 * WORLD_WIND.CALM_SEGMENT_S + WORLD_WIND.CALM_BLEND_S / 2);
    expect(edge).toBeGreaterThanOrEqual(0);
    expect(edge).toBeLessThanOrEqual(1);
  });

  it('resposta do vento segue f(w) = w / (w + 6) e é zero na calmaria', () => {
    expect(windResponse(0)).toBe(0);
    expect(windResponse(7.2)).toBeCloseTo(0.545, 3);
    expect(windResponse(48.6)).toBeCloseTo(0.89, 2);
  });
});
