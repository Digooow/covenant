import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { describe, expect, it, vi } from 'vitest';
import type { LoadedChunk, ReadyChunkPayload, StreamerContext } from './world-chunk-assembly';
import { WORLD_PREFETCH, createChunkPrefetch, regionRadiusOf } from './world-chunk-prefetch';
import { WORLD_REGION, syncRegion } from './world-chunk-region';
import type { StreamerState } from './world-chunk-streamer.model';
import type { WorldGenChunkResult, WorldGenPool } from './world-gen.pool';
import { type ChunkKey, chunkId, createWantedChunksReader } from './world-hex-chunk.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const RESULT = { surface: {}, heightField: {}, scenery: [] } as unknown as WorldGenChunkResult;
const VIEW = 1;
const REGION = VIEW + Math.min(WORLD_PREFETCH.REGION_EXTRA_CHUNKS, VIEW);
const SIDE = REGION * 2 + 1;

interface Queued {
  readonly key: ChunkKey;
  readonly priority: number;
  readonly onDone: (result: WorldGenChunkResult) => void;
  readonly onFailure?: (reason: string) => void;
  readonly cancel: ReturnType<typeof vi.fn>;
}

function setup() {
  const queued: Queued[] = [];
  const enqueueChunk: WorldGenPool['enqueueChunk'] = (_map, key, priority, onDone, onFailure) => {
    const cancel = vi.fn();
    queued.push({ key, priority, onDone, onFailure, cancel });
    return cancel;
  };
  const pool = { isActive: () => true, enqueueChunk } as unknown as WorldGenPool;
  const state = {
    context: { layout } as StreamerContext,
    viewRadiusChunks: VIEW,
    loaded: new Map<string, LoadedChunk>(),
    pending: new Map<string, () => void>(),
    failedRetryAt: new Map<string, number>(),
    readyQueue: [] as ReadyChunkPayload[],
    headingX: 0,
    headingZ: 1,
    enqueuedCenter: { cx: 0, cz: 0 } as ChunkKey | null,
    wantedAround: createWantedChunksReader(VIEW),
    prefetch: createChunkPrefetch(),
  } as unknown as StreamerState;
  return { state, pool, queued };
}

const ring = (key: ChunkKey, center: ChunkKey) =>
  Math.max(Math.abs(key.cx - center.cx), Math.abs(key.cz - center.cz));

describe('world chunk region', () => {
  it('keeps a region twice the screen radius, up to the full-detail extra', () => {
    expect(regionRadiusOf({ viewRadiusChunks: 8 })).toBe(16);
    expect(regionRadiusOf({ viewRadiusChunks: 2 })).toBe(4);
    expect(regionRadiusOf({ viewRadiusChunks: 12 })).toBe(20);
  });

  it('asks a few at a time for every region chunk outside the screen radius, behind it', () => {
    const { state, pool, queued } = setup();
    const center = { cx: 0, cz: 0 };
    syncRegion(state, center, pool);
    expect(queued).toHaveLength(WORLD_REGION.MAX_IN_FLIGHT);
    expect(queued.every((entry) => ring(entry.key, center) === VIEW + 1)).toBe(true);
    for (let index = 0; index < queued.length; index += 1) {
      queued[index]?.onDone(RESULT);
      expect(state.prefetch.pending.size).toBeLessThanOrEqual(WORLD_REGION.MAX_IN_FLIGHT);
    }
    expect(queued).toHaveLength(SIDE * SIDE - (VIEW * 2 + 1) ** 2);
    expect(new Set(queued.map((entry) => chunkId(entry.key))).size).toBe(queued.length);
    expect(queued.every((entry) => ring(entry.key, center) > VIEW)).toBe(true);
    expect(queued.every((entry) => entry.priority >= WORLD_REGION.PRIORITY_BASE)).toBe(true);
    syncRegion(state, center, pool);
    expect(queued).toHaveLength(SIDE * SIDE - (VIEW * 2 + 1) ** 2);
  });

  it('keeps results in memory without building them', () => {
    const { state, pool, queued } = setup();
    syncRegion(state, { cx: 0, cz: 0 }, pool);
    for (let index = 0; index < queued.length; index += 1) queued[index]?.onDone(RESULT);
    expect(state.readyQueue).toHaveLength(0);
    expect(state.prefetch.pending.size).toBe(0);
    expect(state.prefetch.cached.size).toBe(queued.length);
  });

  it('follows the hero: only the new edge is asked, and what is left far behind leaves memory', () => {
    const { state, pool, queued } = setup();
    syncRegion(state, { cx: 0, cz: 0 }, pool);
    for (let index = 0; index < queued.length; index += 1) queued[index]?.onDone(RESULT);
    const first = queued.length;
    const moved = { cx: 0, cz: REGION + WORLD_REGION.KEEP_MARGIN_CHUNKS + 1 };
    syncRegion(state, moved, pool);
    const fresh = queued.slice(first);
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh.every((entry) => ring(entry.key, moved) <= REGION)).toBe(true);
    expect(state.prefetch.cached.has(chunkId({ cx: 0, cz: -REGION }))).toBe(false);
    expect(state.prefetch.cached.has(chunkId({ cx: 0, cz: REGION }))).toBe(true);
  });

  it('asks again after a worker failure on the next sweep', () => {
    const { state, pool, queued } = setup();
    syncRegion(state, { cx: 0, cz: 0 }, pool);
    const [entry] = queued;
    if (!entry?.onFailure) throw new Error('expected a request with a failure handler');
    entry.onFailure('boom');
    const asked = queued.length;
    syncRegion(state, { cx: 0, cz: 0 }, pool);
    const again = [...queued.slice(asked).map((item) => item.key), ...(state.regionBacklog ?? [])];
    expect(again.map(chunkId)).toContain(chunkId(entry.key));
    expect(state.prefetch.pending.size).toBe(WORLD_REGION.MAX_IN_FLIGHT);
  });
});
