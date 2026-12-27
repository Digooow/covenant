import { describe, expect, it, vi } from 'vitest';
import type { FarImpostorBatch } from './world-far-terrain.model';
import type { WorldGenPool } from './world-gen.pool';
import { withFixedRegionPool, withoutFixedChunks } from './world-region-pool';

const isFixed = ({ cx }: { cx: number }) => cx === 1;

function batchOf(columns: readonly number[]): FarImpostorBatch {
  return {
    matrices: Float32Array.from({ length: columns.length * 16 }, (_, at) => Math.floor(at / 16)),
    meta: Float32Array.from({ length: columns.length * 4 }, (_, at) => Math.floor(at / 4)),
    chunks: Float32Array.from(columns.flatMap((cx) => [cx, 0, 0, 0])),
    count: columns.length,
  } as unknown as FarImpostorBatch;
}

describe('cartazes fora da região fixa', () => {
  it('tira só os cartazes dos pedaços da lista fixa', () => {
    const kept = withoutFixedChunks(batchOf([0, 1, 2]), isFixed);
    expect(kept?.count).toBe(2);
    expect([kept?.matrices[0], kept?.matrices[16]]).toEqual([0, 2]);
    expect([kept?.meta[0], kept?.meta[4]]).toEqual([0, 2]);
    expect([kept?.chunks[0], kept?.chunks[4]]).toEqual([0, 2]);
  });

  it('não copia nada quando o ladrilho está todo fora e some quando está todo dentro', () => {
    const outside = batchOf([0, 2]);
    expect(withoutFixedChunks(outside, isFixed)).toBe(outside);
    expect(withoutFixedChunks(batchOf([1]), isFixed)).toBeNull();
    expect(withoutFixedChunks(null, isFixed)).toBeNull();
  });

  it('filtra na entrega do gerador e repassa o resto igual', () => {
    const enqueueFarTile = vi.fn();
    const enqueueChunk = vi.fn();
    const pool = { enqueueFarTile, enqueueChunk } as unknown as WorldGenPool;
    const wrapped = withFixedRegionPool(pool, isFixed) as unknown as {
      enqueueFarTile: (...args: unknown[]) => void;
      enqueueChunk: unknown;
    };
    const onDone = vi.fn();
    wrapped.enqueueFarTile('atlas', 1, {}, null, 0, onDone, vi.fn());
    const deliver = enqueueFarTile.mock.calls[0]?.[5] as (result: unknown) => void;
    deliver({ impostors: batchOf([1, 5]) });
    expect((onDone.mock.calls[0]?.[0] as { impostors: { count: number } }).impostors.count).toBe(1);
    expect(wrapped.enqueueChunk).toBe(enqueueChunk);
  });
});
