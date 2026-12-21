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
    expect(sceneryDetailFor(2, MEIO_MAX_RING.ultra)).toBe('meio');
  });

  it('measures rings as the larger chunk offset on either axis', () => {
    expect(chunkRing({ cx: 4, cz: 4 }, { cx: 5, cz: 2 })).toBe(2);
    expect(chunkRing({ cx: 0, cz: 0 }, { cx: 0, cz: 0 })).toBe(0);
  });

  it('keeps the device tier as the mid level and never loads heavier trees far away', () => {
    for (const [tier, byDetail] of Object.entries(TREE_FILE_TIER_BY_DETAIL)) {
      expect(byDetail.meio).toBe(tier);
      expect(['lite', 'far']).toContain(byDetail.longe);
    }
  });
});
