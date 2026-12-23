import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { describe, expect, it } from 'vitest';
import type { LoadedChunk } from './world-chunk-assembly';
import {
  isAreaAroundLoaded,
  readChunkReadiness,
  readChunkReadinessInView,
} from './world-chunk-readiness';
import type { StreamerState } from './world-chunk-streamer.model';
import { chunkId, chunkKeyAt, createWantedChunksReader } from './world-hex-chunk.model';
import { worldChunkSize } from './world-view-profile.model';
import { createViewWedge } from './world-view-wedge.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);

function fakeState(options: {
  readonly physics: boolean;
  readonly loaded: readonly { cx: number; cz: number; near?: boolean }[];
  readonly settled?: boolean;
  readonly pendingScenery?: number;
  readonly queued?: number;
  readonly undrawn?: readonly string[];
  readonly unsettledFar?: readonly {
    tile: { cx: number; cz: number };
    tileChunks: number;
    hasMesh: boolean;
  }[];
  readonly radius?: number;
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
    viewRadiusChunks: options.radius ?? 2,
    wantedAround: createWantedChunksReader(options.radius ?? 2),
    far: {
      isSettled: () => options.settled ?? true,
      unsettledTiles: () => options.unsettledFar ?? [],
    },
    batcher: {
      pendingCount: () => options.pendingScenery ?? 0,
      isChunkDrawn: (id: string) => !(options.undrawn ?? []).includes(id),
    },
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

  describe('in view', () => {
    const size = worldChunkSize(layout);
    const middle = { x: (center.cx + 0.5) * size.x, z: (center.cz + 0.5) * size.z };
    const lookingNorth = createViewWedge({
      position: middle,
      forward: { x: 0, y: -0.2, z: 1 },
      fovRad: Math.PI / 3,
      aspect: 16 / 9,
    });
    const allWanted = createWantedChunksReader(4)(center);
    const behind = allWanted.filter((key) => key.cz < center.cz - 1);

    it('ignores missing chunks and far holes behind the camera', () => {
      const ahead = allWanted.filter((key) => key.cz >= center.cz - 1);
      const state = fakeState({
        physics: true,
        loaded: ahead.map((key) => ({ ...key, near: true })),
        unsettledFar: [
          { tile: { cx: center.cx, cz: center.cz - 40 }, tileChunks: 4, hasMesh: false },
        ],
        radius: 4,
      });
      const readiness = readChunkReadinessInView(state, middle.x, middle.z, lookingNorth);
      expect(behind.length).toBeGreaterThan(0);
      expect(readiness.terrain.done).toBe(readiness.terrain.total);
      expect(readiness.horizon).toBe(true);
      expect(readiness.sceneryPending).toBe(0);
    });

    it('reports an undrawn chunk, a missing chunk and a far tile still building ahead', () => {
      const north = { cx: center.cx, cz: center.cz + 2 };
      const loaded = allWanted.filter((key) => key.cx !== north.cx || key.cz !== north.cz);
      const state = fakeState({
        physics: true,
        loaded: loaded.map((key) => ({ ...key, near: true })),
        undrawn: [chunkId({ cx: center.cx, cz: center.cz + 1 })],
        unsettledFar: [
          { tile: { cx: center.cx, cz: center.cz + 3 }, tileChunks: 1, hasMesh: true },
        ],
        radius: 4,
      });
      const readiness = readChunkReadinessInView(state, middle.x, middle.z, lookingNorth);
      expect(readiness.terrain.done).toBe(readiness.terrain.total - 1);
      expect(readiness.sceneryPending).toBe(1);
      expect(readiness.horizon).toBe(false);
      expect(readiness.horizonWhole).toBe(true);
    });

    it('leaves the outer chunks to the far terrain (they come in behind it on purpose)', () => {
      const state = fakeState({ physics: false, loaded: [], radius: 4 });
      const readiness = readChunkReadinessInView(state, middle.x, middle.z, lookingNorth);
      expect(readiness.terrain.total).toBeGreaterThan(0);
      expect(readiness.terrain.total).toBeLessThan(allWanted.length / 2);
    });
  });
});
