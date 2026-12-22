import { describe, expect, it } from 'vitest';
import {
  TEMPERATE_SEASONS,
  WORLD_SEASON,
  groundSnowFromClimate,
  seasonTransitionWeights,
  worldSeasonAt,
} from './world-season';

const DEC_22_2026 = Date.UTC(2026, 11, 22, 12, 0, 0);
const JUL_15_2026 = Date.UTC(2026, 6, 15, 12, 0, 0);
const FEB_05_2027 = Date.UTC(2027, 1, 5, 12, 0, 0);
const SEP_23_2026 = Date.UTC(2026, 8, 23, 12, 0, 0);

function sumOf(weights: Readonly<Record<string, number>>): number {
  return Object.values(weights).reduce((total, value) => total + value, 0);
}

describe('world-season', () => {
  it('põe a praça (-26.3°) no início do verão em 22/12/2026 e no inverno em 15/07/2026', () => {
    const summer = worldSeasonAt(-26.3, DEC_22_2026);
    expect(summer.hemisphere).toBe('south');
    expect(summer.temperate).toBe('summer');
    expect(summer.progress).toBeGreaterThanOrEqual(0);
    expect(summer.progress).toBeLessThan(0.05);

    const winter = worldSeasonAt(-26.3, JUL_15_2026);
    expect(winter.temperate).toBe('winter');
    expect(winter.tropical).toBe('dry');
  });

  it('põe 40° N no inverno em 22/12/2026', () => {
    const north = worldSeasonAt(40, DEC_22_2026);
    expect(north.hemisphere).toBe('north');
    expect(north.temperate).toBe('winter');
    expect(north.tropicalWeight).toBe(0);
  });

  it('usa a chuva acumulada em 30 dias com histerese nos trópicos', () => {
    expect(worldSeasonAt(-5, DEC_22_2026, 180).tropical).toBe('wet');
    expect(worldSeasonAt(-5, DEC_22_2026, 30).tropical).toBe('dry');
    expect(worldSeasonAt(-5, DEC_22_2026, 80, 'wet').tropical).toBe('wet');
    expect(worldSeasonAt(-5, DEC_22_2026, 80, 'dry').tropical).toBe('dry');
    // Sem histórico (ou inválido), cai para o calendário local: verão no sul = chuvosa.
    expect(worldSeasonAt(-5, DEC_22_2026, -10).tropical).toBe('wet');
    expect(worldSeasonAt(-5, JUL_15_2026).tropical).toBe('dry');
  });

  it('mistura linearmente entre 20° e 27° de latitude', () => {
    expect(worldSeasonAt(20, DEC_22_2026).tropicalWeight).toBe(1);
    expect(worldSeasonAt(27, DEC_22_2026).tropicalWeight).toBe(0);
    expect(worldSeasonAt(-23.5, DEC_22_2026).tropicalWeight).toBeCloseTo(0.5, 9);
  });

  it('rejeita latitude ou instante não finitos', () => {
    expect(() => worldSeasonAt(Number.NaN, DEC_22_2026)).toThrow(RangeError);
    expect(() => worldSeasonAt(0, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it('troca de estação dura cerca de 2 semanas, sem degrau', () => {
    const start = seasonTransitionWeights(1, 0);
    expect(start.summer).toBeCloseTo(0.5, 9);
    expect(start.spring).toBeCloseTo(0.5, 9);
    const end = seasonTransitionWeights(1, 0.9999);
    expect(end.summer).toBeCloseTo(0.5, 2);
    expect(end.autumn).toBeCloseTo(0.5, 2);
    expect(seasonTransitionWeights(1, 0.5).summer).toBe(1);
    expect(seasonTransitionWeights(0, 0).winter).toBeCloseTo(0.5, 9);
  });

  it('cores: meio do verão no sul só de verão, trópicos chuvosos como verão, soma 1', () => {
    expect(worldSeasonAt(-40, FEB_05_2027).colorWeights.summer).toBe(1);
    expect(worldSeasonAt(-5, JUL_15_2026, 180).colorWeights.summer).toBe(1);
    expect(worldSeasonAt(-5, JUL_15_2026, 20).colorWeights.winter).toBe(1);
    for (const lat of [-60, -26.3, -22, 0, 12, 24, 55]) {
      for (const when of [DEC_22_2026, FEB_05_2027, JUL_15_2026, SEP_23_2026]) {
        expect(sumOf(worldSeasonAt(lat, when, 70).colorWeights)).toBeCloseTo(1, 9);
      }
    }
    expect(TEMPERATE_SEASONS).toEqual(['spring', 'summer', 'autumn', 'winter']);
  });

  it('neve no chão só com neve caindo ou 3 dias seguidos de geada', () => {
    expect(groundSnowFromClimate(0, true)).toBe(true);
    expect(groundSnowFromClimate(2, false)).toBe(false);
    expect(groundSnowFromClimate(WORLD_SEASON.GROUND_SNOW_FREEZING_DAYS, false)).toBe(true);
    expect(groundSnowFromClimate(null, false)).toBe(false);
  });
});
