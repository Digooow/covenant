import { describe, expect, it } from 'vitest';
import type { InstanceBatch } from '../services/world-grass-batch.model';
import { GPU_CLUMP, clumpBlocks, packClumps } from './gpu-clump.model';

const batch = (tufts: readonly (readonly number[])[], tint: readonly number[]): InstanceBatch => ({
  transforms: Float32Array.from(tufts.flat()),
  tints: Float32Array.from(tufts.flatMap(() => tint)),
  count: tufts.length,
});

const signed = (value: number): number => (value << 16) >> 16;

describe('packClumps', () => {
  const grass = batch(
    [
      [1, -0.5, 2, 10, 5, 20, 0],
      [0.5, 0, 1, 14, 5, 23, 0],
    ],
    [0.5, 1, 1.5, 1.25],
  );

  it('guarda giro, altura, lugar e cor em 24 bytes', () => {
    const { words, count } = packClumps([{ batch: grass, flower: false, kindOf: () => 3 }]);
    const floats = new Float32Array(words.buffer);
    expect(count).toBe(2);
    expect((signed(words[0] ?? 0) / 32_767) * GPU_CLUMP.SPREAD_MAX).toBeCloseTo(1, 3);
    expect((signed((words[0] ?? 0) >>> 16) / 32_767) * GPU_CLUMP.SPREAD_MAX).toBeCloseTo(-0.5, 3);
    expect((signed(words[1] ?? 0) / 32_767) * GPU_CLUMP.LIFT_MAX).toBeCloseTo(2, 3);
    expect((words[1] ?? 0) >>> 16).toBe(3);
    expect([...floats.subarray(2, 5)]).toEqual([10, 5, 20]);
    const tint = [0, 8, 16, 24].map((shift) => (((words[5] ?? 0) >>> shift) & 255) / 127.5);
    for (const [index, value] of [0.5, 1, 1.5, 1.25].entries()) {
      expect(tint[index]).toBeCloseTo(value, 1);
    }
  });

  it('a espécie da flor escolhe o tipo e vai inteira na cor', () => {
    const flowers = batch([[1, 0, 1, 0, 0, 0, 0]], [1, 1, 1, 4]);
    const { words, lifts } = packClumps([
      { batch: flowers, flower: true, kindOf: (species) => 10 + species },
    ]);
    expect((words[1] ?? 0) >>> 16).toBe(14);
    expect((words[5] ?? 0) >>> 24).toBe(4);
    expect([...lifts.keys()]).toEqual([14]);
  });

  it('fecha o último bloco com lugares vazios e mede a caixa', () => {
    const packed = packClumps([{ batch: grass, flower: false, kindOf: () => 0 }]);
    expect(packed.words).toHaveLength(GPU_CLUMP.BLOCK * GPU_CLUMP.WORDS);
    expect((packed.words[2 * GPU_CLUMP.WORDS + 1] ?? 0) >>> 16).toBe(GPU_CLUMP.EMPTY);
    expect(packed.center).toEqual([12, 5, 21.5]);
    expect(packed.radius).toBeCloseTo(2.5);
    expect(packed.lifts.get(0)).toEqual({ minScale: 1, maxScale: 2 });
    expect([clumpBlocks(0), clumpBlocks(1), clumpBlocks(129)]).toEqual([0, 1, 2]);
  });
});
