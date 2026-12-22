import {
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
import { type StreamerState, WORLD_STREAMING } from './world-chunk-streamer.model';
import type { WorldGenChunkResult, WorldGenPool } from './world-gen.pool';
import { type ChunkKey, chunkId, chunkKeyAt } from './world-hex-chunk.model';

/** Passo de cada quadro do streaming de pedaços: pedir, aplicar, descarregar e pular quadro ocioso. */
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

function applyChunkStep(state: StreamerState, center: ChunkKey, startedAt: number): boolean {
  if (state.pool?.isActive()) {
    enqueueWantedChunks(state, center, state.pool);
    const applyLimit =
      state.loaded.size < WORLD_STREAMING.WARMUP_CHUNKS
        ? WORLD_STREAMING.WARMUP_APPLIES_PER_FRAME
        : WORLD_STREAMING.BUILDS_PER_FRAME;
    const unloadLimit = state.viewRadiusChunks + WORLD_STREAMING.UNLOAD_MARGIN_CHUNKS;
    let appliedAny = false;
    for (let i = 0; i < applyLimit; i += 1) {
      if (i > 0 && performance.now() - startedAt >= WORLD_STREAMING.FRAME_BUDGET_MS) break;
      const applied = applyReadyChunk({
        context: state.context,
        batcher: state.batcher,
        loaded: state.loaded,
        readyQueue: state.readyQueue,
        readyHeadRef: state.readyHead,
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

function isSameChunk(a: ChunkKey | null, b: ChunkKey): boolean {
  return a !== null && a.cx === b.cx && a.cz === b.cz;
}

/** Mesmo pedaço do último quadro ocioso, sem filas e com o terreno distante assentado. */
function canSkipFrame(state: StreamerState, center: ChunkKey): boolean {
  return (
    isSameChunk(state.idleCenter, center) &&
    state.readyHead.value >= state.readyQueue.length &&
    state.pending.size === 0 &&
    state.batcher.pendingCount() === 0 &&
    state.far.isSettled()
  );
}

export function syncChunksAround(
  state: StreamerState,
  x: number,
  z: number,
  skipSceneryColliders = false,
): void {
  updateHeading(state, x, z);
  const center = chunkKeyAt(state.context.layout, x, z);
  state.batcher.setFocus(x, z);
  if (canSkipFrame(state, center)) return;
  const startedAt = performance.now();
  let didHeavyWork = applyChunkStep(state, center, startedAt);
  const didUnload = unloadDistantChunks({
    loaded: state.loaded,
    pending: state.pending,
    batcher: state.batcher,
    onFarChanged: (key) => state.far.markChunkChanged(key),
    center,
    limitChunks: state.viewRadiusChunks + WORLD_STREAMING.UNLOAD_MARGIN_CHUNKS,
    maxUnloads: state.pool?.isActive()
      ? WORLD_STREAMING.UNLOADS_PER_FRAME
      : Number.POSITIVE_INFINITY,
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
      skipSceneryColliders,
    });
  }
  const hasBudget = () => performance.now() - startedAt < WORLD_STREAMING.FRAME_BUDGET_MS;
  const flushed =
    !didHeavyWork || hasBudget()
      ? state.batcher.flush(WORLD_STREAMING.SCENERY_FLUSHES_PER_FRAME)
      : 0;
  const quiet = !didHeavyWork && flushed === 0;
  state.far.follow(center, quiet || hasBudget());
  state.idleCenter = quiet ? center : null;
}

export function primeSpawnChunk(state: StreamerState, x: number, z: number): void {
  state.idleCenter = null;
  state.lastX = x;
  state.lastZ = z;
  const center = chunkKeyAt(state.context.layout, x, z);
  state.batcher.setFocus(x, z);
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
