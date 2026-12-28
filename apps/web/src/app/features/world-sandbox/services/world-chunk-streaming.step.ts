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
import { releaseDueRetries, resolveWorkerConcurrencyLimit } from './world-chunk-schedule.model';
import { WORLD_PREFETCH, prefetchAhead, takePrefetched } from './world-chunk-prefetch';
import { syncRegion } from './world-chunk-region';
import {
  type StreamerState,
  WORLD_STREAMING,
  type WorldFollowMotion,
} from './world-chunk-streamer.model';
import type { WorldGenChunkResult, WorldGenPool } from './world-gen.pool';
import { type ChunkKey, chunkId, chunkKeyAt } from './world-hex-chunk.model';
import type { FocusPoint } from './world-scenery-focus';

const MS_PER_SECOND = 1_000;

function syncWorkerConcurrency(state: StreamerState, pool: WorldGenPool, fast: boolean): void {
  const limit = resolveWorkerConcurrencyLimit({
    isWarmup: state.loaded.size < WORLD_STREAMING.WARMUP_CHUNKS,
    fastFlight: fast,
    pendingUrgent: state.pending.size,
    hasBacklog: state.prefetch.pending.size > 0 || pool.queuedJobs() > 0,
    pressure: state.readCpuPressure?.() ?? 'unavailable',
  });
  pool.setMaxActiveWorkers?.(limit);
}

/** Tira o pedaço de `pending` e agenda nova tentativa depois da espera de falha. */
function markChunkFailed(state: StreamerState, id: string, reason: string): void {
  state.pending.delete(id);
  state.failedRetryAt.set(id, performance.now() + WORLD_STREAMING.FAILED_CHUNK_RETRY_MS);
  const retrySeconds = WORLD_STREAMING.FAILED_CHUNK_RETRY_MS / MS_PER_SECOND;
  console.warn(
    `[WorldChunkStreamer] Falha ao gerar o pedaço ${id} (${reason}); nova tentativa em ${retrySeconds} s.`,
  );
}

export function enqueueWantedChunks(
  state: StreamerState,
  center: ChunkKey,
  pool: WorldGenPool,
  force: boolean,
): void {
  // Sem isso, cada quadro com pedaço pendente montava a string de todos os
  // pedaços do raio só para descobrir que já estavam pedidos.
  if (!force && isSameChunk(state.enqueuedCenter ?? null, center)) return;
  for (const key of state.wantedAround(center)) {
    const id = chunkId(key);
    if (state.loaded.has(id) || state.pending.has(id) || state.failedRetryAt.has(id)) continue;
    // Pedido antecipado (região ou voo) ainda na fila, atrás da grama: o pedaço entrou no raio,
    // então sai de lá e vai para a frente da fila com a prioridade normal.
    const early = state.prefetch.pending.get(id);
    if (early) {
      early.cancel();
      state.prefetch.pending.delete(id);
    }
    const stored = takePrefetched(state.prefetch, id);
    if (stored) {
      state.readyQueue.push(stored);
      continue;
    }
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
          ...(result.packedScenery ? { packedScenery: result.packedScenery } : {}),
          scenery: result.scenery ?? [],
        });
      },
      (reason) => markChunkFailed(state, id, reason),
    );
    state.pending.set(id, cancel);
  }
  state.enqueuedCenter = center;
}

function resolveApplyLimit(loadedSize: number, fastFlight: boolean): number {
  if (loadedSize < WORLD_STREAMING.WARMUP_CHUNKS) return WORLD_STREAMING.WARMUP_APPLIES_PER_FRAME;
  if (fastFlight) return WORLD_STREAMING.FAST_FLIGHT_BUILDS_PER_FRAME;
  return WORLD_STREAMING.BUILDS_PER_FRAME;
}

/** Monta até o limite do quadro os pedaços que os workers já entregaram. */
function applyPooledChunks(
  state: StreamerState,
  center: ChunkKey,
  startedAt: number,
  fastFlight: boolean,
): boolean {
  const applyLimit = resolveApplyLimit(state.loaded.size, fastFlight);
  const frameBudgetMs = fastFlight
    ? WORLD_STREAMING.FAST_FLIGHT_FRAME_BUDGET_MS
    : WORLD_STREAMING.FRAME_BUDGET_MS;
  const unloadLimit = state.viewRadiusChunks + WORLD_STREAMING.UNLOAD_MARGIN_CHUNKS;
  let appliedAny = false;
  for (let i = 0; i < applyLimit; i += 1) {
    if (i > 0 && performance.now() - startedAt >= frameBudgetMs) break;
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

function applyChunkStep(
  state: StreamerState,
  center: ChunkKey,
  startedAt: number,
  flags: {
    readonly retryDue: boolean;
    readonly prefetch: boolean;
    readonly flying: boolean;
    readonly fastFlight: boolean;
    readonly speedMps: number;
  },
): boolean {
  if (state.pool?.isActive()) {
    syncWorkerConcurrency(state, state.pool, flags.fastFlight);
    enqueueWantedChunks(state, center, state.pool, flags.retryDue);
    if (flags.prefetch) prefetchAhead(state, center, state.pool, flags.speedMps, flags.flying);
    return applyPooledChunks(state, center, startedAt, flags.fastFlight);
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

/**
 * Avisa os cartazes do horizonte quais pedaços já têm a natureza de verdade na
 * tela: o cartaz some no mesmo quadro em que a árvore aparece, nunca antes.
 */
function syncRealCoverage(state: StreamerState, center: ChunkKey): void {
  const version = state.batcher.drawnVersion();
  const last = state.realCoverage;
  if (last.version === version && last.cx === center.cx && last.cz === center.cz) return;
  state.far.setRealCoverage(center, state.batcher.drawnChunks());
  state.context.fixedRegion?.setDrawn(state.batcher.drawnChunks());
  last.version = version;
  last.cx = center.cx;
  last.cz = center.cz;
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
    !(state.batcher.hasAsyncWork?.() ?? false) &&
    state.far.isSettled()
  );
}

function isSameNearSync(
  prev: StreamerState['nearSync'],
  center: ChunkKey,
  skip: boolean,
  loaded: number,
): boolean {
  return (
    prev?.cx === center.cx && prev.cz === center.cz && prev.skip === skip && prev.loaded === loaded
  );
}

function syncNearStateIfNeeded(
  state: StreamerState,
  center: ChunkKey,
  didHeavyWork: boolean,
  skip: boolean,
): boolean {
  if (didHeavyWork) {
    state.nearSync = undefined;
    return true;
  }
  if (isSameNearSync(state.nearSync, center, skip, state.loaded.size)) return false;
  const changed = syncOneChunkNearState({
    context: state.context,
    batcher: state.batcher,
    loaded: state.loaded,
    perf: state.perf,
    center,
    activeRadiusChunks: WORLD_STREAMING.ACTIVE_PHYSICS_RADIUS_CHUNKS,
    skipSceneryColliders: skip,
  });
  if (!changed) state.nearSync = { cx: center.cx, cz: center.cz, skip, loaded: state.loaded.size };
  return changed;
}

function resolveStreamingBudget(motion: WorldFollowMotion | undefined, skipColliders: boolean) {
  const speedMps = motion?.speedMps ?? 0;
  const isFlying = motion?.flying === true;
  const fastFlight = isFlying && speedMps >= WORLD_STREAMING.FAST_FLIGHT_SPEED_MPS;
  return {
    speedMps,
    eyeY: motion?.eyeY,
    flying: isFlying,
    fastFlight,
    prefetch: isFlying || skipColliders || speedMps >= WORLD_PREFETCH.GROUND_FAST_SPEED_MPS,
    frameBudgetMs: fastFlight
      ? WORLD_STREAMING.FAST_FLIGHT_FRAME_BUDGET_MS
      : WORLD_STREAMING.FRAME_BUDGET_MS,
    maxUnloads: fastFlight
      ? WORLD_STREAMING.FAST_FLIGHT_UNLOADS_PER_FRAME
      : WORLD_STREAMING.UNLOADS_PER_FRAME,
  };
}

/** Subir parado no mesmo ponto também troca a versão das plantas: o quadro não pode ser pulado. */
function followFocus(state: StreamerState, hero: FocusPoint, fast: boolean, eyeY?: number): void {
  if (state.batcher.setFocus(hero.x, hero.z, fast, hero.y, eyeY)) state.idleCenter = null;
}

export function syncChunksAround(
  state: StreamerState,
  x: number,
  z: number,
  skipSceneryColliders?: boolean,
  motion?: WorldFollowMotion,
): void {
  const skipColliders = skipSceneryColliders ?? false;
  updateHeading(state, x, z);
  const center = chunkKeyAt(state.context.layout, x, z);
  const budget = resolveStreamingBudget(motion, skipColliders);
  followFocus(state, { x, y: motion?.focusY, z }, budget.fastFlight, budget.eyeY);
  const retryDue = releaseDueRetries(state.failedRetryAt);
  if (!retryDue && canSkipFrame(state, center)) return;
  const startedAt = performance.now();
  let didHeavyWork = applyChunkStep(state, center, startedAt, { retryDue, ...budget });
  const didUnload = unloadDistantChunks({
    loaded: state.loaded,
    pending: state.pending,
    batcher: state.batcher,
    onFarChanged: (key) => state.far.markChunkChanged(key),
    physicsClient: state.context.physicsClient,
    terrainPool: state.context.terrainPool,
    center,
    limitChunks: state.viewRadiusChunks + WORLD_STREAMING.UNLOAD_MARGIN_CHUNKS,
    maxUnloads: state.pool?.isActive() ? budget.maxUnloads : Number.POSITIVE_INFINITY,
  });
  if (didUnload) didHeavyWork = true;
  didHeavyWork = syncNearStateIfNeeded(state, center, didHeavyWork, skipColliders);
  const hasBudget = () => performance.now() - startedAt < budget.frameBudgetMs;
  const remainingBudget = () => budget.frameBudgetMs - (performance.now() - startedAt);
  const flushed =
    !didHeavyWork || hasBudget()
      ? state.batcher.flush(WORLD_STREAMING.SCENERY_FLUSHES_PER_FRAME, remainingBudget())
      : 0;
  syncRealCoverage(state, center);
  const quiet = !didHeavyWork && flushed === 0;
  state.far.follow(center, quiet || hasBudget(), {
    headingX: state.headingX,
    headingZ: state.headingZ,
    fastFlight: budget.fastFlight,
  });
  state.idleCenter = quiet ? center : null;
  // Depois do trabalho do quadro: só pede (na troca de pedaço) o que falta da região guardada.
  if (state.pool?.isActive()) syncRegion(state, center, state.pool);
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
  const flushInitial = state.batcher.flushSync ?? state.batcher.flush;
  flushInitial(1);
  syncRealCoverage(state, center);
  if (state.pool?.isActive()) enqueueWantedChunks(state, center, state.pool, true);
  state.far.follow(center);
}
