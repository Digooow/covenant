import { describe, expect, it } from 'vitest';
import {
  worldFullDetailFor,
  WORLD_FULL_DETAIL,
  isAutomatedBrowser,
  treeFilesByDetail,
} from './world-full-detail.model';

describe('world-full-detail.model', () => {
  it('keeps full detail on the Ultra tier only', () => {
    expect(worldFullDetailFor('ultra', true)).toBe(true);
    expect(worldFullDetailFor('balanced', true)).toBe(false);
    expect(worldFullDetailFor('lite', true)).toBe(false);
    expect(worldFullDetailFor('ultra', false)).toBe(false);
  });

  it('stays on for people and off only for a test-driven browser', () => {
    expect(WORLD_FULL_DETAIL).toBe(true);
    expect(isAutomatedBrowser(undefined)).toBe(false);
    expect(isAutomatedBrowser({ webdriver: false })).toBe(false);
    expect(isAutomatedBrowser({ webdriver: true })).toBe(true);
  });

  it('picks the tree file by its size on screen with full detail', () => {
    expect(treeFilesByDetail('lite', true)).toEqual({
      perto: 'ultra',
      meio: 'balanced',
      longe: 'far',
    });
    expect(treeFilesByDetail('ultra', false).longe).toBe('far');
  });
});
