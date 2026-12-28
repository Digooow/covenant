import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { chunkId } from './world-hex-chunk.model';
import { type BucketUploadData, disposeBatchPool } from './world-scenery-batch-mesh';
import { type RawRegionBatchResult, type RawRegionBucket } from './world-scenery-batch.model';
import type { SceneryBatchPool } from './world-scenery-batch.pool';
import { type ExtractedSceneryCatalog, extractSceneryCatalog } from './world-scenery-catalog.util';
import { type FocusPoint, type RegionBounds, regionNeedsRefocus } from './world-scenery-focus';
import type { PackedScenery } from './world-scenery-pack.model';
import {
  type StoredChunkScenery,
  isNearRegionKey,
  removeFromRegionIndex,
} from './world-scenery-region-index.util';
import {
  type VisualRegionEntry,
  canUseShadowProxy,
  disposeRegionShadowProxies,
  syncRegionShadowProxies,
  syncVisualRegionBuckets,
} from './world-scenery-shadow.util';
import type { PlacementContext } from './world-scenery.view';

export interface RegionMeshes {
  readonly meshes: Map<Mesh, VisualRegionEntry>;
  readonly shadowMeshes: Map<Mesh, Mesh>;
  bounds?: RegionBounds;
}

export interface PendingAsyncRegion {
  readonly version: number;
  readonly structural: boolean;
  /** Foco com que o pedido saiu. */
  readonly focus: FocusPoint | null;
}

export interface CompletedAsyncRegion {
  readonly result: RawRegionBatchResult;
  readonly structural: boolean;
  readonly catalogVersion: number;
  readonly focus: FocusPoint | null;
}

export interface BatcherState {
  readonly context: PlacementContext;
  readonly batchPool: SceneryBatchPool | null;
  readonly chunks: Map<string, StoredChunkScenery>;
  readonly regionChunks: Map<string, Set<StoredChunkScenery>>;
  readonly regions: Map<string, RegionMeshes>;
  readonly recycled: Map<Mesh, Mesh[]>;
  readonly dirty: Set<string>;
  readonly refocusDirty: Set<string>;
  readonly regionVersions: Map<string, number>;
  readonly inFlight: Map<string, PendingAsyncRegion>;
  readonly completed: CompletedAsyncRegion[];
  catalog: ExtractedSceneryCatalog | null;
  catalogVersion: number;
  focus: FocusPoint | null;
  lastRefocusedFocus: FocusPoint | null;
  deferredRefocus: boolean;
  totalObjects: number;
  drawnVersion: number;
}

export function ensureCatalog(state: BatcherState): ExtractedSceneryCatalog {
  if (!state.catalog) {
    state.catalogVersion += 1;
    state.catalog = extractSceneryCatalog(state.context, state.catalogVersion);
    state.batchPool?.setCatalog(state.catalog.snapshot);
  }
  return state.catalog;
}

export function invalidateCatalog(state: BatcherState): void {
  state.catalog = null;
  state.completed.length = 0;
  for (const key of state.inFlight.keys()) state.batchPool?.cancelRegion(key);
  state.inFlight.clear();
  ensureCatalog(state);
}

export function nextRegionVersion(state: BatcherState, regionKey: string): number {
  const version = (state.regionVersions.get(regionKey) ?? 0) + 1;
  state.regionVersions.set(regionKey, version);
  return version;
}

export function collectRegionChunkMembers(
  state: BatcherState,
  regionKey: string,
): { readonly ids: string[]; readonly packed: PackedScenery[] } {
  const ids: string[] = [];
  const packed: PackedScenery[] = [];
  const members = state.regionChunks.get(regionKey);
  if (!members) return { ids, packed };
  for (const chunk of members) {
    if (chunk.regionKey === regionKey && chunk.leftRegion) {
      const oldRegion = chunk.leftRegion;
      chunk.leftRegion = undefined;
      removeFromRegionIndex(state.regionChunks, oldRegion, chunk);
      state.dirty.add(oldRegion);
    }
    ids.push(chunkId(chunk.key));
    packed.push(chunk.packed);
  }
  return { ids, packed };
}

function mapRawBuckets(
  rawBuckets: readonly RawRegionBucket[],
  meshes: readonly Mesh[],
): Map<Mesh, BucketUploadData> {
  const map = new Map<Mesh, BucketUploadData>();
  for (const raw of rawBuckets) {
    const mesh = meshes[raw.templateId];
    if (!mesh || mesh.isDisposed()) continue;
    map.set(mesh, raw);
  }
  return map;
}

export function applyRawRegionResult(
  state: BatcherState,
  result: RawRegionBatchResult,
  catalog: ExtractedSceneryCatalog,
): void {
  const { regionKey } = result;
  const isNear = isNearRegionKey(regionKey);
  const useProxy = isNear && canUseShadowProxy(state.context);
  const existing: RegionMeshes = state.regions.get(regionKey) ?? {
    meshes: new Map(),
    shadowMeshes: new Map(),
  };
  existing.bounds = result.bounds;
  syncVisualRegionBuckets(
    state.context,
    state.recycled,
    regionKey,
    isNear && !useProxy,
    existing.meshes,
    mapRawBuckets(result.visual, catalog.meshes),
  );
  syncRegionShadowProxies(
    state.context,
    state.recycled,
    regionKey,
    existing.shadowMeshes,
    useProxy ? mapRawBuckets(result.shadow, catalog.meshes) : null,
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

/**
 * O herói andou (ou saltou) enquanto a região era montada: ela chega com a versão das plantas do
 * lugar antigo. A troca de foco só marca as regiões já na tela, então sem isto um bloco de tufos 3D
 * ficava no meio dos cartazes até o herói andar de novo.
 */
export function remountIfFocusMoved(state: BatcherState, item: CompletedAsyncRegion): void {
  const now = state.lastRefocusedFocus;
  const bounds = state.regions.get(item.result.regionKey)?.bounds;
  if (state.deferredRefocus || !now || !item.focus || item.focus === now) return;
  const { meioMaxRing = 1, fullDetail = false } = state.context.nature ?? {};
  if (regionNeedsRefocus(bounds, item.focus, now, meioMaxRing, fullDetail)) {
    state.refocusDirty.add(item.result.regionKey);
  }
}

export function countStructuralPending(state: BatcherState): number {
  let total = state.dirty.size;
  for (const flight of state.inFlight.values()) if (flight.structural) total += 1;
  for (const item of state.completed) if (item.structural) total += 1;
  return total;
}

export function disposeBatcherState(state: BatcherState): void {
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
  state.inFlight.clear();
  state.completed.length = 0;
  state.totalObjects = 0;
}

export function createInitialBatcherState(
  context: PlacementContext,
  batchPool: SceneryBatchPool | null,
): BatcherState {
  return {
    context,
    batchPool,
    chunks: new Map(),
    regionChunks: new Map(),
    regions: new Map(),
    recycled: new Map<Mesh, Mesh[]>(),
    dirty: new Set(),
    refocusDirty: new Set(),
    regionVersions: new Map(),
    inFlight: new Map(),
    completed: [],
    catalog: null,
    catalogVersion: 0,
    focus: null,
    lastRefocusedFocus: null,
    deferredRefocus: false,
    totalObjects: 0,
    drawnVersion: 0,
  };
}
