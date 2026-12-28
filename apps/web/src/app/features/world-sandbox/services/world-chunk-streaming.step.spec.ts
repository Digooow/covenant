import { DEFAULT_WORLD_MAP_ID, getWorldMapLayout } from '@covenant/shared';
import type { LoadedChunk, ReadyChunkPayload, StreamerContext } from './world-chunk-assembly';
import { createChunkPrefetch } from './world-chunk-prefetch';
import { WORLD_REGION } from './world-chunk-region';
import { primeSpawnChunk, syncChunksAround } from './world-chunk-streaming.step';
import { type StreamerState, WORLD_STREAMING } from './world-chunk-streamer.model';
import type { WorldGenChunkResult, WorldGenPool } from './world-gen.pool';
import { type ChunkKey, chunkId, chunkKeyAt } from './world-hex-chunk.model';
import type { WorldSceneryBatcher } from './world-scenery-batcher.view';
import { packScenery } from './world-scenery-pack.model';
import { worldChunkSize } from './world-view-profile.model';

const layout = getWorldMapLayout(DEFAULT_WORLD_MAP_ID);
const EMPTY_PACKED = packScenery([]);

interface QueuedChunk {
  readonly key: ChunkKey;
  readonly onDone: (result: WorldGenChunkResult) => void;
  readonly onFailure?: (reason: string) => void;
  readonly cancel: ReturnType<typeof vi.fn>;
}

function loadedAt(key: ChunkKey): LoadedChunk {
  return {
    key,
    ground: [],
    heightField: {} as never,
    packed: EMPTY_PACKED,
    colliders: [],
    nearActive: true,
    hasSceneryColliders: true,
  };
}

function setup(options: { readonly flushed?: number; readonly region?: boolean } = {}) {
  const queued: QueuedChunk[] = [];
  const enqueueChunk: WorldGenPool['enqueueChunk'] = (_mapId, key, priority, onDone, onFailure) => {
    // A região guardada pede em segundo plano; estes testes olham só o raio da tela.
    if (!options.region && priority >= WORLD_REGION.PRIORITY_BASE) return vi.fn();
    const cancel = vi.fn();
    queued.push({ key, onDone, onFailure, cancel });
    return cancel;
  };
  const far = {
    follow: vi.fn(),
    markChunkChanged: vi.fn(),
    isSettled: vi.fn(() => false),
    setRealCoverage: vi.fn(),
  };
  const drawn = { version: 0 };
  const batcher = {
    flush: vi.fn(() => options.flushed ?? 0),
    setFocus: vi.fn(() => false),
    pendingCount: vi.fn(() => 0),
    drawnVersion: vi.fn(() => drawn.version),
    drawnChunks: vi.fn(() => [{ cx: 0, cz: 0 }]),
  };
  const state = {
    context: { layout } as StreamerContext,
    pool: { isActive: () => true, queuedJobs: () => 0, enqueueChunk } as unknown as WorldGenPool,
    viewRadiusChunks: 1,
    batcher: batcher as unknown as WorldSceneryBatcher,
    loaded: new Map<string, LoadedChunk>(),
    pending: new Map<string, () => void>(),
    failedRetryAt: new Map<string, number>(),
    readyQueue: [] as ReadyChunkPayload[],
    readyHead: { value: 0 },
    far: far as unknown as StreamerState['far'],
    perf: { chunkBuildsTotal: 0, lastChunkMs: 0, maxChunkMs: 0, lastColliderMs: 0 },
    lastX: 0,
    lastZ: 0,
    headingX: 0,
    headingZ: 1,
    idleCenter: null as ChunkKey | null,
    wantedAround: (center: ChunkKey) => [center, { cx: center.cx + 1, cz: center.cz }],
    realCoverage: { version: -1, cx: Number.NaN, cz: Number.NaN },
    prefetch: createChunkPrefetch(),
  } satisfies StreamerState;
  return { state, queued, far, batcher, drawn };
}

describe('world chunk streaming step', () => {
  it('tells the horizon which chunks already show real trees, only when that changes', () => {
    const { state, far, drawn } = setup();
    syncChunksAround(state, 0, 0);
    expect(far.setRealCoverage).toHaveBeenCalledTimes(1);
    syncChunksAround(state, 0, 0);
    expect(far.setRealCoverage).toHaveBeenCalledTimes(1);
    drawn.version = 1;
    syncChunksAround(state, 0, 0);
    expect(far.setRealCoverage).toHaveBeenCalledTimes(2);
  });

  it('asks the workers once for every wanted chunk', () => {
    const { state, queued } = setup();
    const center = chunkKeyAt(layout, 0, 0);
    state.loaded.set(chunkId(center), loadedAt(center));
    syncChunksAround(state, 0, 0);
    syncChunksAround(state, 0, 0);
    expect(queued.map((entry) => entry.key)).toEqual([{ cx: center.cx + 1, cz: center.cz }]);
    expect(state.pending.size).toBe(1);
  });

  it('skips the wanted-chunk scan while the hero stays on the same chunk', () => {
    const { state } = setup();
    const wanted = vi.fn(state.wantedAround);
    const tracked = { ...state, wantedAround: wanted };
    syncChunksAround(tracked, 0, 0);
    syncChunksAround(tracked, 0, 0);
    syncChunksAround(tracked, 0, 0);
    expect(wanted).toHaveBeenCalledTimes(1);
  });

  it('queues a finished worker chunk for the next frame', () => {
    const { state, queued } = setup();
    const center = chunkKeyAt(layout, 0, 0);
    state.loaded.set(chunkId(center), loadedAt(center));
    primeSpawnChunk(state, 0, 0);
    const [entry] = queued;
    if (!entry) throw new Error('expected a queued chunk');
    entry.onDone({ surface: {}, heightField: {}, scenery: [] } as unknown as WorldGenChunkResult);
    expect(state.pending.size).toBe(0);
    expect(state.readyQueue).toHaveLength(1);
    expect(state.readyQueue[0]?.id).toBe(chunkId(entry.key));
  });

  it('drops a failed chunk from pending and asks again only after the retry cooldown', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const now = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    const { state, queued } = setup();
    const center = chunkKeyAt(layout, 0, 0);
    state.loaded.set(chunkId(center), loadedAt(center));
    syncChunksAround(state, 0, 0);
    const [entry] = queued;
    if (!entry?.onFailure) throw new Error('expected a queued chunk with a failure handler');

    entry.onFailure('boom');
    expect(state.pending.size).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);

    syncChunksAround(state, 0, 0);
    expect(queued).toHaveLength(1);

    now.mockReturnValue(1_000 + WORLD_STREAMING.FAILED_CHUNK_RETRY_MS);
    syncChunksAround(state, 0, 0);
    expect(queued).toHaveLength(2);
    expect(queued[1]?.key).toEqual(entry.key);
    expect(state.failedRetryAt.size).toBe(0);
    now.mockRestore();
    warn.mockRestore();
  });

  it('does not skip an idle frame once a failed chunk is due for retry', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const { state, queued, far } = setup();
    far.isSettled.mockReturnValue(true);
    const center = chunkKeyAt(layout, 0, 0);
    state.loaded.set(chunkId(center), loadedAt(center));
    syncChunksAround(state, 0, 0);
    queued[0]?.onFailure?.('boom');
    syncChunksAround(state, 0, 0);
    expect(state.idleCenter).toEqual(center);

    now.mockReturnValue(WORLD_STREAMING.FAILED_CHUNK_RETRY_MS);
    syncChunksAround(state, 0, 0);
    expect(queued).toHaveLength(2);
    vi.restoreAllMocks();
  });

  it('lets the far rings keep streaming when the frame budget has room', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      const quiet = setup();
      const center = chunkKeyAt(layout, 0, 0);
      quiet.state.loaded.set(chunkId(center), loadedAt(center));
      syncChunksAround(quiet.state, 0, 0);
      expect(quiet.far.follow).toHaveBeenCalledWith(center, true, {
        headingX: 0,
        headingZ: 1,
        fastFlight: false,
      });

      const busy = setup({ flushed: 1 });
      busy.state.loaded.set(chunkId(center), loadedAt(center));
      syncChunksAround(busy.state, 0, 0);
      expect(busy.far.follow).toHaveBeenCalledWith(center, true, {
        headingX: 0,
        headingZ: 1,
        fastFlight: false,
      });
    } finally {
      now.mockRestore();
    }
  });

  it('primes the spawn chunk and starts the far rings around it', () => {
    const { state, far, batcher } = setup();
    const center = chunkKeyAt(layout, 10, 20);
    state.loaded.set(chunkId(center), loadedAt(center));
    primeSpawnChunk(state, 10, 20);
    expect(state.lastX).toBe(10);
    expect(state.lastZ).toBe(20);
    expect(batcher.flush).toHaveBeenCalledWith(1);
    expect(far.follow).toHaveBeenCalledWith(center);
  });

  it('in fast flight asks early for chunks ahead and builds them from the early result', () => {
    const { state, queued } = setup({ region: true });
    const center = chunkKeyAt(layout, 0, 0);
    state.loaded.set(chunkId(center), loadedAt(center));
    syncChunksAround(state, 0, 0, true);
    const early = queued.find((entry) => entry.key.cz - center.cz > 1);
    if (!early) throw new Error('expected an early request');
    early.onDone({ surface: {}, heightField: {}, scenery: [] } as unknown as WorldGenChunkResult);
    expect(state.readyQueue).toHaveLength(0);
    const size = worldChunkSize(layout);
    const x = (early.key.cx + 0.5) * size.x;
    const z = (early.key.cz + 0.5) * size.z;
    expect(chunkKeyAt(layout, x, z)).toEqual(early.key);
    state.loaded.clear();
    const asked = queued.length;
    const handed: string[] = [];
    state.readyQueue.push = (...items: ReadyChunkPayload[]) => {
      handed.push(...items.map((item) => item.id));
      return 0;
    };
    syncChunksAround(state, x, z, true);
    expect(
      queued.some((entry, index) => index >= asked && chunkId(entry.key) === chunkId(early.key)),
    ).toBe(false);
    expect(handed).toContain(chunkId(early.key));
  });

  it('moves a chunk still queued in the background region to the front once it enters the radius', () => {
    const { state, queued } = setup({ region: true });
    state.headingX = 1;
    state.headingZ = 0;
    const center = chunkKeyAt(layout, 0, 0);
    state.loaded.set(chunkId(center), loadedAt(center));
    syncChunksAround(state, 0, 0);
    const far = queued.find(
      (entry) => entry.key.cx === center.cx + 2 && entry.key.cz === center.cz,
    );
    if (!far) throw new Error('expected a region request');
    const size = worldChunkSize(layout);
    const asked = queued.length;
    syncChunksAround(state, (center.cx + 1.5) * size.x, (center.cz + 0.5) * size.z);
    expect(far.cancel).toHaveBeenCalled();
    expect(queued.slice(asked).some((entry) => chunkId(entry.key) === chunkId(far.key))).toBe(true);
  });

  it('rebuilds the plants when the hero climbs in place, even with nothing else to do', () => {
    const { state, far, batcher } = setup();
    const center = chunkKeyAt(layout, 0, 0);
    for (const key of state.wantedAround(center)) state.loaded.set(chunkId(key), loadedAt(key));
    far.isSettled.mockReturnValue(true);
    const climbTo = (focusY: number) =>
      syncChunksAround(state, 0, 0, false, { flying: true, speedMps: 0, focusY });
    climbTo(1);
    batcher.flush.mockClear();
    climbTo(1);
    expect(batcher.flush).not.toHaveBeenCalled();
    batcher.setFocus.mockReturnValue(true);
    climbTo(209);
    expect(batcher.flush).toHaveBeenCalled();
  });

  it('prefetches ahead in slow flight and skips cosmetic refocus in fast flight', () => {
    const { state, queued, batcher } = setup({ region: true });
    const center = chunkKeyAt(layout, 0, 0);
    state.loaded.set(chunkId(center), loadedAt(center));
    syncChunksAround(state, 0, 0, false, { flying: true, speedMps: 14, focusY: 12, eyeY: 30 });
    expect(batcher.setFocus).toHaveBeenCalledWith(0, 0, false, 12, 30);
    expect(queued.some((entry) => entry.key.cz - center.cz > 1)).toBe(true);

    batcher.setFocus.mockClear();
    syncChunksAround(state, 10, 0, true, { flying: true, speedMps: 120, focusY: 210 });
    expect(batcher.setFocus).toHaveBeenCalledWith(10, 0, true, 210, undefined);
  });

  it('throttles worker concurrency and pauses speculative region sync under CPU pressure', () => {
    const pressure = { value: 'serious' as 'serious' | 'critical' };
    const { state, queued, batcher } = setup({ region: true });
    const setMaxActiveWorkers = vi.fn();
    const pressuredState: StreamerState = {
      ...state,
      readCpuPressure: () => pressure.value,
      batcher: { ...batcher, removeChunk: vi.fn() } as unknown as WorldSceneryBatcher,
      pool: { ...state.pool, setMaxActiveWorkers } as unknown as WorldGenPool,
    };
    const center = chunkKeyAt(layout, 0, 0);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        const key = { cx: center.cx + dx, cz: center.cz + dz };
        pressuredState.loaded.set(chunkId(key), loadedAt(key));
      }
    }

    syncChunksAround(pressuredState, 0, 0, false, { flying: true, speedMps: 80 });
    expect(setMaxActiveWorkers).toHaveBeenLastCalledWith(3);

    const beforeRegion = queued.length;
    pressuredState.regionCenter = null;
    syncChunksAround(pressuredState, 0, 0, false, { flying: false, speedMps: 0 });
    expect(queued).toHaveLength(beforeRegion);

    pressure.value = 'critical';
    pressuredState.enqueuedCenter = null;
    syncChunksAround(pressuredState, 0, 0, false, { flying: true, speedMps: 80 });
    expect(setMaxActiveWorkers).toHaveBeenLastCalledWith(2);
  });
});
