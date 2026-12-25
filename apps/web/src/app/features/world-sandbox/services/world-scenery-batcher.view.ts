import '@babylonjs/core/Meshes/thinInstanceMesh';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { type ChunkKey, chunkId } from './world-hex-chunk.model';
import { curvatureDropAt } from './world-curvature.model';
import { createBatchMesh } from './world-scenery-batch-mesh';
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
  isNearRegionKey,
  moveStoredChunkRegion,
  regionKeyFor,
  removeFromRegionIndex,
  setStoredChunk,
} from './world-scenery-region-index.util';
import type { SceneryPlacement } from './world-scenery.model';
import {
  type PlacementContext,
  type ShadowCaster,
  type TemplateAccumulator,
  accumulatePlacement,
  placementDetailFor,
} from './world-scenery.view';

const MATRIX_STRIDE = 16;
const MAX_RECYCLED_PER_TEMPLATE = 2;
const SCENERY_CURVATURE_PAD_M = curvatureDropAt(420);

interface RegionMeshEntry {
  readonly mesh: Mesh;
  castsShadow: boolean;
}

interface RegionMeshes {
  readonly meshes: Map<Mesh, RegionMeshEntry>;
  bounds?: RegionBounds;
}

export interface WorldSceneryBatcher {
  readonly setChunk: (
    id: string,
    key: ChunkKey,
    placements: readonly SceneryPlacement[],
    near: boolean,
  ) => void;
  readonly setChunkNear: (id: string, near: boolean) => void;
  /** Posição do herói; devolve `true` quando alguma região precisa ser remontada. */
  readonly setFocus: (x: number, z: number) => boolean;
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
  focus: FocusPoint | null;
  totalObjects: number;
  drawnVersion: number;
}

function applyBucketToMesh(
  mesh: Mesh,
  bucket: TemplateAccumulator,
  castShadows: boolean,
  cast: ShadowCaster,
): void {
  mesh.isVisible = true;
  mesh.isPickable = false;
  mesh.cullingStrategy = AbstractMesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
  // Antes do buffer: evita o Babylon varrer todas as instâncias para uma caixa que trocamos logo abaixo.
  mesh.doNotSyncBoundingInfo = true;
  mesh.thinInstanceSetBuffer('matrix', bucket.matrices.toExactFloat32Array(), MATRIX_STRIDE, true);
  mesh.setBoundingInfo(
    new BoundingInfo(
      new Vector3(bucket.minX, bucket.minY - SCENERY_CURVATURE_PAD_M, bucket.minZ),
      new Vector3(bucket.maxX, bucket.maxY, bucket.maxZ),
    ),
  );
  mesh.freezeWorldMatrix();
  if (castShadows && bucket.castsShadow) cast(mesh);
}

function meioMaxRingOf(state: BatcherState): number {
  return state.context.nature?.meioMaxRing ?? 1;
}

function fullDetailOf(state: BatcherState): boolean {
  return state.context.nature?.fullDetail ?? false;
}

function refocus(state: BatcherState, x: number, z: number): boolean {
  const next = { x, z };
  const before = state.focus;
  const full = fullDetailOf(state);
  if (!movedEnough(before, next, full)) return false;
  state.focus = next;
  if (!before) {
    for (const regionKey of state.regions.keys()) state.dirty.add(regionKey);
    return state.dirty.size > 0;
  }
  let dirtied = false;
  for (const [regionKey, region] of state.regions) {
    if (!regionNeedsRefocus(region.bounds, before, next, meioMaxRingOf(state), full)) continue;
    state.dirty.add(regionKey);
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

function releaseRegionMesh(state: BatcherState, template: Mesh, entry: RegionMeshEntry): void {
  if (entry.castsShadow) {
    state.context.removeShadow?.(entry.mesh);
    entry.castsShadow = false;
  }
  const pool = state.recycled.get(template);
  if ((pool?.length ?? 0) >= MAX_RECYCLED_PER_TEMPLATE || template.isDisposed()) {
    entry.mesh.dispose(false, false);
    return;
  }
  entry.mesh.isVisible = false;
  entry.mesh.setEnabled(false);
  if (pool) pool.push(entry.mesh);
  else state.recycled.set(template, [entry.mesh]);
}

function acquireBatchMesh(state: BatcherState, template: Mesh, name: string): Mesh | null {
  const pooled = state.recycled.get(template)?.pop();
  if (pooled && !pooled.isDisposed()) {
    pooled.setEnabled(true);
    pooled.isVisible = true;
    return pooled;
  }
  return createBatchMesh(template, name);
}

function collectRegionBuckets(
  state: BatcherState,
  regionKey: string,
): Map<Mesh, TemplateAccumulator> {
  const buckets = new Map<Mesh, TemplateAccumulator>();
  const members = state.regionChunks.get(regionKey);
  if (!members) return buckets;
  const near = isNearRegionKey(regionKey);
  for (const chunk of members) {
    if (chunk.regionKey === regionKey && chunk.leftRegion) {
      const oldRegion = chunk.leftRegion;
      chunk.leftRegion = undefined;
      removeFromRegionIndex(state.regionChunks, oldRegion, chunk);
      state.dirty.add(oldRegion);
    }
    for (const placement of chunk.placements) {
      const detail = placementDetailFor(state.context, state.focus, placement, near);
      accumulatePlacement(buckets, state.context, placement, { detail, near });
    }
  }
  return buckets;
}

function syncRegionBuckets(
  state: BatcherState,
  regionKey: string,
  isNear: boolean,
  existing: RegionMeshes,
  buckets: Map<Mesh, TemplateAccumulator>,
): void {
  let idx = 0;
  for (const [template, bucket] of buckets) {
    const entry = existing.meshes.get(template);
    if (entry) {
      applyBucketToMesh(entry.mesh, bucket, false, state.context.cast);
      continue;
    }
    const mesh = acquireBatchMesh(state, template, `world-scenery-${regionKey}-${idx}`);
    idx += 1;
    if (!mesh) continue;
    existing.meshes.set(template, { mesh, castsShadow: isNear && bucket.castsShadow });
    applyBucketToMesh(mesh, bucket, isNear, state.context.cast);
  }
}

function rebuildRegion(state: BatcherState, regionKey: string): void {
  const isNear = isNearRegionKey(regionKey);
  const buckets = collectRegionBuckets(state, regionKey);
  const existing: RegionMeshes = state.regions.get(regionKey) ?? { meshes: new Map() };
  existing.bounds = boundsOfBuckets(buckets.values());
  for (const [template, entry] of existing.meshes) {
    if (!buckets.has(template)) {
      releaseRegionMesh(state, template, entry);
      existing.meshes.delete(template);
    }
  }
  syncRegionBuckets(state, regionKey, isNear, existing, buckets);
  for (const chunk of state.regionChunks.get(regionKey) ?? []) {
    if (chunk.regionKey !== regionKey || chunk.drawn) continue;
    chunk.drawn = true;
    state.drawnVersion += 1;
  }
  if (existing.meshes.size === 0) state.regions.delete(regionKey);
  else state.regions.set(regionKey, existing);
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
    region.meshes.clear();
  }
  for (const pool of state.recycled.values()) {
    for (const mesh of pool) mesh.dispose(false, false);
  }
  state.recycled.clear();
  state.regions.clear();
  state.regionChunks.clear();
  state.chunks.clear();
  state.dirty.clear();
  state.totalObjects = 0;
}

function flushDirtyRegions(
  state: BatcherState,
  maxRegions: number,
  budgetMs = Number.POSITIVE_INFINITY,
): number {
  let flushed = 0;
  const startedAt = Number.isFinite(budgetMs) ? performance.now() : 0;
  const overBudget = () =>
    flushed > 0 && Number.isFinite(budgetMs) && performance.now() - startedAt >= budgetMs;
  for (const regionKey of state.dirty) {
    if (flushed >= maxRegions || overBudget()) break;
    if (!isNearRegionKey(regionKey)) continue;
    state.dirty.delete(regionKey);
    rebuildRegion(state, regionKey);
    flushed += 1;
  }
  for (const regionKey of state.dirty) {
    if (flushed >= maxRegions || overBudget()) break;
    state.dirty.delete(regionKey);
    rebuildRegion(state, regionKey);
    flushed += 1;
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
    focus: null,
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
    setFocus: (x, z) => refocus(state, x, z),
    pendingCount: () => state.dirty.size,
    removeChunk: (id) => {
      if (state.chunks.get(id)?.drawn) state.drawnVersion += 1;
      dropStoredChunk(state, id);
    },
    markAllDirty: () => {
      for (const regionKey of state.regions.keys()) state.dirty.add(regionKey);
      for (const chunk of state.chunks.values()) state.dirty.add(chunk.regionKey);
    },
    flush: (maxRegions, budgetMs) => flushDirtyRegions(state, maxRegions, budgetMs),
    objectCount: () => Math.max(0, state.totalObjects),
    drawnVersion: () => state.drawnVersion,
    drawnChunks: () => drawnKeys(state),
    isChunkDrawn: (id) => state.chunks.get(id)?.drawn ?? true,
    chunkPlacements: (key) => state.chunks.get(chunkId(key))?.placements,
    dispose: () => disposeBatcher(state),
  };
}
