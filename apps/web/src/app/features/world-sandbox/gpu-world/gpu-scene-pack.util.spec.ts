import { describe, expect, it } from 'vitest';
import { GPU_CULL } from './gpu-visibility.wgsl';
import type { GpuModelSpec } from './gpu-level.model';
import { packDraws, packLevels, packModels } from './gpu-scene-pack.util';

const spec = (more: Partial<GpuModelSpec>): GpuModelSpec => ({
  levels: [{ slot: 0, minPx: 0 }],
  shadowSlot: null,
  heightM: 10,
  centerY: 5,
  radius: 6,
  maxDistanceM: Number.POSITIVE_INFINITY,
  minPx: 0,
  ...more,
});

describe('tabelas da placa', () => {
  const models = [
    spec({
      levels: [
        { slot: 3, minPx: 12.5 },
        { slot: 4, minPx: 0 },
      ],
      shadowSlot: 9,
    }),
    spec({ heightM: 1, maxDistanceM: 300 }),
    spec({ minPx: 0.6 }),
  ];

  it('modelos: forma, versões, sombra e tipo', () => {
    const ints = packModels(models);
    const floats = new Float32Array(ints.buffer);
    expect([...floats.subarray(0, 3)]).toEqual([10, 5, 6]);
    expect(floats[3]).toBeGreaterThan(1e8);
    expect([...ints.subarray(4, 8)]).toEqual([0, 2, 10, 0]);
    expect(floats[GPU_CULL.MODEL_FLOATS + 3]).toBe(300);
    expect([...ints.subarray(12, 16)]).toEqual([2, 1, 0, 1]);
    expect(ints[23]).toBe(2);
  });

  it('versões e malhas em ordem', () => {
    const levels = packLevels(models);
    expect(new Float32Array(levels.buffer)[0]).toBe(12.5);
    expect([levels[1], levels[3]]).toEqual([3, 4]);
    expect([...packDraws([{ slot: 2, indexCount: 30, firstIndex: 6 }])]).toEqual([2, 30, 6, 0]);
  });
});
