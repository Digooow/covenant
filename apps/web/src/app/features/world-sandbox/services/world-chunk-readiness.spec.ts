import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { describe, expect, it } from 'vitest';
import type { LoadedChunk } from './world-chunk-assembly';
import { isAreaAroundLoaded, readChunkReadiness } from './world-chunk-readiness';
import type { StreamerState } from './world-chunk-streamer.model';
import { chunkId, chunkKeyAt, createWantedChunksReader } from './world-hex-chunk.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

function fakeState(options: {
  readonly physics: boolean;
  readonly loaded: readonly { cx: number; cz: number; near?: boolean }[];
  readonly settled?: boolean;
  readonly pendingScenery?: number;
  readonly queued?: number;
}): StreamerState {
  const loaded = new Map<string, LoadedChunk>();
  for (const key of options.loaded) {
    loaded.set(chunkId(key), {
      key,
      nearActive: key.near === true,
      hasSceneryColliders: key.near === true,
    } as LoadedChunk);
  }
  return {
    context: {
      layout,
      scene: { getPhysicsEngine: () => (options.physics ? {} : null) },
    },
    loaded,
    wantedAround: createWantedChunksReader(2),
    far: { isSettled: () => options.settled ?? true },
    batcher: { pendingCount: () => options.pendingScenery ?? 0 },
    readyQueue: Array.from({ length: options.queued ?? 0 }),
    readyHead: { value: 0 },
  } as unknown as StreamerState;
}

describe('world chunk readiness', () => {
  const center = chunkKeyAt(layout, 0, 0);
  const ring = [-1, 0, 1].flatMap((dz) =>
    [-1, 0, 1].map((dx) => ({ cx: center.cx + dx, cz: center.cz + dz })),
  );

  it('counts loaded chunks, near colliders, horizon and scenery backlog around the hero', () => {
    const state = fakeState({
      physics: true,
      loaded: ring.map((key, index) => ({ ...key, near: index < 5 })),
      settled: false,
      pendingScenery: 3,
      queued: 2,
    });
    const readiness = readChunkReadiness(state, 0, 0);
    expect(readiness.terrain).toEqual({ done: 9, total: 25 });
    expect(readiness.colliders).toEqual({ done: 5, total: 9 });
    expect(readiness.horizon).toBe(false);
    expect(readiness.sceneryPending).toBe(5);
    expect(isAreaAroundLoaded(state, 0, 0)).toBe(true);
  });

  it('needs no colliders without physics and reports a missing ring chunk', () => {
    const state = fakeState({ physics: false, loaded: ring.slice(0, 8) });
    expect(readChunkReadiness(state, 0, 0).colliders).toEqual({ done: 0, total: 0 });
    expect(isAreaAroundLoaded(state, 0, 0)).toBe(false);
  });
});
