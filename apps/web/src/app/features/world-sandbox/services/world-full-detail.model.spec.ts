import { describe, expect, it } from 'vitest';
import {
  WORLD_FULL_DETAIL,
  isAutomatedBrowser,
  treeFilesByDetail,
} from './world-full-detail.model';

describe('world-full-detail.model', () => {
  it('stays on for people and off only for a test-driven browser', () => {
    expect(WORLD_FULL_DETAIL).toBe(true);
    expect(isAutomatedBrowser(undefined)).toBe(false);
    expect(isAutomatedBrowser({ webdriver: false })).toBe(false);
    expect(isAutomatedBrowser({ webdriver: true })).toBe(true);
  });

  it('uses the close tree file at every distance with full detail', () => {
    expect(treeFilesByDetail('lite', true)).toEqual({
      perto: 'ultra',
      meio: 'ultra',
      longe: 'ultra',
    });
    expect(treeFilesByDetail('ultra', false).longe).toBe('far');
  });
});
