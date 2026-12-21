import '@babylonjs/core/Meshes/thinInstanceMesh';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { ChunkKey } from './world-hex-chunk.model';
import { type SceneryDetail, chunkRing, sceneryDetailFor } from './world-scenery-detail.model';
import type { SceneryPlacement } from './world-scenery.model';
import {
  type PlacementContext,
  type ShadowCaster,
  type TemplateAccumulator,
  accumulatePlacement,
} from './world-scenery.view';

const MATRIX_STRIDE = 16;
const NEAR_REGION_SPAN_CHUNKS = 2;
const FAR_REGION_SPAN_CHUNKS = 3;
const MAX_RECYCLED_PER_TEMPLATE = 4;

interface StoredChunkScenery {
  readonly key: ChunkKey;
  readonly placements: readonly SceneryPlacement[];
  near: boolean;
  regionKey: string;
  /** Região antiga que segue desenhando o pedaço até a nova ser montada (sem árvore sumindo). */
  leftRegion?: string;
}

interface RegionMeshEntry {
  readonly mesh: Mesh;
  castsShadow: boolean;
}

interface RegionMeshes {
  readonly meshes: Map<Mesh, RegionMeshEntry>;
}

export interface WorldSceneryBatcher {
  readonly setChunk: (
    id: string,
    key: ChunkKey,
    placements: readonly SceneryPlacement[],
    near: boolean,
  ) => void;
  readonly setChunkNear: (id: string, near: boolean) => void;
  readonly setFocus: (center: ChunkKey) => void;
  readonly removeChunk: (id: string) => void;
  readonly markAllDirty: () => void;
  readonly flush: (maxRegions: number) => number;
  readonly objectCount: () => number;
  readonly dispose: () => void;
}

interface BatcherState {
  readonly context: PlacementContext;
  readonly chunks: Map<string, StoredChunkScenery>;
  readonly regions: Map<string, RegionMeshes>;
  readonly recycled: Map<Mesh, Mesh[]>;
  readonly dirty: Set<string>;
  focus: ChunkKey | null;
  totalObjects: number;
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
  mesh.thinInstanceSetBuffer('matrix', new Float32Array(bucket.matrices), MATRIX_STRIDE, true);
  mesh.setBoundingInfo(
    new BoundingInfo(
      new Vector3(bucket.minX, bucket.minY, bucket.minZ),
      new Vector3(bucket.maxX, bucket.maxY, bucket.maxZ),
    ),
  );
  mesh.freezeWorldMatrix();
  mesh.doNotSyncBoundingInfo = true;
  if (castShadows && bucket.castsShadow) cast(mesh);
}

function createBatchMesh(template: Mesh, name: string): Mesh | null {
  const geometry = template.geometry;
  if (!geometry) return template.clone(name, null, true);
  const mesh = new Mesh(name, template.getScene());
  mesh.material = template.material;
  mesh.sideOrientation = template.sideOrientation;
  geometry.applyToMesh(mesh);
  if (template.subMeshes.length > 1 || (template.subMeshes[0]?.materialIndex ?? 0) !== 0) {
    mesh.subMeshes = [];
    for (const sub of template.subMeshes) {
      SubMesh.AddToMesh(
        sub.materialIndex,
        sub.verticesStart,
        sub.verticesCount,
        sub.indexStart,
        sub.indexCount,
        mesh,
      );
    }
  }
  for (const lod of template.getLODLevels()) {
    mesh.addLODLevel(lod.distanceOrScreenCoverage, lod.mesh);
  }
  return mesh;
}

function detailFor(state: BatcherState, key: ChunkKey, near: boolean): SceneryDetail {
  if (!state.focus) return near ? 'meio' : 'longe';
  return sceneryDetailFor(chunkRing(state.focus, key), state.context.nature?.meioMaxRing ?? 1);
}

/** Região = nível de detalhe + perto/longe da física + bloco de pedaços. */
function regionKeyFor(state: BatcherState, key: ChunkKey, near: boolean): string {
  const span = near ? NEAR_REGION_SPAN_CHUNKS : FAR_REGION_SPAN_CHUNKS;
  const cell = `${Math.floor(key.cx / span)}:${Math.floor(key.cz / span)}`;
  return `${detailFor(state, key, near)}:${near ? 'n' : 'f'}:${cell}`;
}

function refocus(state: BatcherState, center: ChunkKey): void {
  if (state.focus?.cx === center.cx && state.focus.cz === center.cz) return;
  state.focus = { cx: center.cx, cz: center.cz };
  for (const chunk of state.chunks.values()) moveChunkRegion(state, chunk);
}

function parseRegionKey(regionKey: string): { readonly detail: SceneryDetail; near: boolean } {
  const [detail, nearFlag] = regionKey.split(':');
  return { detail: detail as SceneryDetail, near: nearFlag === 'n' };
}

function moveChunkRegion(state: BatcherState, chunk: StoredChunkScenery): void {
  const nextRegion = regionKeyFor(state, chunk.key, chunk.near);
  if (nextRegion === chunk.regionKey) return;
  chunk.leftRegion ??= chunk.regionKey;
  state.dirty.add(nextRegion);
  chunk.regionKey = nextRegion;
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
  const level = parseRegionKey(regionKey);
  for (const chunk of state.chunks.values()) {
    if (chunk.regionKey === regionKey && chunk.leftRegion) {
      state.dirty.add(chunk.leftRegion);
      chunk.leftRegion = undefined;
    } else if (chunk.regionKey !== regionKey && chunk.leftRegion !== regionKey) continue;
    for (const placement of chunk.placements) {
      accumulatePlacement(buckets, state.context, placement, level);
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
  const isNear = parseRegionKey(regionKey).near;
  const buckets = collectRegionBuckets(state, regionKey);
  const existing = state.regions.get(regionKey) ?? { meshes: new Map() };
  for (const [template, entry] of existing.meshes) {
    if (!buckets.has(template)) {
      releaseRegionMesh(state, template, entry);
      existing.meshes.delete(template);
    }
  }
  syncRegionBuckets(state, regionKey, isNear, existing, buckets);
  if (existing.meshes.size === 0) state.regions.delete(regionKey);
  else state.regions.set(regionKey, existing);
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
  state.chunks.clear();
  state.dirty.clear();
  state.totalObjects = 0;
}

export function createWorldSceneryBatcher(context: PlacementContext): WorldSceneryBatcher {
  const state: BatcherState = {
    context,
    chunks: new Map(),
    regions: new Map(),
    recycled: new Map(),
    dirty: new Set(),
    focus: null,
    totalObjects: 0,
  };
  return {
    setChunk: (id, key, placements, near) => {
      const prev = state.chunks.get(id);
      if (prev) {
        state.totalObjects -= prev.placements.length;
        state.dirty.add(prev.regionKey);
        if (prev.leftRegion) state.dirty.add(prev.leftRegion);
      }
      const nextRegion = regionKeyFor(state, key, near);
      state.chunks.set(id, { key, placements, near, regionKey: nextRegion });
      state.totalObjects += placements.length;
      state.dirty.add(nextRegion);
    },
    setChunkNear: (id, near) => {
      const entry = state.chunks.get(id);
      if (!entry) return;
      entry.near = near;
      moveChunkRegion(state, entry);
    },
    setFocus: (center) => refocus(state, center),
    removeChunk: (id) => {
      const prev = state.chunks.get(id);
      if (!prev) return;
      state.totalObjects -= prev.placements.length;
      state.dirty.add(prev.regionKey);
      if (prev.leftRegion) state.dirty.add(prev.leftRegion);
      state.chunks.delete(id);
    },
    markAllDirty: () => {
      for (const chunk of state.chunks.values()) moveChunkRegion(state, chunk);
      for (const regionKey of state.regions.keys()) state.dirty.add(regionKey);
      for (const chunk of state.chunks.values()) state.dirty.add(chunk.regionKey);
    },
    flush: (maxRegions) => {
      let flushed = 0;
      for (const regionKey of state.dirty) {
        if (flushed >= maxRegions) break;
        if (!parseRegionKey(regionKey).near) continue;
        state.dirty.delete(regionKey);
        rebuildRegion(state, regionKey);
        flushed += 1;
      }
      for (const regionKey of state.dirty) {
        if (flushed >= maxRegions) break;
        state.dirty.delete(regionKey);
        rebuildRegion(state, regionKey);
        flushed += 1;
      }
      return flushed;
    },
    objectCount: () => Math.max(0, state.totalObjects),
    dispose: () => disposeBatcher(state),
  };
}
