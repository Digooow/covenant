import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsBody } from '@babylonjs/core/Physics/v2/physicsBody';
import { PhysicsShapeHeightField } from '@babylonjs/core/Physics/v2/physicsShape';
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
import { createTerrainMesh } from './world-terrain-surface.mesh';
import { withBorderSkirts } from './world-far-terrain.model';
import { type ChunkKey, chunkId } from './world-hex-chunk.model';
import type { NatureKit } from './world-nature-kit.view';
import { buildSpawnPlaza } from './world-plaza.view';
import { WORLD_STATIC_BODY, buildSceneryColliders } from './world-scenery-colliders';
import { footprintLookupFor } from './world-scenery-footprint.view';
import { type SceneryPlacement, generateChunkScenery } from './world-scenery.model';
import { type PackedScenery, unpackScenery } from './world-scenery-pack.model';
import type { SceneryTemplates, ShadowCaster, ShadowRemover } from './world-scenery.view';
import type { WorldSceneryBatcher } from './world-scenery-batcher.view';
import { buildTerrainSurfaceWithHeightField } from './world-terrain-heightfield.model';
import {
  type ChunkHeightField,
  TERRAIN_GRID,
  type TerrainSurface,
} from './world-terrain-surface.model';

export interface StreamerContext {
  readonly scene: Scene;
  readonly layout: WorldMapLayout;
  readonly material: StandardMaterial;
  readonly templates: SceneryTemplates;
  readonly cast: ShadowCaster;
  readonly removeShadow?: ShadowRemover;
  nature: NatureKit | null;
  readonly spawn: WorldVector3;
  readonly spawnKey: ChunkKey;
}

export interface LoadedChunk {
  readonly key: ChunkKey;
  readonly ground: readonly IDisposable[];
  readonly heightField: ChunkHeightField;
  readonly placements: readonly SceneryPlacement[];
  colliders: readonly IDisposable[];
  nearActive: boolean;
  hasSceneryColliders?: boolean;
}

export interface ReadyChunkPayload {
  readonly id: string;
  readonly key: ChunkKey;
  readonly surface: TerrainSurface;
  readonly heightField: ChunkHeightField;
  readonly scenery: readonly SceneryPlacement[];
  readonly packedScenery?: PackedScenery;
}

function createHeightFieldCollider(scene: Scene, hf: ChunkHeightField): IDisposable[] {
  if (!scene.getPhysicsEngine()) return [];
  const shape = new PhysicsShapeHeightField(
    hf.sizeX,
    hf.sizeZ,
    hf.samples,
    hf.samples,
    hf.heights,
    scene,
  );
  shape.material = {
    friction: WORLD_STATIC_BODY.friction,
    restitution: WORLD_STATIC_BODY.restitution,
  };
  const anchor = new TransformNode(`world-hf-${hf.originX}:${hf.originZ}`, scene);
  anchor.position.set(hf.originX + hf.sizeX / 2, 0, hf.originZ + hf.sizeZ / 2);
  const body = new PhysicsBody(anchor, PhysicsMotionType.STATIC, false, scene);
  body.shape = shape;
  return [body, shape, anchor];
}

function plazaOriginFor(context: StreamerContext, key: ChunkKey): WorldVector3 | null {
  const { layout, spawn, spawnKey } = context;
  const chunksX = layout.columns / layout.chunkHexes;
  const chunksZ = layout.rows / layout.chunkHexes;
  const sameX = wrapIndex(key.cx, chunksX) === wrapIndex(spawnKey.cx, chunksX);
  const sameZ = wrapIndex(key.cz, chunksZ) === wrapIndex(spawnKey.cz, chunksZ);
  if (!sameX || !sameZ) return null;
  const period = worldPeriod(layout);
  return {
    x: spawn.x + ((key.cx - spawnKey.cx) / chunksX) * period.x,
    y: spawn.y,
    z: spawn.z + ((key.cz - spawnKey.cz) / chunksZ) * period.z,
  };
}

function attachChunkColliders(
  context: StreamerContext,
  key: ChunkKey,
  heightField: ChunkHeightField,
  placements: readonly SceneryPlacement[],
  skipScenery = false,
): { readonly colliders: IDisposable[]; readonly colliderMs: number } {
  const span = measureWorldPerfSpan('world:chunk-collider', () => [
    ...createHeightFieldCollider(context.scene, heightField),
    ...(skipScenery
      ? []
      : buildSceneryColliders(
          context.scene,
          placements,
          `world-${chunkId(key)}-colliders`,
          footprintLookupFor(context.nature),
        )),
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
    const mesh: Mesh = createTerrainMesh(
      context.scene,
      `world-chunk-${payload.id}`,
      payload.surface,
      context.material,
    );
    mesh.receiveShadows = true;
    const plazaOrigin = plazaOriginFor(context, payload.key);
    const plaza = plazaOrigin
      ? buildSpawnPlaza(context.scene, plazaOrigin, context.cast, context.removeShadow)
      : [];
    const placements = payload.packedScenery
      ? unpackScenery(payload.packedScenery)
      : payload.scenery;
    batcher.setChunk(payload.id, payload.key, placements, options.near);
    let colliders: IDisposable[] = [];
    if (options.near && options.attachNow) {
      const attached = attachChunkColliders(context, payload.key, payload.heightField, placements);
      colliders = attached.colliders;
      colliderMs = attached.colliderMs;
    }
    return {
      key: payload.key,
      ground: [...plaza, mesh],
      heightField: payload.heightField,
      placements,
      colliders,
      nearActive: options.near && options.attachNow,
      hasSceneryColliders: options.near && options.attachNow,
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

export function releaseChunk(batcher: WorldSceneryBatcher, id: string, chunk: LoadedChunk): void {
  for (const part of chunk.colliders) part.dispose();
  batcher.removeChunk(id);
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
    chunk.colliders = [];
    chunk.nearActive = false;
    chunk.hasSceneryColliders = false;
    return;
  }
  const attached = attachChunkColliders(
    opts.context,
    chunk.key,
    chunk.heightField,
    chunk.placements,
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
  readonly center: ChunkKey;
  readonly limitChunks: number;
  readonly maxUnloads?: number;
}): boolean {
  const maxUnloads = opts.maxUnloads ?? Number.POSITIVE_INFINITY;
  let unloaded = 0;
  for (const [id, chunk] of opts.loaded) {
    if (unloaded >= maxUnloads) break;
    if (!isFarFrom(opts.center, chunk.key, opts.limitChunks)) continue;
    releaseChunk(opts.batcher, id, chunk);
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
  while ((head ? head.value : 0) < opts.readyQueue.length) {
    const idx = head ? head.value : 0;
    const next = opts.readyQueue[idx];
    if (head) head.value += 1;
    else opts.readyQueue.shift();
    if (!next || opts.loaded.has(next.id) || isFarFrom(opts.center, next.key, opts.unloadLimit))
      continue;
    const near = isNearActive(opts.center, next.key, opts.activeRadiusChunks);
    const built = assembleChunkOnMainThread(opts.context, opts.batcher, next, {
      near,
      attachNow: false,
    });
    opts.loaded.set(next.id, built.chunk);
    recordChunkBuild(opts.perf, built.totalMs, built.colliderMs);
    opts.onFarChanged(next.key);
    const isExhausted = head !== undefined && head.value >= opts.readyQueue.length;
    if (head && isExhausted) {
      opts.readyQueue.length = 0;
      head.value = 0;
    }
    return true;
  }
  const hasDrainedHead = (head?.value ?? 0) > 0;
  if (head && hasDrainedHead) {
    opts.readyQueue.length = 0;
    head.value = 0;
  }
  return false;
}
