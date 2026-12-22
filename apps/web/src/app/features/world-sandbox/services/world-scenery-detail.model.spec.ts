import { describe, expect, it } from 'vitest';
import {
  MEIO_MAX_RING,
  TREE_FILE_TIER_BY_DETAIL,
  SCENERY_DISTANCE_M,
  sceneryDetailAt,
  sceneryReachM,
  treeRoll,
} from './world-scenery-detail.model';

describe('world-scenery-detail.model', () => {
  it('picks each tree version by its own distance, shifted by its roll', () => {
    const { perto, meioPerRing, band } = SCENERY_DISTANCE_M;
    expect(sceneryDetailAt(perto - 1, 0, 1)).toBe('perto');
    expect(sceneryDetailAt(perto + 1, 0, 1)).toBe('meio');
    expect(sceneryDetailAt(perto + 1, 0.5, 1)).toBe('perto');
    expect(sceneryDetailAt(perto + meioPerRing - 1, 0, 1)).toBe('meio');
    expect(sceneryDetailAt(perto + meioPerRing + band, 0.99, 1)).toBe('longe');
    expect(sceneryDetailAt(perto + meioPerRing + 1, 0, MEIO_MAX_RING.ultra + 1)).toBe('meio');
  });

  it('reaches past the last mid tree and rolls the same tree the same way', () => {
    expect(sceneryReachM(1)).toBe(
      SCENERY_DISTANCE_M.perto + SCENERY_DISTANCE_M.meioPerRing + SCENERY_DISTANCE_M.band,
    );
    const roll = treeRoll(123.4, -56.7);
    expect(roll).toBeGreaterThanOrEqual(0);
    expect(roll).toBeLessThan(1);
    expect(treeRoll(123.4, -56.7)).toBe(roll);
  });

  it('uses ultra close, lighter mid, and far trees across outer rings', () => {
    const rank = { far: 0, lite: 1, balanced: 2, ultra: 3 } as const;
    for (const byDetail of Object.values(TREE_FILE_TIER_BY_DETAIL)) {
      expect(rank[byDetail.meio]).toBeLessThanOrEqual(rank[byDetail.perto]);
      expect(rank[byDetail.longe]).toBeLessThanOrEqual(rank[byDetail.meio]);
      expect(byDetail.longe).toBe('far');
    }
  });
});
