import { describe, expect, it } from 'vitest';
import { worldSeasonAt } from './world-season';

const DEC_22_2026 = Date.UTC(2026, 11, 22, 12, 0, 0);
const JUL_15_2026 = Date.UTC(2026, 6, 15, 12, 0, 0);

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
});
