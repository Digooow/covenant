import { describe, expect, it } from 'vitest';
import { WATER_ICE, waterIceShare } from './world-water-ice.model';

function climate(freezingStreakDays: number) {
  return { rain30dMm: 40, freezingStreakDays, days: 30, observedAt: '2026-12-24T10:00:00.000Z' };
}

describe('gelo na água no inverno (MEL-72)', () => {
  it('só congela depois de dias seguidos abaixo de zero', () => {
    expect(waterIceShare(climate(0), -8)).toBe(0);
    expect(waterIceShare(climate(WATER_ICE.START_DAYS), -8)).toBe(0);
    expect(waterIceShare(climate(6), -8)).toBeGreaterThan(0);
    expect(waterIceShare(climate(6), -8)).toBeLessThan(1);
    expect(waterIceShare(climate(WATER_ICE.FULL_DAYS + 5), -8)).toBe(1);
  });

  it('derrete com calor mesmo depois de um inverno longo', () => {
    expect(waterIceShare(climate(20), 10)).toBe(0);
    expect(waterIceShare(climate(20), 3)).toBeLessThan(1);
  });

  it('sem histórico usa só o frio forte de agora, e pouco', () => {
    expect(waterIceShare(null, null)).toBe(0);
    expect(waterIceShare(null, 0)).toBe(0);
    expect(waterIceShare(null, -30)).toBe(WATER_ICE.FALLBACK_MAX);
  });
});
