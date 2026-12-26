import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { type ChunkKey, chunkId } from './world-hex-chunk.model';
import { disposeBatchPool } from './world-scenery-batch-mesh';
import {
  type FocusPoint,
  type RegionBounds,
  boundsOfBuckets,
  movedEnough,
  regionNeedsRefocus,
} from './world-scenery-focus';
import {
  type StoredChunkScenery,
  dropStoredChunk,
  isCulledMicroProp,
  isNearRegionKey,
  moveStoredChunkRegion,
  pickClosestRegionKey,
  regionKeyFor,
  removeFromRegionIndex,
  setStoredChunk,
  trunksOfPacked,
} from './world-scenery-region-index.util';
import {
  type PackedScenery,
  createScratchPlacement,
  forEachPackedPlacement,
} from './world-scenery-pack.model';
import type { SceneryPlacement } from './world-scenery.model';
import {
  type VisualRegionEntry,
  accumulateShadowProxy,
  canUseShadowProxy,
  disposeRegionShadowProxies,
  shouldCastShadowProxy,
  syncRegionShadowProxies,
  syncVisualRegionBuckets,
} from './world-scenery-shadow.util';
import {
  type PlacementContext,
  type TemplateAccumulator,
  accumulatePlacement,
  placementDetailFor,
} from './world-scenery.view';

interface RegionMeshes {
  readonly meshes: Map<Mesh, VisualRegionEntry>;
  readonly shadowMeshes: Map<Mesh, Mesh>;
  bounds?: RegionBounds;
}

export interface WorldSceneryBatcher {
  readonly setChunk: (
    id: string,
    key: ChunkKey,
    placements: readonly SceneryPlacement[] | PackedScenery,
    near: boolean,
  ) => void;
  readonly setChunkNear: (id: string, near: boolean) => void;
  /** Posição do herói; devolve `true` quando alguma região precisa ser remontada. */
  readonly setFocus: (x: number, z: number, skipRefocus?: boolean, y?: number) => boolean;
  readonly pendingCount: () => number;
  readonly removeChunk: (id: string) => void;
  readonly markAllDirty: () => void;
  readonly flush: (maxRegions: number, budgetMs?: number) => number;
  readonly objectCount: () => number;
  /** Muda quando algum pedaço entra ou sai da tela (para atualizar os cartazes do horizonte). */
  readonly drawnVersion: () => number;
  readonly drawnChunks: () => Iterable<ChunkKey>;
  /** Natureza do pedaço já na tela (pedaço sem nada guardado conta como pronto). */
  readonly isChunkDrawn: (id: string) => boolean;
  /** Objetos guardados de um pedaço (os troncos servem de obstáculo para a câmera). */
  readonly chunkPlacements: (key: ChunkKey) => readonly SceneryPlacement[] | undefined;
  readonly dispose: () => void;
}

interface BatcherState {
  readonly context: PlacementContext;
  readonly chunks: Map<string, StoredChunkScenery>;
  readonly regionChunks: Map<string, Set<StoredChunkScenery>>;
  readonly regions: Map<string, RegionMeshes>;
  readonly recycled: Map<Mesh, Mesh[]>;
  readonly dirty: Set<string>;
  readonly refocusDirty: Set<string>;
  focus: FocusPoint | null;
  lastRefocusedFocus: FocusPoint | null;
  deferredRefocus: boolean;
  totalObjects: number;
  drawnVersion: number;
}

function meioMaxRingOf(state: BatcherState): number {
  return state.context.nature?.meioMaxRing ?? 1;
}

function fullDetailOf(state: BatcherState): boolean {
  return state.context.nature?.fullDetail ?? false;
}

function refocus(
  state: BatcherState,
  x: number,
  z: number,
  skipRefocus = false,
  y?: number,
): boolean {
  const next: FocusPoint = y === undefined ? { x, z } : { x, y, z };
  if (skipRefocus) {
    state.focus = next;
    state.deferredRefocus = true;
    return false;
  }
  const before = state.lastRefocusedFocus;
  const full = fullDetailOf(state);
  const wasDeferred = state.deferredRefocus;
  if (!wasDeferred && !movedEnough(before, next, full)) return false;
  state.focus = next;
  state.lastRefocusedFocus = next;
  state.deferredRefocus = false;
  if (!before || wasDeferred) {
    for (const regionKey of state.regions.keys()) {
      if (!state.dirty.has(regionKey)) state.refocusDirty.add(regionKey);
    }
    return state.refocusDirty.size > 0;
  }
  let dirtied = false;
  for (const [regionKey, region] of state.regions) {
    if (state.dirty.has(regionKey)) continue;
    if (!regionNeedsRefocus(region.bounds, before, next, meioMaxRingOf(state), full)) continue;
    state.refocusDirty.add(regionKey);
    dirtied = true;
  }
  return dirtied;
}

function moveChunkRegion(state: BatcherState, chunk: StoredChunkScenery): void {
  moveStoredChunkRegion(
    state.regionChunks,
    state.dirty,
    chunk,
    regionKeyFor(chunk.key, chunk.near),
  );
}

function collectRegionBuckets(
  state: BatcherState,
  regionKey: string,
  shadowBuckets: Map<Mesh, TemplateAccumulator> | null,
): Map<Mesh, TemplateAccumulator> {
  const buckets = new Map<Mesh, TemplateAccumulator>();
  const members = state.regionChunks.get(regionKey);
  if (!members) return buckets;
  const near = isNearRegionKey(regionKey);
  const scratch = createScratchPlacement();
  for (const chunk of members) {
    if (chunk.regionKey === regionKey && chunk.leftRegion) {
      const oldRegion = chunk.leftRegion;
      chunk.leftRegion = undefined;
      removeFromRegionIndex(state.regionChunks, oldRegion, chunk);
      state.dirty.add(oldRegion);
    }
    forEachPackedPlacement(chunk.packed, scratch, (placement) => {
      if (isCulledMicroProp(state.focus, placement)) return;
      const detail = placementDetailFor(state.context, state.focus, placement, near);
      accumulatePlacement(buckets, state.context, placement, { detail, near });
      if (shadowBuckets && shouldCastShadowProxy(state.focus, placement)) {
        accumulateShadowProxy(shadowBuckets, state.context, placement);
      }
    });
  }
  return buckets;
}

function rebuildRegion(state: BatcherState, regionKey: string): void {
  const isNear = isNearRegionKey(regionKey);
  const useProxy = isNear && canUseShadowProxy(state.context);
  const shadowBuckets = useProxy ? new Map<Mesh, TemplateAccumulator>() : null;
  const buckets = collectRegionBuckets(state, regionKey, shadowBuckets);
  const existing: RegionMeshes = state.regions.get(regionKey) ?? {
    meshes: new Map(),
    shadowMeshes: new Map(),
  };
  existing.bounds = boundsOfBuckets(buckets.values());
  syncVisualRegionBuckets(
    state.context,
    state.recycled,
    regionKey,
    isNear && !useProxy,
    existing.meshes,
    buckets,
  );
  syncRegionShadowProxies(
    state.context,
    state.recycled,
    regionKey,
    existing.shadowMeshes,
    shadowBuckets,
  );
  for (const chunk of state.regionChunks.get(regionKey) ?? []) {
    if (chunk.regionKey !== regionKey || chunk.drawn) continue;
    chunk.drawn = true;
    state.drawnVersion += 1;
  }
  if (existing.meshes.size === 0 && existing.shadowMeshes.size === 0) {
    state.regions.delete(regionKey);
  } else {
    state.regions.set(regionKey, existing);
  }
}

function* drawnKeys(state: BatcherState): Iterable<ChunkKey> {
  for (const chunk of state.chunks.values()) if (chunk.drawn) yield chunk.key;
}

function disposeBatcher(state: BatcherState): void {
  for (const region of state.regions.values()) {
    for (const entry of region.meshes.values()) {
      if (entry.castsShadow) state.context.removeShadow?.(entry.mesh);
      entry.mesh.dispose(false, false);
    }
    disposeRegionShadowProxies(state.context, region.shadowMeshes);
    region.meshes.clear();
  }
  disposeBatchPool(state.recycled);
  state.regions.clear();
  state.regionChunks.clear();
  state.chunks.clear();
  state.dirty.clear();
  state.refocusDirty.clear();
  state.totalObjects = 0;
}

function flushSet(
  state: BatcherState,
  source: Set<string>,
  limit: number,
  flushedStart: number,
  budgetMs: number,
  startedAt: number,
  filter?: (key: string) => boolean,
): number {
  let flushed = flushedStart;
  const overBudget = () =>
    flushed > 0 && Number.isFinite(budgetMs) && performance.now() - startedAt >= budgetMs;
  while (flushed < limit && !overBudget()) {
    const regionKey = pickClosestRegionKey(source, state.focus, filter);
    if (!regionKey) break;
    source.delete(regionKey);
    state.refocusDirty.delete(regionKey);
    rebuildRegion(state, regionKey);
    flushed += 1;
  }
  return flushed;
}

function flushDirtyRegions(
  state: BatcherState,
  maxRegions: number,
  budgetMs = Number.POSITIVE_INFINITY,
): number {
  const startedAt = Number.isFinite(budgetMs) ? performance.now() : 0;
  let flushed = flushSet(state, state.dirty, maxRegions, 0, budgetMs, startedAt, isNearRegionKey);
  flushed = flushSet(state, state.dirty, maxRegions, flushed, budgetMs, startedAt);
  if (state.dirty.size === 0 && flushed < maxRegions) {
    // Troca cosmética de LOD só roda sem pendência estrutural e no máximo 1 região por quadro.
    flushed = flushSet(state, state.refocusDirty, flushed + 1, flushed, budgetMs, startedAt);
  }
  return flushed;
}

export function createWorldSceneryBatcher(context: PlacementContext): WorldSceneryBatcher {
  const state: BatcherState = {
    context,
    chunks: new Map(),
    regionChunks: new Map(),
    regions: new Map(),
    recycled: new Map(),
    dirty: new Set(),
    refocusDirty: new Set(),
    focus: null,
    lastRefocusedFocus: null,
    deferredRefocus: false,
    totalObjects: 0,
    drawnVersion: 0,
  };
  return {
    setChunk: (id, key, placements, near) => setStoredChunk(state, id, key, placements, near),
    setChunkNear: (id, near) => {
      const entry = state.chunks.get(id);
      if (!entry) return;
      entry.near = near;
      moveChunkRegion(state, entry);
    },
    setFocus: (x, z, skipRefocus, y) => refocus(state, x, z, skipRefocus, y),
    pendingCount: () => state.dirty.size,
    removeChunk: (id) => {
      if (state.chunks.get(id)?.drawn) state.drawnVersion += 1;
      dropStoredChunk(state, id);
    },
    markAllDirty: () => {
      state.refocusDirty.clear();
      for (const regionKey of state.regions.keys()) state.dirty.add(regionKey);
      for (const chunk of state.chunks.values()) state.dirty.add(chunk.regionKey);
    },
    flush: (maxRegions, budgetMs) => flushDirtyRegions(state, maxRegions, budgetMs),
    objectCount: () => Math.max(0, state.totalObjects),
    drawnVersion: () => state.drawnVersion,
    drawnChunks: () => drawnKeys(state),
    isChunkDrawn: (id) => state.chunks.get(id)?.drawn ?? true,
    chunkPlacements: (key) => {
      const entry = state.chunks.get(chunkId(key));
      return entry ? trunksOfPacked(entry.packed) : undefined;
    },
    dispose: () => disposeBatcher(state),
  };
}
