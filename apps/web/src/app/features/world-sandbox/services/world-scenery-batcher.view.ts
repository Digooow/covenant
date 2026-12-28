import { chunkId } from './world-hex-chunk.model';
import { buildRegionBatchBuffers } from './world-scenery-batch.model';
import type { SceneryBatchPool } from './world-scenery-batch.pool';
import {
  type BatcherState,
  applyRawRegionResult,
  collectRegionChunkMembers,
  countStructuralPending,
  createInitialBatcherState,
  disposeBatcherState,
  ensureCatalog,
  invalidateCatalog,
  nextRegionVersion,
  remountIfFocusMoved,
} from './world-scenery-batcher.apply';
import { type FocusPoint, movedEnough, regionNeedsRefocus } from './world-scenery-focus';
import { type PackedScenery, isPackedScenery, packScenery } from './world-scenery-pack.model';
import {
  dropStoredChunk,
  isNearRegionKey,
  moveStoredChunkRegion,
  pickClosestRegionKey,
  regionKeyFor,
  setStoredChunk,
  trunksOfPacked,
} from './world-scenery-region-index.util';
import type { SceneryPlacement } from './world-scenery.model';
import type { PlacementContext } from './world-scenery.view';

export interface WorldSceneryBatcher {
  readonly setChunk: (
    id: string,
    key: { readonly cx: number; readonly cz: number },
    placements: readonly SceneryPlacement[] | PackedScenery,
    near: boolean,
  ) => void;
  readonly setChunkNear: (id: string, near: boolean) => void;
  readonly setFocus: (
    x: number,
    z: number,
    skipRefocus?: boolean,
    y?: number,
    eyeY?: number,
  ) => boolean;
  readonly pendingCount: () => number;
  readonly hasAsyncWork?: () => boolean;
  readonly removeChunk: (id: string) => void;
  readonly markAllDirty: () => void;
  readonly flush: (maxRegions: number, budgetMs?: number) => number;
  readonly flushSync?: (maxRegions: number) => number;
  readonly objectCount: () => number;
  readonly drawnVersion: () => number;
  readonly drawnChunks: () => Iterable<{ readonly cx: number; readonly cz: number }>;
  readonly isChunkDrawn: (id: string) => boolean;
  readonly chunkPlacements: (key: {
    readonly cx: number;
    readonly cz: number;
  }) => readonly SceneryPlacement[] | undefined;
  readonly dispose: () => void;
}

function resolveRegionPriority(regionKey: string, structural: boolean): number {
  if (isNearRegionKey(regionKey)) return 0;
  return structural ? 10 : 50;
}

function rebuildRegionSync(state: BatcherState, regionKey: string): void {
  const catalog = ensureCatalog(state);
  const members = collectRegionChunkMembers(state, regionKey);
  const version = nextRegionVersion(state, regionKey);
  state.inFlight.delete(regionKey);
  state.batchPool?.cancelRegion(regionKey);
  const result = buildRegionBatchBuffers({
    regionKey,
    version,
    near: isNearRegionKey(regionKey),
    focus: state.focus,
    catalog: catalog.snapshot,
    chunks: members.packed,
  });
  applyRawRegionResult(state, result, catalog);
}

function dispatchRegionAsync(state: BatcherState, regionKey: string, structural: boolean): void {
  const pool = state.batchPool;
  if (!pool?.isActive()) {
    rebuildRegionSync(state, regionKey);
    return;
  }
  const catalog = ensureCatalog(state);
  const catVersion = catalog.snapshot.version;
  const members = collectRegionChunkMembers(state, regionKey);
  if (members.ids.length === 0) {
    rebuildRegionSync(state, regionKey);
    return;
  }
  const version = nextRegionVersion(state, regionKey);
  const focus = state.focus;
  state.inFlight.set(regionKey, { version, structural, focus });
  pool.requestRegion(
    {
      regionKey,
      version,
      near: isNearRegionKey(regionKey),
      focus,
      chunkIds: members.ids,
    },
    resolveRegionPriority(regionKey, structural),
    (result) => {
      const flight = state.inFlight.get(regionKey);
      if (flight?.version !== result.version) return;
      state.inFlight.delete(regionKey);
      const { structural: wanted } = flight;
      state.completed.push({ result, structural: wanted, catalogVersion: catVersion, focus });
    },
    () => {
      const flight = state.inFlight.get(regionKey);
      if (flight?.version !== version) return;
      state.inFlight.delete(regionKey);
      (flight.structural ? state.dirty : state.refocusDirty).add(regionKey);
    },
  );
}

function applyCompletedAsync(
  state: BatcherState,
  maxRegions: number,
  budgetMs: number,
  startedAt: number,
): number {
  let applied = 0;
  while (applied < maxRegions && state.completed.length > 0) {
    if (applied > 0 && Number.isFinite(budgetMs) && performance.now() - startedAt >= budgetMs) {
      break;
    }
    const item = state.completed.shift();
    if (!item || item.catalogVersion !== state.catalog?.snapshot.version) continue;
    if (state.regionVersions.get(item.result.regionKey) !== item.result.version) continue;
    applyRawRegionResult(state, item.result, state.catalog);
    remountIfFocusMoved(state, item);
    applied += 1;
  }
  return applied;
}

function markRefocusRegions(
  state: BatcherState,
  before: FocusPoint | null,
  next: FocusPoint,
  markAll: boolean,
): boolean {
  if (markAll || !before) {
    for (const regionKey of state.regions.keys()) {
      if (!state.dirty.has(regionKey)) state.refocusDirty.add(regionKey);
    }
    return state.refocusDirty.size > 0;
  }
  const meioMaxRing = state.context.nature?.meioMaxRing ?? 1;
  const full = state.context.nature?.fullDetail ?? false;
  let dirtied = false;
  for (const [regionKey, region] of state.regions) {
    if (state.dirty.has(regionKey)) continue;
    if (!regionNeedsRefocus(region.bounds, before, next, meioMaxRing, full)) continue;
    state.refocusDirty.add(regionKey);
    dirtied = true;
  }
  return dirtied;
}

function refocus(state: BatcherState, next: FocusPoint, skipRefocus?: boolean): boolean {
  if (skipRefocus ?? false) {
    state.focus = next;
    state.deferredRefocus = true;
    return false;
  }
  const before = state.lastRefocusedFocus;
  const wasDeferred = state.deferredRefocus;
  if (!wasDeferred && !movedEnough(before, next, state.context.nature?.fullDetail ?? false)) {
    return false;
  }
  state.focus = next;
  state.lastRefocusedFocus = next;
  state.deferredRefocus = false;
  return markRefocusRegions(state, before, next, wasDeferred);
}

function flushSet(
  state: BatcherState,
  source: Set<string>,
  opts: {
    readonly limit: number;
    readonly flushedStart: number;
    readonly budgetMs: number;
    readonly startedAt: number;
    readonly syncOnly: boolean;
    readonly structural: boolean;
    readonly filter?: (key: string) => boolean;
  },
): number {
  let flushed = opts.flushedStart;
  while (flushed < opts.limit) {
    const overBudget =
      flushed > 0 &&
      Number.isFinite(opts.budgetMs) &&
      performance.now() - opts.startedAt >= opts.budgetMs;
    if (overBudget) break;
    const regionKey = pickClosestRegionKey(source, state.focus, opts.filter);
    if (!regionKey) break;
    source.delete(regionKey);
    state.refocusDirty.delete(regionKey);
    if (opts.syncOnly || !state.batchPool?.isActive()) rebuildRegionSync(state, regionKey);
    else dispatchRegionAsync(state, regionKey, opts.structural);
    flushed += 1;
  }
  return flushed;
}

function flushDirtyRegions(
  state: BatcherState,
  maxRegions: number,
  budgetMs = Number.POSITIVE_INFINITY,
  syncOnly = false,
): number {
  const startedAt = Number.isFinite(budgetMs) ? performance.now() : 0;
  let flushed = syncOnly ? 0 : applyCompletedAsync(state, maxRegions, budgetMs, startedAt);
  const base = { budgetMs, startedAt, syncOnly };
  flushed = flushSet(state, state.dirty, {
    ...base,
    limit: maxRegions,
    flushedStart: flushed,
    structural: true,
    filter: isNearRegionKey,
  });
  flushed = flushSet(state, state.dirty, {
    ...base,
    limit: maxRegions,
    flushedStart: flushed,
    structural: true,
  });
  if (state.dirty.size === 0 && flushed < maxRegions) {
    flushed = flushSet(state, state.refocusDirty, {
      ...base,
      limit: flushed + 1,
      flushedStart: flushed,
      structural: false,
    });
  }
  return flushed;
}

export function createWorldSceneryBatcher(
  context: PlacementContext,
  batchPool: SceneryBatchPool | null = null,
): WorldSceneryBatcher {
  const state = createInitialBatcherState(context, batchPool);
  return {
    setChunk: (id, key, placements, near) => {
      const packed = isPackedScenery(placements) ? placements : packScenery(placements);
      setStoredChunk(state, id, key, packed, near);
      if (packed.count === 0) state.batchPool?.removeChunk(id);
      else state.batchPool?.upsertChunk(id, packed);
    },
    setChunkNear: (id, near) => {
      const entry = state.chunks.get(id);
      if (!entry) return;
      entry.near = near;
      moveStoredChunkRegion(
        state.regionChunks,
        state.dirty,
        entry,
        regionKeyFor(entry.key, entry.near),
      );
    },
    setFocus: (x, z, skipRefocus, y, eyeY) =>
      refocus(
        state,
        { x, z, ...(y === undefined ? {} : { y }), ...(eyeY === undefined ? {} : { eyeY }) },
        skipRefocus,
      ),
    pendingCount: () => countStructuralPending(state),
    hasAsyncWork: () => state.inFlight.size > 0 || state.completed.length > 0,
    removeChunk: (id) => {
      if (state.chunks.get(id)?.drawn) state.drawnVersion += 1;
      dropStoredChunk(state, id);
      state.batchPool?.removeChunk(id);
    },
    markAllDirty: () => {
      invalidateCatalog(state);
      state.refocusDirty.clear();
      for (const regionKey of state.regions.keys()) state.dirty.add(regionKey);
      for (const chunk of state.chunks.values()) state.dirty.add(chunk.regionKey);
    },
    flush: (maxRegions, budgetMs) => flushDirtyRegions(state, maxRegions, budgetMs, false),
    flushSync: (maxRegions) => flushDirtyRegions(state, maxRegions, Number.POSITIVE_INFINITY, true),
    objectCount: () => Math.max(0, state.totalObjects),
    drawnVersion: () => state.drawnVersion,
    drawnChunks: function* drawnChunks() {
      for (const chunk of state.chunks.values()) if (chunk.drawn) yield chunk.key;
    },
    isChunkDrawn: (id) => state.chunks.get(id)?.drawn ?? true,
    chunkPlacements: (key) => {
      const entry = state.chunks.get(chunkId(key));
      return entry ? trunksOfPacked(entry.packed) : undefined;
    },
    dispose: () => disposeBatcherState(state),
  };
}
