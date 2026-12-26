import { describe, expect, it } from 'vitest';
import {
  type PhysicsWorkerRequest,
  type PhysicsWorkerResponse,
  type StoredPhysicsChunk,
  executeSpatialQueries,
  packSolidColliders,
} from './world-physics-worker.protocol';
import { createWorldPhysicsClient } from './world-physics.client';
import type { ChunkHeightField } from './world-terrain-surface.model';

function flatHeightField(height: number): ChunkHeightField {
  return {
    originX: 0,
    originZ: 0,
    sizeX: 10,
    sizeZ: 10,
    samples: 3,
    heights: new Float32Array(9).fill(height),
  };
}

class FakePhysicsWorker {
  terminated = false;
  private readonly chunks = new Map<string, StoredPhysicsChunk>();
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  addEventListener(type: string, cb: (event: unknown) => void): void {
    const bucket = this.listeners.get(type) ?? new Set();
    bucket.add(cb);
    this.listeners.set(type, bucket);
  }

  postMessage(msg: PhysicsWorkerRequest): void {
    if (msg.kind === 'upsertChunk') {
      this.chunks.set(msg.id, { heightField: msg.heightField, colliders: msg.colliders });
      return;
    }
    if (msg.kind === 'removeChunk') {
      this.chunks.delete(msg.id);
      return;
    }
    const response: PhysicsWorkerResponse = {
      kind: 'queryResult',
      jobId: msg.jobId,
      results: executeSpatialQueries(this.chunks, msg.queries),
      durationMs: 0.2,
    };
    queueMicrotask(() => {
      if (this.terminated) return;
      for (const cb of this.listeners.get('message') ?? []) cb({ data: response });
    });
  }

  terminate(): void {
    this.terminated = true;
  }
}

describe('world-physics.client', () => {
  it('syncs chunks, resolves segment queries against solid cylinders, and disposes cleanly', async () => {
    const fake = new FakePhysicsWorker();
    const client = createWorldPhysicsClient(() => fake as unknown as Worker);
    expect(client.isActive()).toBe(true);
    expect(client.workerStats().map((s) => s.id)).toEqual(['phys-1']);

    client.syncChunk('0:0', flatHeightField(4), [{ x: 5, y: 4, z: 5, radiusM: 1, heightM: 3 }]);
    const [hit, miss] = await client.querySpatialBatch([
      { fromX: 1, fromY: 4, fromZ: 5, toX: 9, toY: 4, toZ: 5, radiusM: 0.3 },
      { fromX: 1, fromY: 4, fromZ: 1, toX: 9, toY: 4, toZ: 1, radiusM: 0.3 },
    ]);
    expect(hit?.blocked).toBe(true);
    expect(hit?.groundY).toBeCloseTo(4, 3);
    expect(hit?.resolvedX).toBeLessThan(4);
    expect(miss?.blocked).toBe(false);
    expect(miss?.groundY).toBeCloseTo(4, 3);

    expect(packSolidColliders([{ x: 1, y: 2, z: 3, radiusM: 0.5, heightM: 2 }])).toHaveLength(5);
    client.removeChunk('0:0');
    client.dispose();
    expect(client.isActive()).toBe(false);
    expect(client.workerStats()).toEqual([]);
    expect(fake.terminated).toBe(true);
  });
});
