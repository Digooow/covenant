import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import { describe, expect, it, vi } from 'vitest';
import type { LoadedChunk, ReadyChunkPayload, StreamerContext } from './world-chunk-assembly';
import {
  WORLD_PREFETCH,
  createChunkPrefetch,
  memoryRadiusOf,
  regionRadiusOf,
} from './world-chunk-prefetch';
import { WORLD_REGION, syncRegion } from './world-chunk-region';
import type { StreamerState } from './world-chunk-streamer.model';
import type { WorldGenChunkResult, WorldGenPool } from './world-gen.pool';
import { type ChunkKey, chunkId, createWantedChunksReader } from './world-hex-chunk.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const RESULT = { surface: {}, heightField: {}, scenery: [] } as unknown as WorldGenChunkResult;
const VIEW = 6;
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
  it('keeps a bounded region beyond the screen radius, up to the configured extra', () => {
    expect(regionRadiusOf({ viewRadiusChunks: 8 })).toBe(10);
    expect(regionRadiusOf({ viewRadiusChunks: 2 })).toBe(4);
    expect(regionRadiusOf({ viewRadiusChunks: 12 })).toBe(14);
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

  it('keeps only the band next to the screen in memory, the rest only on disk', () => {
    const { state, pool, queued } = setup();
    syncRegion(state, { cx: 0, cz: 0 }, pool);
    for (let index = 0; index < queued.length; index += 1) queued[index]?.onDone(RESULT);
    const band = (memoryRadiusOf(state) * 2 + 1) ** 2 - (VIEW * 2 + 1) ** 2;
    expect(state.readyQueue).toHaveLength(0);
    expect(state.prefetch.pending.size).toBe(0);
    expect(state.prefetch.cached.size).toBe(band);
    expect(state.prefetch.onDisk.size).toBe(queued.length - band);
  });

  it('follows the hero: far chunks on disk are not generated again, near ones come back to memory', () => {
    const { state, pool, queued } = setup();
    syncRegion(state, { cx: 0, cz: 0 }, pool);
    for (let index = 0; index < queued.length; index += 1) queued[index]?.onDone(RESULT);
    const first = queued.length;
    const moved = { cx: 0, cz: 3 };
    state.enqueuedCenter = moved;
    syncRegion(state, moved, pool);
    for (let index = first; index < queued.length; index += 1) queued[index]?.onDone(RESULT);
    const again = queued.slice(first).map((entry) => entry.key);
    // A borda nova da região (gerada) e a faixa perto que estava só no disco (lida de volta).
    expect(again.some((key) => ring(key, moved) === REGION)).toBe(true);
    expect(again.some((key) => ring(key, moved) <= memoryRadiusOf(state))).toBe(true);
    // Nada que já estava na memória é pedido de novo (o raio da tela antigo não está montado aqui).
    const old = { cx: 0, cz: 0 };
    expect(
      again.every((key) => ring(key, old) > memoryRadiusOf(state) || ring(key, old) <= VIEW),
    ).toBe(true);
    expect(state.prefetch.cached.has(chunkId({ cx: 0, cz: 3 + memoryRadiusOf(state) }))).toBe(true);
    expect(state.prefetch.onDisk.has(chunkId({ cx: 0, cz: 3 - REGION }))).toBe(true);
    expect(state.prefetch.onDisk.has(chunkId({ cx: 0, cz: -REGION }))).toBe(false);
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

  it('scales parallel region requests when idle with many workers and throttles back under urgent load', () => {
    const { state, pool, queued } = setup();
    const idlePool = {
      ...pool,
      workerCount: () => 10,
      queuedJobs: () => 0,
    } as unknown as WorldGenPool;
    (state as { far?: { isSettled: () => boolean } }).far = { isSettled: () => true };

    syncRegion(state, { cx: 0, cz: 0 }, idlePool);
    expect(queued).toHaveLength(WORLD_REGION.MAX_IDLE_IN_FLIGHT);

    // Trabalho urgente ativo: recua imediatamente para MAX_IN_FLIGHT ao repor a fila.
    state.pending.set('0:0', () => undefined);
    queued[0]?.onDone(RESULT);
    expect(state.prefetch.pending.size).toBe(WORLD_REGION.MAX_IDLE_IN_FLIGHT - 1);
    expect(queued).toHaveLength(WORLD_REGION.MAX_IDLE_IN_FLIGHT);

    // Terreno distante não assentado também mantém o teto em 1.
    state.pending.clear();
    (state as { far?: { isSettled: () => boolean } }).far = { isSettled: () => false };
    queued[1]?.onDone(RESULT);
    expect(queued).toHaveLength(WORLD_REGION.MAX_IDLE_IN_FLIGHT);
  });
});
