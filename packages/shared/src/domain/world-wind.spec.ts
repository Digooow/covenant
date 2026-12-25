import { describe, expect, it } from 'vitest';
import {
  BIOME_WIND_FACTOR,
  WORLD_WIND,
  WORLD_WIND_HEIGHT,
  treeSwayAmplitude,
  treeSwayFrequencyHz,
  windBaseAt,
  windBiomeFactor,
  windCalmFactor,
  windResponse,
} from './world-wind';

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

  it('aplica fator de bioma, copa de floresta e teto de altitude em montanha', () => {
    expect(BIOME_WIND_FACTOR.floresta).toBeCloseTo(0.35, 6);
    expect(BIOME_WIND_FACTOR.deserto).toBeCloseTo(1.2, 6);
    expect(WORLD_WIND_HEIGHT.PLAZA_FACTOR).toBeCloseTo(0.8, 6);
    expect(windBiomeFactor({})).toBe(1);
    expect(windBiomeFactor({ floresta: 1 }, 0, false)).toBeCloseTo(0.35, 6);
    expect(windBiomeFactor({ floresta: 1 }, 0, true)).toBeCloseTo(1, 6);
    expect(windBiomeFactor({ deserto: 1 }, 0, false)).toBeCloseTo(1.2, 6);
    expect(windBiomeFactor({ deserto: 1 }, 0, true)).toBeCloseTo(1.2, 6);
    expect(windBiomeFactor({ floresta: 0.5, campo: 0.5 }, 0)).toBeCloseTo(0.675, 6);
    expect(windBiomeFactor({ campo: 1 }, 130)).toBeCloseTo(1.4, 6);
    expect(windBiomeFactor({ campo: 1 }, 999)).toBeCloseTo(1.8, 6);
    expect(windBiomeFactor({ deserto: 1 }, 500)).toBeCloseTo(1.8, 6);
    expect(windBiomeFactor({ desconhecido: 1, campo: Number.NaN })).toBe(1);
  });

  it('calcula frequência e amplitude do tronco respeitando calmaria e limite de 1,5% da altura', () => {
    expect(treeSwayFrequencyHz(10)).toBeCloseTo(0.25, 6);
    expect(treeSwayFrequencyHz(30)).toBeCloseTo(0.1443, 4);
    expect(treeSwayFrequencyHz(30)).toBeLessThan(treeSwayFrequencyHz(10));
    expect(treeSwayFrequencyHz(0)).toBeCloseTo(treeSwayFrequencyHz(1), 6);

    expect(treeSwayAmplitude(20, 0)).toBe(0);
    expect(treeSwayAmplitude(20, -5)).toBe(0);
    expect(treeSwayAmplitude(0, 10)).toBe(0);
    expect(treeSwayAmplitude(-10, 10)).toBe(0);
    expect(treeSwayAmplitude(30, 48.6)).toBeCloseTo(0.4005, 3);
    expect(treeSwayAmplitude(20, 1_000)).toBeLessThanOrEqual(
      20 * WORLD_WIND_HEIGHT.TREE_SWAY_SHARE,
    );
    expect(treeSwayAmplitude(30, 10)).toBeGreaterThan(treeSwayAmplitude(10, 10));
  });
});
