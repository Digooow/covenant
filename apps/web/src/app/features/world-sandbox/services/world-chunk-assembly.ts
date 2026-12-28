import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { IDisposable, Scene } from '@babylonjs/core/scene';
import { type WorldMapLayout, type WorldVector3, worldPeriod, wrapIndex } from '@covenant/shared';
import { measureWorldPerfSpan } from '../../../core/engine-ports/world-perf.port';
import {
  type StreamerPerfCounters,
  isFarFrom,
  isNearActive,
  recordChunkBuild,
} from './world-chunk-schedule.model';
export {
  type StreamerPerfCounters,
  chunkPriority,
  isNearActive,
  recordChunkBuild,
  updateHeading,
} from './world-chunk-schedule.model';
import type { TerrainMeshPool } from './world-terrain-mesh.pool';
import { createTerrainMesh } from './world-terrain-surface.mesh';
import { withBorderSkirts } from './world-far-terrain.model';
import { type ChunkKey, chunkId } from './world-hex-chunk.model';
import type { NatureKit } from './world-nature-kit.view';
import { type FixedRegionHost, chunkSceneryOf } from './world-region-scenery';
import { buildSpawnPlaza } from './world-plaza.view';
import {
  buildSceneryColliders,
  createHeightFieldCollider,
  sceneryCollidersOf,
} from './world-scenery-colliders';
import { SOLID_SCENERY_SHAPES, footprintLookupFor } from './world-scenery-footprint.view';
import type { WorldPhysicsClient } from './world-physics.client';
import {
  type SceneryKind,
  type SceneryPlacement,
  generateChunkScenery,
} from './world-scenery.model';
import { type PackedScenery, extractPackedPlacements } from './world-scenery-pack.model';
import type { SceneryTemplates, ShadowCaster, ShadowRemover } from './world-scenery.view';
import type { WorldSceneryBatcher } from './world-scenery-batcher.view';
import { buildTerrainSurfaceWithHeightField } from './world-terrain-heightfield.model';
import {
  type ChunkHeightField,
  TERRAIN_GRID,
  type TerrainSurface,
} from './world-terrain-surface.model';

export interface StreamerContext extends FixedRegionHost {
  readonly scene: Scene;
  readonly layout: WorldMapLayout;
  readonly material: StandardMaterial;
  readonly terrainPool?: TerrainMeshPool;
  readonly templates: SceneryTemplates;
  readonly cast: ShadowCaster;
  readonly removeShadow?: ShadowRemover;
  readonly physicsClient?: WorldPhysicsClient;
  nature: NatureKit | null;
  readonly spawn: WorldVector3;
  readonly spawnKey: ChunkKey;
}

export interface LoadedChunk {
  readonly key: ChunkKey;
  readonly ground: readonly IDisposable[];
  readonly terrainMesh?: Mesh;
  readonly heightField: ChunkHeightField;
  packed: PackedScenery;
  solidPlacements?: readonly SceneryPlacement[];
  colliders: readonly IDisposable[];
  nearActive: boolean;
  hasSceneryColliders?: boolean;
}

function isSolidSceneryKind(kind: SceneryKind): boolean {
  return SOLID_SCENERY_SHAPES[kind] !== undefined;
}

function solidPlacementsOf(chunk: LoadedChunk): readonly SceneryPlacement[] {
  chunk.solidPlacements ??= extractPackedPlacements(chunk.packed, isSolidSceneryKind);
  return chunk.solidPlacements;
}

export interface ReadyChunkPayload {
  readonly id: string;
  readonly key: ChunkKey;
  readonly surface: TerrainSurface;
  readonly heightField: ChunkHeightField;
  readonly scenery: readonly SceneryPlacement[];
  readonly packedScenery?: PackedScenery;
}

function plazaOriginFor(ctx: StreamerContext, key: ChunkKey): WorldVector3 | null {
  const chunksX = ctx.layout.columns / ctx.layout.chunkHexes;
  const chunksZ = ctx.layout.rows / ctx.layout.chunkHexes;
  const sameX = wrapIndex(key.cx, chunksX) === wrapIndex(ctx.spawnKey.cx, chunksX);
  const sameZ = wrapIndex(key.cz, chunksZ) === wrapIndex(ctx.spawnKey.cz, chunksZ);
  if (!sameX || !sameZ) return null;
  const period = worldPeriod(ctx.layout);
  return {
    x: ctx.spawn.x + ((key.cx - ctx.spawnKey.cx) / chunksX) * period.x,
    y: ctx.spawn.y,
    z: ctx.spawn.z + ((key.cz - ctx.spawnKey.cz) / chunksZ) * period.z,
  };
}

function attachChunkColliders(
  ctx: StreamerContext,
  key: ChunkKey,
  hf: ChunkHeightField,
  solids: readonly SceneryPlacement[],
  skipScenery = false,
): { readonly colliders: IDisposable[]; readonly colliderMs: number } {
  const name = `world-${chunkId(key)}-colliders`;
  const lookup = footprintLookupFor(ctx.nature);
  ctx.physicsClient?.syncChunk(chunkId(key), hf, sceneryCollidersOf(solids, lookup));
  const span = measureWorldPerfSpan('world:chunk-collider', () => [
    ...createHeightFieldCollider(ctx.scene, hf),
    ...(skipScenery ? [] : buildSceneryColliders(ctx.scene, solids, name, lookup)),
  ]);
  return { colliders: span.result, colliderMs: span.durationMs };
}

export function assembleChunkOnMainThread(
  context: StreamerContext,
  batcher: WorldSceneryBatcher,
  payload: ReadyChunkPayload,
  options: { readonly near: boolean; readonly attachNow: boolean },
): { readonly chunk: LoadedChunk; readonly totalMs: number; readonly colliderMs: number } {
  let colliderMs = 0;
  const { result: chunk, durationMs: totalMs } = measureWorldPerfSpan('world:chunk-build', () => {
    const meshName = `world-chunk-${payload.id}`;
    const mesh = context.terrainPool
      ? context.terrainPool.acquire(meshName, payload.surface)
      : createTerrainMesh(context.scene, meshName, payload.surface, context.material);
    mesh.receiveShadows = true;
    const plazaOrigin = plazaOriginFor(context, payload.key);
    const { scene, cast, removeShadow, layout } = context;
    const plaza = plazaOrigin
      ? buildSpawnPlaza(scene, plazaOrigin, cast, removeShadow, layout)
      : [];
    const packed = chunkSceneryOf(context, payload);
    batcher.setChunk(payload.id, payload.key, packed, options.near);
    const attach = options.near && options.attachNow;
    const solids = attach ? extractPackedPlacements(packed, isSolidSceneryKind) : undefined;
    const attached = solids
      ? attachChunkColliders(context, payload.key, payload.heightField, solids)
      : null;
    if (attached) colliderMs = attached.colliderMs;
    return {
      key: payload.key,
      ground: context.terrainPool ? plaza : [...plaza, mesh],
      ...(context.terrainPool ? { terrainMesh: mesh } : {}),
      heightField: payload.heightField,
      packed,
      solidPlacements: solids,
      colliders: attached?.colliders ?? [],
      nearActive: attach,
      hasSceneryColliders: attach,
    };
  });
  return { chunk, totalMs, colliderMs };
}

export function generateChunkSyncPayload(layout: WorldMapLayout, key: ChunkKey): ReadyChunkPayload {
  const built = buildTerrainSurfaceWithHeightField(layout, key);
  const surface = withBorderSkirts(built.surface, TERRAIN_GRID.CELLS_X, TERRAIN_GRID.CELLS_Z);
  const scenery = generateChunkScenery(layout, key);
  return { id: chunkId(key), key, surface, heightField: built.heightField, scenery };
}

export function releaseChunk(
  batcher: WorldSceneryBatcher,
  id: string,
  chunk: LoadedChunk,
  physicsClient?: WorldPhysicsClient,
  terrainPool?: TerrainMeshPool,
): void {
  physicsClient?.removeChunk(id);
  for (const part of chunk.colliders) part.dispose();
  batcher.removeChunk(id);
  if (chunk.terrainMesh) {
    if (terrainPool) terrainPool.release(chunk.terrainMesh);
    else chunk.terrainMesh.dispose();
  }
  for (const part of chunk.ground) part.dispose();
}

function updateChunkNear(
  opts: {
    readonly context: StreamerContext;
    readonly batcher: WorldSceneryBatcher;
    readonly perf: StreamerPerfCounters;
    readonly skipSceneryColliders?: boolean;
  },
  id: string,
  chunk: LoadedChunk,
  shouldBeNear: boolean,
): void {
  if (shouldBeNear !== chunk.nearActive) opts.batcher.setChunkNear(id, shouldBeNear);
  for (const part of chunk.colliders) part.dispose();
  if (!shouldBeNear) {
    Object.assign(chunk, { colliders: [], nearActive: false, hasSceneryColliders: false });
    return;
  }
  const attached = attachChunkColliders(
    opts.context,
    chunk.key,
    chunk.heightField,
    solidPlacementsOf(chunk),
    opts.skipSceneryColliders,
  );
  chunk.colliders = attached.colliders;
  if (attached.colliderMs > 0) opts.perf.lastColliderMs = attached.colliderMs;
  chunk.nearActive = true;
  chunk.hasSceneryColliders = !opts.skipSceneryColliders;
}

export function syncOneChunkNearState(opts: {
  readonly context: StreamerContext;
  readonly batcher: WorldSceneryBatcher;
  readonly loaded: Map<string, LoadedChunk>;
  readonly perf: StreamerPerfCounters;
  readonly center: ChunkKey;
  readonly activeRadiusChunks: number;
  readonly skipSceneryColliders?: boolean;
}): boolean {
  for (const [id, chunk] of opts.loaded) {
    const shouldBeNear = isNearActive(opts.center, chunk.key, opts.activeRadiusChunks);
    const needsScenery = shouldBeNear && !opts.skipSceneryColliders && !chunk.hasSceneryColliders;
    if (shouldBeNear === chunk.nearActive && !needsScenery) continue;
    updateChunkNear(opts, id, chunk, shouldBeNear);
    if (shouldBeNear) return true;
  }
  return false;
}

export function unloadDistantChunks(opts: {
  readonly loaded: Map<string, LoadedChunk>;
  readonly pending: Map<string, () => void>;
  readonly batcher: WorldSceneryBatcher;
  readonly onFarChanged: (key: ChunkKey) => void;
  readonly physicsClient?: WorldPhysicsClient;
  readonly terrainPool?: TerrainMeshPool;
  readonly center: ChunkKey;
  readonly limitChunks: number;
  readonly maxUnloads?: number;
}): boolean {
  const maxUnloads = opts.maxUnloads ?? Number.POSITIVE_INFINITY;
  let unloaded = 0;
  for (const [id, chunk] of opts.loaded) {
    if (unloaded >= maxUnloads) break;
    if (!isFarFrom(opts.center, chunk.key, opts.limitChunks)) continue;
    releaseChunk(opts.batcher, id, chunk, opts.physicsClient, opts.terrainPool);
    opts.loaded.delete(id);
    opts.onFarChanged(chunk.key);
    unloaded += 1;
  }
  for (const [id, cancel] of opts.pending) {
    const [cxStr, czStr] = id.split(':');
    if (!isFarFrom(opts.center, { cx: Number(cxStr), cz: Number(czStr) }, opts.limitChunks))
      continue;
    cancel();
    opts.pending.delete(id);
  }
  return unloaded > 0;
}

function resetQueueIfDrained(
  q: ReadyChunkPayload[],
  head: { value: number } | undefined,
  force: boolean,
): void {
  if (!head || !(force ? head.value > 0 : head.value >= q.length)) return;
  q.length = 0;
  head.value = 0;
}

export function applyReadyChunk(opts: {
  readonly context: StreamerContext;
  readonly batcher: WorldSceneryBatcher;
  readonly loaded: Map<string, LoadedChunk>;
  readonly readyQueue: ReadyChunkPayload[];
  readonly readyHeadRef?: { value: number };
  readonly perf: StreamerPerfCounters;
  readonly center: ChunkKey;
  readonly unloadLimit: number;
  readonly activeRadiusChunks: number;
  readonly onFarChanged: (key: ChunkKey) => void;
}): boolean {
  const head = opts.readyHeadRef;
  while ((head?.value ?? 0) < opts.readyQueue.length) {
    const next = opts.readyQueue[head?.value ?? 0];
    if (head) head.value += 1;
    else opts.readyQueue.shift();
    if (!next || opts.loaded.has(next.id) || isFarFrom(opts.center, next.key, opts.unloadLimit))
      continue;
    const near = isNearActive(opts.center, next.key, opts.activeRadiusChunks);
    const isCenter = next.key.cx === opts.center.cx && next.key.cz === opts.center.cz;
    const built = assembleChunkOnMainThread(opts.context, opts.batcher, next, {
      near,
      attachNow: isCenter,
    });
    opts.loaded.set(next.id, built.chunk);
    recordChunkBuild(opts.perf, built.totalMs, built.colliderMs);
    opts.onFarChanged(next.key);
    resetQueueIfDrained(opts.readyQueue, head, false);
    return true;
  }
  resetQueueIfDrained(opts.readyQueue, head, true);
  return false;
}
