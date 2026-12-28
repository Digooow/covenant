import type { Scene } from '@babylonjs/core/scene';
import { describe, expect, it, vi } from 'vitest';
import { loadNatureKit } from '../services/world-nature-kit.view';
import type { FixedRegion } from '../services/world-region-scenery';
import { createNatureDrawing } from './gpu-world.setup';

describe('createNatureDrawing', () => {
  it('sem a chave, tudo segue pelo desenho de sempre', () => {
    const scene = { getEngine: () => ({ isWebGPU: true, enabledExtensions: [] }) };
    const region = { drawWith: vi.fn() } as unknown as FixedRegion;
    const drawing = createNatureDrawing(
      scene as unknown as Scene,
      { cast: vi.fn(), remove: vi.fn() },
      region,
    );
    expect(drawing.loadKit).toBe(loadNatureKit);
    expect(drawing.createBatcher).toBeUndefined();
    expect(region.drawWith).not.toHaveBeenCalled();
    expect(() => drawing.dispose()).not.toThrow();
  });
});
