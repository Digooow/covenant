import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';
import { type WorldMapLayout, worldSpawnPosition } from '@covenant/shared';
import {
  type LoadedChunk,
  type ReadyChunkPayload,
  type StreamerContext,
  type StreamerPerfCounters,
  applyReadyChunk,
  assembleChunkOnMainThread,
  chunkPriority,
  generateChunkSyncPayload,
  isNearActive,
  recordChunkBuild,
  releaseChunk,
  syncOneChunkNearState,
  unloadDistantChunks,
  updateHeading,
} from './world-chunk-assembly';
import { createWorldFarTerrain } from './world-far-terrain';
import { WORLD_VIEW_PROFILES, type WorldViewProfile } from './world-far-terrain.model';
import type { WorldGenChunkResult, WorldGenPool } from './world-gen.pool';
import { type ChunkKey, chunkId, chunkKeyAt, chunksAround } from './world-hex-chunk.model';
import { type NatureKit, applyTreeFadeRange } from './world-nature-kit.view';
import {
  type ShadowCaster,
  type ShadowRemover,
  createSceneryTemplates,
} from './world-scenery.view';
import { type WorldSceneryBatcher, createWorldSceneryBatcher } from './world-scenery-batcher.view';
import { TERRAIN_TEXTURE_SIZES, createTerrainSplatMaterial } from './world-terrain-splat.material';

export const WORLD_STREAMING = {
  VIEW_RADIUS_CHUNKS: 2,
  UNLOAD_MARGIN_CHUNKS: 1,
  ACTIVE_PHYSICS_RADIUS_CHUNKS: 1,
  BUILDS_PER_FRAME: 1,
  WARMUP_CHUNKS: 9,
  WARMUP_APPLIES_PER_FRAME: 1,
  FRAME_BUDGET_MS: 2,
  SCENERY_FLUSHES_PER_FRAME: 1,
  TREE_FADE_BAND_M: 34,
  TREE_FADE_WIDE_END_M: 148,
  TREE_FADE_BASE_END_M: 102,
} as const;

export interface WorldStreamerPerfStats {
  readonly loadedChunks: number;
  readonly farTiles: number;
  readonly sceneryObjects: number;
  readonly chunkBuildsTotal: number;
  readonly lastChunkMs: number;
  readonly maxChunkMs: number;
  readonly lastColliderMs: number;
  readonly lastFarTileMs: number;
}

export interface WorldChunkStreamer {
  readonly prime: (x: number, z: number) => void;
  readonly update: (x: number, z: number) => void;
  readonly loadedCount: () => number;
  readonly farTileCount: () => number;
  readonly perfStats: () => WorldStreamerPerfStats;
  readonly resetPerf: () => void;
  readonly useNatureKit: (kit: NatureKit) => void;
  readonly terrainMaterial: StandardMaterial;
  readonly dispose: () => void;
}

export interface WorldChunkStreamerOptions {
  readonly terrainTextureSize?: number;
  readonly terrainAnisotropy?: number;
  readonly view?: WorldViewProfile;
  readonly viewRadiusChunks?: number;
  readonly pool?: WorldGenPool;
  readonly removeShadow?: ShadowRemover;
}

interface StreamerState {
  readonly context: StreamerContext;
  readonly pool: WorldGenPool | null;
  readonly viewRadiusChunks: number;
  readonly batcher: WorldSceneryBatcher;
  readonly loaded: Map<string, LoadedChunk>;
  readonly pending: Map<string, () => void>;
  readonly readyQueue: ReadyChunkPayload[];
  readonly far: ReturnType<typeof createWorldFarTerrain>;
  readonly perf: StreamerPerfCounters;
  lastX: number;
  lastZ: number;
  headingX: number;
  headingZ: number;
}

function enqueueWantedChunks(state: StreamerState, center: ChunkKey, pool: WorldGenPool): void {
  for (const key of chunksAround(center, state.viewRadiusChunks)) {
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

function applyChunkStep(state: StreamerState, center: ChunkKey): boolean {
  if (state.pool?.isActive()) {
    enqueueWantedChunks(state, center, state.pool);
    const applyLimit =
      state.loaded.size < WORLD_STREAMING.WARMUP_CHUNKS
        ? WORLD_STREAMING.WARMUP_APPLIES_PER_FRAME
        : WORLD_STREAMING.BUILDS_PER_FRAME;
    const unloadLimit = state.viewRadiusChunks + WORLD_STREAMING.UNLOAD_MARGIN_CHUNKS;
    let appliedAny = false;
    for (let i = 0; i < applyLimit; i += 1) {
      const applied = applyReadyChunk({
        context: state.context,
        batcher: state.batcher,
        loaded: state.loaded,
        readyQueue: state.readyQueue,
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
  for (const key of chunksAround(center, state.viewRadiusChunks)) {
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

function syncChunksAround(state: StreamerState, x: number, z: number): void {
  updateHeading(state, x, z);
  const center = chunkKeyAt(state.context.layout, x, z);
  let didHeavyWork = applyChunkStep(state, center);
  const didUnload = unloadDistantChunks({
    loaded: state.loaded,
    pending: state.pending,
    batcher: state.batcher,
    onFarChanged: (key) => state.far.markChunkChanged(key),
    center,
    limitChunks: state.viewRadiusChunks + WORLD_STREAMING.UNLOAD_MARGIN_CHUNKS,
    maxUnloads: state.pool?.isActive() ? 1 : Number.POSITIVE_INFINITY,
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
    });
  }
  const flushed = didHeavyWork ? 0 : state.batcher.flush(WORLD_STREAMING.SCENERY_FLUSHES_PER_FRAME);
  state.far.follow(center, !didHeavyWork && flushed === 0);
}

function primeSpawnChunk(state: StreamerState, x: number, z: number): void {
  state.lastX = x;
  state.lastZ = z;
  const center = chunkKeyAt(state.context.layout, x, z);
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

function buildStreamerHandle(state: StreamerState): WorldChunkStreamer {
  const { loaded, pending, readyQueue, batcher, far, perf, context, viewRadiusChunks } = state;
  const treeFadeEndM =
    viewRadiusChunks >= 3
      ? WORLD_STREAMING.TREE_FADE_WIDE_END_M
      : WORLD_STREAMING.TREE_FADE_BASE_END_M;
  return {
    prime: (x, z) => primeSpawnChunk(state, x, z),
    update: (x, z) => syncChunksAround(state, x, z),
    loadedCount: () => loaded.size,
    farTileCount: far.tileCount,
    perfStats: () => ({
      loadedChunks: loaded.size,
      farTiles: far.tileCount(),
      sceneryObjects: batcher.objectCount(),
      chunkBuildsTotal: perf.chunkBuildsTotal,
      lastChunkMs: perf.lastChunkMs,
      maxChunkMs: perf.maxChunkMs,
      lastColliderMs: perf.lastColliderMs,
      lastFarTileMs: far.lastRebuildMs(),
    }),
    resetPerf: () => {
      perf.lastChunkMs = 0;
      perf.maxChunkMs = 0;
      perf.lastColliderMs = 0;
    },
    useNatureKit: (kit) => {
      applyTreeFadeRange(kit, treeFadeEndM - WORLD_STREAMING.TREE_FADE_BAND_M, treeFadeEndM);
      context.nature = kit;
      batcher.markAllDirty();
    },
    terrainMaterial: context.material,
    dispose: () => {
      for (const cancel of pending.values()) cancel();
      pending.clear();
      readyQueue.length = 0;
      for (const [id, chunk] of loaded) releaseChunk(batcher, id, chunk);
      loaded.clear();
      batcher.dispose();
      far.dispose();
    },
  };
}

export function createWorldChunkStreamer(
  scene: Scene,
  layout: WorldMapLayout,
  cast: ShadowCaster,
  terrainTextureSize: number = TERRAIN_TEXTURE_SIZES.FULL,
  view: WorldViewProfile = WORLD_VIEW_PROFILES.balanced,
  options: WorldChunkStreamerOptions = {},
): WorldChunkStreamer {
  const spawn = worldSpawnPosition(layout);
  const pool = options.pool ?? null;
  const context: StreamerContext = {
    scene,
    layout,
    material: createTerrainSplatMaterial(
      scene,
      options.terrainTextureSize ?? terrainTextureSize,
      undefined,
      undefined,
      options.terrainAnisotropy,
    ),
    templates: createSceneryTemplates(scene),
    cast,
    removeShadow: options.removeShadow,
    nature: null,
    spawn,
    spawnKey: chunkKeyAt(layout, spawn.x, spawn.z),
  };
  const state: StreamerState = {
    context,
    pool,
    viewRadiusChunks: options.viewRadiusChunks ?? WORLD_STREAMING.VIEW_RADIUS_CHUNKS,
    batcher: createWorldSceneryBatcher(context),
    loaded: new Map(),
    pending: new Map(),
    readyQueue: [],
    far: createWorldFarTerrain(
      scene,
      layout,
      context.material,
      options.view ?? view,
      (cx, cz) => state.loaded.has(chunkId({ cx, cz })),
      pool ? { pool } : {},
    ),
    perf: { chunkBuildsTotal: 0, lastChunkMs: 0, maxChunkMs: 0, lastColliderMs: 0 },
    lastX: spawn.x,
    lastZ: spawn.z,
    headingX: 0,
    headingZ: 1,
  };
  return buildStreamerHandle(state);
}
