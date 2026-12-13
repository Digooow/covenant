import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { PhysicsMotionType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsBody } from '@babylonjs/core/Physics/v2/physicsBody';
import { PhysicsShapeHeightField } from '@babylonjs/core/Physics/v2/physicsShape';
import type { IDisposable, Scene } from '@babylonjs/core/scene';
import { type WorldMapLayout, type WorldVector3, worldPeriod, wrapIndex } from '@covenant/shared';
import { measureWorldPerfSpan } from '../../../core/engine-ports/world-perf.port';
import { createTerrainMesh } from './world-far-terrain';
import { withBorderSkirts } from './world-far-terrain.model';
import { type ChunkKey, chunkId } from './world-hex-chunk.model';
import type { NatureKit } from './world-nature-kit.view';
import { buildSpawnPlaza } from './world-plaza.view';
import { buildSceneryColliders } from './world-scenery-colliders';
import { type SceneryPlacement, generateChunkScenery } from './world-scenery.model';
import type { SceneryTemplates, ShadowCaster, ShadowRemover } from './world-scenery.view';
import type { WorldSceneryBatcher } from './world-scenery-batcher.view';
import { buildTerrainSurfaceWithHeightField } from './world-terrain-heightfield.model';
import {
  type ChunkHeightField,
  TERRAIN_GRID,
  type TerrainSurface,
} from './world-terrain-surface.model';
import { WORLD_STATIC_BODY } from './world-terrain.mesh';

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
}

export interface ReadyChunkPayload {
  readonly id: string;
  readonly key: ChunkKey;
  readonly surface: TerrainSurface;
  readonly heightField: ChunkHeightField;
  readonly scenery: readonly SceneryPlacement[];
}

export interface StreamerPerfCounters {
  chunkBuildsTotal: number;
  lastChunkMs: number;
  maxChunkMs: number;
  lastColliderMs: number;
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

export function attachChunkColliders(
  context: StreamerContext,
  key: ChunkKey,
  heightField: ChunkHeightField,
  placements: readonly SceneryPlacement[],
): { readonly colliders: IDisposable[]; readonly colliderMs: number } {
  const span = measureWorldPerfSpan('world:chunk-collider', () => [
    ...createHeightFieldCollider(context.scene, heightField),
    ...buildSceneryColliders(context.scene, placements, `world-${chunkId(key)}-colliders`),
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
    const plaza = plazaOrigin ? buildSpawnPlaza(context.scene, plazaOrigin, context.cast) : [];
    batcher.setChunk(payload.id, payload.key, payload.scenery, options.near);
    let colliders: IDisposable[] = [];
    if (options.near && options.attachNow) {
      const attached = attachChunkColliders(
        context,
        payload.key,
        payload.heightField,
        payload.scenery,
      );
      colliders = attached.colliders;
      colliderMs = attached.colliderMs;
    }
    return {
      key: payload.key,
      ground: [...plaza, mesh],
      heightField: payload.heightField,
      placements: payload.scenery,
      colliders,
      nearActive: options.near && options.attachNow,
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

export function isNearActive(center: ChunkKey, key: ChunkKey, activeRadiusChunks: number): boolean {
  return Math.max(Math.abs(key.cx - center.cx), Math.abs(key.cz - center.cz)) <= activeRadiusChunks;
}

export function isFarFrom(center: ChunkKey, key: ChunkKey, limitChunks: number): boolean {
  return Math.max(Math.abs(key.cx - center.cx), Math.abs(key.cz - center.cz)) > limitChunks;
}

export function recordChunkBuild(
  perf: StreamerPerfCounters,
  totalMs: number,
  colliderMs: number,
): void {
  perf.chunkBuildsTotal += 1;
  perf.lastChunkMs = totalMs;
  if (totalMs > perf.maxChunkMs) perf.maxChunkMs = totalMs;
  if (colliderMs > 0) perf.lastColliderMs = colliderMs;
}

export function chunkPriority(
  center: ChunkKey,
  key: ChunkKey,
  heading: { readonly x: number; readonly z: number },
): number {
  const dx = key.cx - center.cx;
  const dz = key.cz - center.cz;
  const dist = Math.hypot(dx, dz);
  if (dist === 0) return 0;
  const align = (dx * heading.x + dz * heading.z) / dist;
  return dist - align * 0.45;
}

export function syncOneChunkNearState(opts: {
  readonly context: StreamerContext;
  readonly batcher: WorldSceneryBatcher;
  readonly loaded: Map<string, LoadedChunk>;
  readonly perf: StreamerPerfCounters;
  readonly center: ChunkKey;
  readonly activeRadiusChunks: number;
}): boolean {
  const { context, batcher, loaded, perf, center, activeRadiusChunks } = opts;
  for (const [id, chunk] of loaded) {
    const shouldBeNear = isNearActive(center, chunk.key, activeRadiusChunks);
    if (shouldBeNear === chunk.nearActive) continue;
    batcher.setChunkNear(id, shouldBeNear);
    if (shouldBeNear) {
      const attached = attachChunkColliders(
        context,
        chunk.key,
        chunk.heightField,
        chunk.placements,
      );
      chunk.colliders = attached.colliders;
      if (attached.colliderMs > 0) perf.lastColliderMs = attached.colliderMs;
      chunk.nearActive = true;
      return true;
    }
    for (const part of chunk.colliders) part.dispose();
    chunk.colliders = [];
    chunk.nearActive = false;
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

export interface StreamerHeading {
  lastX: number;
  lastZ: number;
  headingX: number;
  headingZ: number;
}

export function updateHeading(state: StreamerHeading, x: number, z: number): void {
  const dx = x - state.lastX;
  const dz = z - state.lastZ;
  const len = Math.hypot(dx, dz);
  if (len > 0.05) {
    state.headingX = dx / len;
    state.headingZ = dz / len;
    state.lastX = x;
    state.lastZ = z;
  }
}

export function applyReadyChunk(opts: {
  readonly context: StreamerContext;
  readonly batcher: WorldSceneryBatcher;
  readonly loaded: Map<string, LoadedChunk>;
  readonly readyQueue: ReadyChunkPayload[];
  readonly perf: StreamerPerfCounters;
  readonly center: ChunkKey;
  readonly unloadLimit: number;
  readonly activeRadiusChunks: number;
  readonly onFarChanged: (key: ChunkKey) => void;
}): boolean {
  while (opts.readyQueue.length > 0) {
    const next = opts.readyQueue.shift();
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
    return true;
  }
  return false;
}
