import { describe, expect, it } from 'vitest';
import {
  MEIO_MAX_RING,
  TREE_FILE_TIER_BY_DETAIL,
  chunkRing,
  sceneryDetailFor,
} from './world-scenery-detail.model';

describe('world-scenery-detail.model', () => {
  it('gives the player chunk the close level and the outer rings the far level', () => {
    expect(sceneryDetailFor(0, 1)).toBe('perto');
    expect(sceneryDetailFor(1, 1)).toBe('meio');
    expect(sceneryDetailFor(2, 1)).toBe('longe');
    expect(sceneryDetailFor(1, MEIO_MAX_RING.ultra)).toBe('meio');
    expect(sceneryDetailFor(2, MEIO_MAX_RING.ultra)).toBe('longe');
  });

  it('measures rings as the larger chunk offset on either axis', () => {
    expect(chunkRing({ cx: 4, cz: 4 }, { cx: 5, cz: 2 })).toBe(2);
    expect(chunkRing({ cx: 0, cz: 0 }, { cx: 0, cz: 0 })).toBe(0);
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
