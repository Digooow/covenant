import { describe, expect, it } from 'vitest';
import {
  SEASON_TINTS,
  SEASON_TRACKER,
  createSeasonTracker,
  seasonGroupFor,
  seasonTint,
} from './world-season-tint.model';

const SUMMER = { spring: 0, summer: 1, autumn: 0, winter: 0 };
const AUTUMN = { spring: 0, summer: 0, autumn: 1, winter: 0 };
const DEC_22 = Date.UTC(2026, 11, 22, 1, 0);
const JUL_20 = Date.UTC(2026, 6, 20, 12, 0);

describe('world-season-tint (cor das plantas pela estação)', () => {
  it('acha o grupo pelo shader e pelo nome do modelo', () => {
    expect(seasonGroupFor('covenantGrass', 'grama-perto')).toBe('grass');
    expect(seasonGroupFor('covenantHorizonTree', 'x')).toBe('mixed');
    expect(seasonGroupFor('covenantFoliage', 'env_arvore_pinheiro-tronco_folhas')).toBe(
      'evergreen',
    );
    expect(seasonGroupFor('covenantFoliage', 'env_nature_pine-Leaves_Pine')).toBe('evergreen');
    expect(seasonGroupFor('covenantFoliage', 'env_arvore_ipe-amarelo-a_folhas')).toBe('ipe');
    expect(seasonGroupFor('covenantFoliage', 'env_nature_grass-common-tall-Grass')).toBe('grass');
    expect(seasonGroupFor('covenantFoliage', 'env_arvore_carvalho-a_folhas')).toBe('broadleaf');
    expect(seasonGroupFor('covenantFoliage', 'env_nature_twistedtree-1-Leaves')).toBeNull();
    expect(seasonGroupFor('covenantLightShaft', 'raio')).toBeNull();
    expect(seasonGroupFor(undefined, 'x')).toBeNull();
  });

  it('verão é a cor original e o outono puxa as copas para o âmbar', () => {
    expect(seasonTint('broadleaf', SUMMER)).toEqual([1, 1, 1]);
    const [r, , b] = seasonTint('broadleaf', AUTUMN);
    expect(r).toBeGreaterThan(1.2);
    expect(b).toBeLessThan(0.6);
    const [pr, , pb] = seasonTint('evergreen', AUTUMN);
    expect(Math.abs(pr - pb)).toBeLessThan(0.05);
  });

  it('mistura as colunas pelos pesos da transição', () => {
    const half = seasonTint('grass', { spring: 0, summer: 0.5, autumn: 0.5, winter: 0 });
    const autumn = SEASON_TINTS.grass[2];
    expect(half[2]).toBeCloseTo((1 + (autumn[2] ?? 1)) / 2, 9);
  });

  it('segue o calendário real e só recalcula a cada minuto ou com chuva nova', () => {
    const tracker = createSeasonTracker();
    const southSummer = tracker.update(-40, DEC_22, null);
    expect(southSummer.summer + southSummer.spring).toBeCloseTo(1, 9);
    expect(tracker.update(-40, DEC_22 + 30_000, null)).toBe(southSummer);
    const winter = tracker.update(-40, JUL_20, null);
    expect(winter.winter).toBe(1);
    const dryTropics = tracker.update(-5, JUL_20 + 2 * SEASON_TRACKER.REFRESH_MS, {
      rain30dMm: 20,
      freezingStreakDays: 0,
      days: 30,
      observedAt: '2026-07-20T12:00:00.000Z',
    });
    expect(dryTropics.winter).toBe(1);
    const rainy = tracker.update(-5, JUL_20 + 2 * SEASON_TRACKER.REFRESH_MS + 1, {
      rain30dMm: 150,
      freezingStreakDays: 0,
      days: 30,
      observedAt: '2026-07-20T12:00:00.000Z',
    });
    expect(rainy.summer).toBe(1);
  });
});
