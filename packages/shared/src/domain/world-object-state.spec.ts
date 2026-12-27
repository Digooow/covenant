import { describe, expect, it } from 'vitest';
import { worldObjectStageAt } from './world-object-state';

describe('worldObjectStageAt', () => {
  it('sem mudança o objeto está de pé', () => {
    expect(worldObjectStageAt(undefined, 0)).toBe('standing');
  });

  it('fica cortado até a data da volta e aparece de novo nela', () => {
    const change = { regrowAtMs: 1_000 };
    expect(worldObjectStageAt(change, 999)).toBe('cut');
    expect(worldObjectStageAt(change, 1_000)).toBe('standing');
  });
});
