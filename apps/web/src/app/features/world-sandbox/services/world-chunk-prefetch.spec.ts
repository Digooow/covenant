import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { describe, expect, it, vi } from 'vitest';
import type { LoadedChunk, ReadyChunkPayload, StreamerContext } from './world-chunk-assembly';
import {
  WORLD_PREFETCH,
  cancelPrefetch,
  createChunkPrefetch,
  prefetchAhead,
  takePrefetched,
} from './world-chunk-prefetch';
import type { StreamerState } from './world-chunk-streamer.model';
import type { WorldGenChunkResult, WorldGenPool } from './world-gen.pool';
import { type ChunkKey, chunkId, createWantedChunksReader } from './world-hex-chunk.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const RESULT = { surface: {}, heightField: {}, scenery: [] } as unknown as WorldGenChunkResult;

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
    viewRadiusChunks: 1,
    loaded: new Map<string, LoadedChunk>(),
    pending: new Map<string, () => void>(),
    failedRetryAt: new Map<string, number>(),
    readyQueue: [] as ReadyChunkPayload[],
    headingX: 0,
    headingZ: 1,
    enqueuedCenter: { cx: 0, cz: 0 } as ChunkKey | null,
    wantedAround: createWantedChunksReader(1),
    prefetch: createChunkPrefetch(),
  } as unknown as StreamerState;
  return { state, pool, queued };
}

describe('world chunk prefetch', () => {
  const center = { cx: 0, cz: 0 };

  it('asks the workers early for the band entering ahead, behind the normal radius', () => {
    const { state, pool, queued } = setup();
    prefetchAhead(state, center, pool);
    expect(queued.length).toBeGreaterThan(0);
    expect(queued.every((entry) => entry.key.cz > 1)).toBe(true);
    expect(queued.every((entry) => entry.priority >= WORLD_PREFETCH.PRIORITY_BASE)).toBe(true);
    prefetchAhead(state, center, pool);
    expect(state.prefetch.pending.size).toBe(queued.length);
  });

  it('keeps an early result until the chunk enters the radius, then hands it over once', () => {
    const { state, pool, queued } = setup();
    prefetchAhead(state, center, pool);
    const [first] = queued;
    if (!first) throw new Error('expected a prefetch');
    first.onDone(RESULT);
    const id = chunkId(first.key);
    expect(state.readyQueue).toHaveLength(0);
    expect(takePrefetched(state.prefetch, id)?.key).toEqual(first.key);
    expect(takePrefetched(state.prefetch, id)).toBeUndefined();
  });

  it('sends a late result straight to assembly when the chunk is already wanted', () => {
    const { state, pool, queued } = setup();
    prefetchAhead(state, center, pool);
    const [first] = queued;
    if (!first) throw new Error('expected a prefetch');
    state.enqueuedCenter = first.key;
    first.onDone(RESULT);
    expect(state.readyQueue.map((payload) => payload.key)).toEqual([first.key]);
  });

  it('drops requests left off the path after a turn and forces a rescan on failure', () => {
    const { state, pool, queued } = setup();
    prefetchAhead(state, center, pool);
    const [first] = queued;
    first?.onFailure?.('boom');
    expect(state.enqueuedCenter).toBeNull();
    state.headingX = 0;
    state.headingZ = -1;
    prefetchAhead(state, { cx: 0, cz: -3 }, pool);
    expect(queued.some((entry) => entry.cancel.mock.calls.length > 0)).toBe(true);
    cancelPrefetch(state.prefetch);
    expect(state.prefetch.pending.size).toBe(0);
  });

  it('skips chunks already loaded or asked for', () => {
    const { state, pool, queued } = setup();
    const ahead = { cx: 0, cz: 5 };
    state.loaded.set(chunkId(ahead), {} as LoadedChunk);
    prefetchAhead(state, center, pool);
    expect(queued.some((entry) => entry.key.cx === 0 && entry.key.cz === 5)).toBe(false);
  });

  it('scales look-ahead horizon dynamically with flight speed up to MAX_AHEAD_CHUNKS', () => {
    const { state, pool, queued } = setup();
    prefetchAhead(state, center, pool, 400);
    const maxCz = Math.max(...queued.map((entry) => entry.key.cz));
    expect(maxCz).toBeGreaterThan(WORLD_PREFETCH.AHEAD_CHUNKS + 1);
    expect(maxCz).toBeLessThanOrEqual(WORLD_PREFETCH.MAX_AHEAD_CHUNKS + 1);
    // Corredor contínuo sem buracos entre o raio atual (1) e o alvo distante.
    const centerColumn = new Set(
      queued.filter((entry) => entry.key.cx === 0).map((entry) => entry.key.cz),
    );
    expect(centerColumn.has(2)).toBe(true);
    expect(centerColumn.has(3)).toBe(true);
    expect(centerColumn.has(4)).toBe(true);
  });

  it('replans inside the same chunk on sharp heading turns and supports fast ground prefetch', () => {
    const { state, pool, queued } = setup();
    prefetchAhead(state, center, pool, 14, false);
    expect(queued.length).toBeGreaterThan(0);
    const initialCount = queued.length;
    expect(queued.every((entry) => entry.key.cz > 1 && entry.key.cz <= 5)).toBe(true);
    // Vira 90 graus no mesmo chunk: deve replanejar imediatamente para o novo rumo (+X).
    state.headingX = 1;
    state.headingZ = 0;
    prefetchAhead(state, center, pool, 14, false);
    expect(queued.length).toBeGreaterThan(initialCount);
    expect(queued.some((entry) => entry.key.cx > 1)).toBe(true);
    // Inverte para -Z: pedidos antigos ao norte (+Z) saem da fila.
    state.headingX = 0;
    state.headingZ = -1;
    prefetchAhead(state, center, pool, 14, false);
    expect(queued.some((entry) => entry.cancel.mock.calls.length > 0)).toBe(true);
  });
});
