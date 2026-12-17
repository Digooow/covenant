import {
  type LoadedChunk,
  type ReadyChunkPayload,
  type StreamerContext,
  type StreamerPerfCounters,
  applyReadyChunk,
  assembleChunkOnMainThread,
  chunkPriority,
  generateChunkSyncPayload,
  isNearActive,
  recordChunkBuild,
  syncOneChunkNearState,
  unloadDistantChunks,
  updateHeading,
} from './world-chunk-assembly';
import type { createWorldFarTerrain } from './world-far-terrain';
import type { WorldGenChunkResult, WorldGenPool } from './world-gen.pool';
import { type ChunkKey, chunkId, chunkKeyAt } from './world-hex-chunk.model';
import type { WorldSceneryBatcher } from './world-scenery-batcher.view';

export const WORLD_STREAMING = {
  VIEW_RADIUS_CHUNKS: 2,
  UNLOAD_MARGIN_CHUNKS: 1,
  ACTIVE_PHYSICS_RADIUS_CHUNKS: 1,
  BUILDS_PER_FRAME: 1,
  WARMUP_CHUNKS: 9,
  WARMUP_APPLIES_PER_FRAME: 1,
  FRAME_BUDGET_MS: 2,
  SCENERY_FLUSHES_PER_FRAME: 1,
  TREE_FADE_BAND_M: 44,
  TREE_FADE_WIDE_END_M: 185,
  TREE_FADE_BASE_END_M: 120,
} as const;

export interface StreamerState {
  readonly context: StreamerContext;
  readonly pool: WorldGenPool | null;
  readonly viewRadiusChunks: number;
  readonly batcher: WorldSceneryBatcher;
  readonly loaded: Map<string, LoadedChunk>;
  readonly pending: Map<string, () => void>;
  readonly readyQueue: ReadyChunkPayload[];
  readonly far: ReturnType<typeof createWorldFarTerrain>;
  readonly perf: StreamerPerfCounters;
  lastX: number;
  lastZ: number;
  headingX: number;
  headingZ: number;
  readonly wantedAround: (center: ChunkKey) => readonly ChunkKey[];
}

function enqueueWantedChunks(state: StreamerState, center: ChunkKey, pool: WorldGenPool): void {
  for (const key of state.wantedAround(center)) {
    const id = chunkId(key);
    if (state.loaded.has(id) || state.pending.has(id)) continue;
    const priority = chunkPriority(center, key, { x: state.headingX, z: state.headingZ });
    const cancel = pool.enqueueChunk(
      state.context.layout.mapId,
      key,
      priority,
      (result: WorldGenChunkResult) => {
        state.pending.delete(id);
        if (state.loaded.has(id)) return;
        state.readyQueue.push({
          id,
          key,
          surface: result.surface,
          heightField: result.heightField,
          scenery: result.scenery,
        });
      },
    );
    state.pending.set(id, cancel);
  }
}

function applyChunkStep(state: StreamerState, center: ChunkKey): boolean {
  if (state.pool?.isActive()) {
    enqueueWantedChunks(state, center, state.pool);
    const applyLimit =
      state.loaded.size < WORLD_STREAMING.WARMUP_CHUNKS
        ? WORLD_STREAMING.WARMUP_APPLIES_PER_FRAME
        : WORLD_STREAMING.BUILDS_PER_FRAME;
    const unloadLimit = state.viewRadiusChunks + WORLD_STREAMING.UNLOAD_MARGIN_CHUNKS;
    let appliedAny = false;
    for (let i = 0; i < applyLimit; i += 1) {
      const applied = applyReadyChunk({
        context: state.context,
        batcher: state.batcher,
        loaded: state.loaded,
        readyQueue: state.readyQueue,
        perf: state.perf,
        center,
        unloadLimit,
        activeRadiusChunks: WORLD_STREAMING.ACTIVE_PHYSICS_RADIUS_CHUNKS,
        onFarChanged: (key) => state.far.markChunkChanged(key),
      });
      if (!applied) break;
      appliedAny = true;
    }
    return appliedAny;
  }
  for (const key of state.wantedAround(center)) {
    const id = chunkId(key);
    if (state.loaded.has(id)) continue;
    const payload = generateChunkSyncPayload(state.context.layout, key);
    const res = assembleChunkOnMainThread(state.context, state.batcher, payload, {
      near: isNearActive(center, key, WORLD_STREAMING.ACTIVE_PHYSICS_RADIUS_CHUNKS),
      attachNow: true,
    });
    state.loaded.set(id, res.chunk);
    recordChunkBuild(state.perf, res.totalMs, res.colliderMs);
    state.far.markChunkChanged(key);
    return true;
  }
  return false;
}

export function syncChunksAround(state: StreamerState, x: number, z: number): void {
  updateHeading(state, x, z);
  const center = chunkKeyAt(state.context.layout, x, z);
  let didHeavyWork = applyChunkStep(state, center);
  const didUnload = unloadDistantChunks({
    loaded: state.loaded,
    pending: state.pending,
    batcher: state.batcher,
    onFarChanged: (key) => state.far.markChunkChanged(key),
    center,
    limitChunks: state.viewRadiusChunks + WORLD_STREAMING.UNLOAD_MARGIN_CHUNKS,
    maxUnloads: state.pool?.isActive() ? 1 : Number.POSITIVE_INFINITY,
  });
  if (didUnload) didHeavyWork = true;
  if (!didHeavyWork) {
    didHeavyWork = syncOneChunkNearState({
      context: state.context,
      batcher: state.batcher,
      loaded: state.loaded,
      perf: state.perf,
      center,
      activeRadiusChunks: WORLD_STREAMING.ACTIVE_PHYSICS_RADIUS_CHUNKS,
    });
  }
  const flushed = didHeavyWork ? 0 : state.batcher.flush(WORLD_STREAMING.SCENERY_FLUSHES_PER_FRAME);
  state.far.follow(center, !didHeavyWork && flushed === 0);
}

export function primeSpawnChunk(state: StreamerState, x: number, z: number): void {
  state.lastX = x;
  state.lastZ = z;
  const center = chunkKeyAt(state.context.layout, x, z);
  const id = chunkId(center);
  if (!state.loaded.has(id)) {
    const payload = generateChunkSyncPayload(state.context.layout, center);
    const res = assembleChunkOnMainThread(state.context, state.batcher, payload, {
      near: true,
      attachNow: true,
    });
    state.loaded.set(id, res.chunk);
    recordChunkBuild(state.perf, res.totalMs, res.colliderMs);
    state.far.markChunkChanged(center);
  }
  state.batcher.flush(1);
  if (state.pool?.isActive()) enqueueWantedChunks(state, center, state.pool);
  state.far.follow(center);
}
