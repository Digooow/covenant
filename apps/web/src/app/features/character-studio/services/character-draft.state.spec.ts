import { CHARACTER_INITIAL_ATTRIBUTE_POOL } from '@covenant/shared';
import { describe, expect, it } from 'vitest';
import { CharacterDraftState } from './character-draft.state';

describe('CharacterDraftState', () => {
  it('starts from the default preset with a consistent point pool', () => {
    const draft = new CharacterDraftState();
    const spent = Object.values(draft.allocation()).reduce((sum, value) => sum + value, 0);
    expect(draft.remainingPoints()).toBe(CHARACTER_INITIAL_ATTRIBUTE_POOL - spent);
    expect(draft.originKey()).toBe('settler');
    expect(draft.origin().key).toBe('settler');
  });

  it('frees every point on reset and never spends more than the pool', () => {
    const draft = new CharacterDraftState();
    draft.resetAllocation();
    expect(draft.remainingPoints()).toBe(CHARACTER_INITIAL_ATTRIBUTE_POOL);
    for (let i = 0; i < CHARACTER_INITIAL_ATTRIBUTE_POOL + 5; i += 1) draft.adjustPoint('magic', 1);
    expect(draft.remainingPoints()).toBeGreaterThanOrEqual(0);
  });

  it('drops the ready-made hero when the body model changes', () => {
    const draft = new CharacterDraftState();
    draft.updateAppearance({ heroModel: null });
    draft.setBodyModel('female');
    expect(draft.appearance().bodyModel).toBe('female');
    expect(draft.appearance().heroModel).toBeNull();
  });

  it('rejects an unknown preset and keeps the allocation', () => {
    const draft = new CharacterDraftState();
    const before = draft.allocation();
    expect(draft.applyPreset('nope' as never)).toBe(false);
    expect(draft.allocation()).toBe(before);
    expect(draft.applyPreset('vanguard')).toBe(true);
  });

  it('requires a name only when asked to', () => {
    const draft = new CharacterDraftState();
    expect(draft.validate(true).valid).toBe(false);
    draft.setName('Aurora');
    expect(draft.validate(true).valid).toBe(true);
  });
});
