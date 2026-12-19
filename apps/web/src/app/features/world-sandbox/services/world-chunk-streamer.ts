import type { Scene } from '@babylonjs/core/scene';
import { type WorldMapLayout, worldSpawnPosition } from '@covenant/shared';
import {
  type StreamerContext,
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
import {
  type StreamerState,
  WORLD_STREAMING,
  type WorldChunkStreamer,
  type WorldChunkStreamerOptions,
} from './world-chunk-streamer.model';
import { createWorldFarTerrain } from './world-far-terrain';
import { WORLD_VIEW_PROFILES, type WorldViewProfile } from './world-view-profile.model';
import type { WorldGenChunkResult, WorldGenPool } from './world-gen.pool';
import {
  type ChunkKey,
  chunkId,
  chunkKeyAt,
  createWantedChunksReader,
} from './world-hex-chunk.model';
import { applyTreeFadeRange } from './world-nature-kit.view';
import {
  type ShadowCaster,
  createSceneryTemplates,
  disposeSceneryTemplates,
} from './world-scenery.view';
import { createWorldSceneryBatcher } from './world-scenery-batcher.view';
import { TERRAIN_TEXTURE_SIZES, createTerrainSplatMaterial } from './world-terrain-splat.material';

export type { WorldStreamerPerfStats } from './world-perf-probe';
export type { WorldChunkStreamer, WorldChunkStreamerOptions } from './world-chunk-streamer.model';

function enqueueWantedChunks(state: StreamerState, center: ChunkKey, pool: WorldGenPool): void {
  for (const key of state.wantedAround(center)) {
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

function isSameChunk(a: ChunkKey | null, b: ChunkKey): boolean {
  return a !== null && a.cx === b.cx && a.cz === b.cz;
}

/** Mesmo pedaço do último quadro ocioso, sem filas e com o terreno distante assentado. */
function canSkipFrame(state: StreamerState, center: ChunkKey): boolean {
  return (
    isSameChunk(state.idleCenter, center) &&
    state.readyQueue.length === 0 &&
    state.pending.size === 0 &&
    state.far.isSettled()
  );
}

function syncChunksAround(state: StreamerState, x: number, z: number): void {
  updateHeading(state, x, z);
  const center = chunkKeyAt(state.context.layout, x, z);
  if (canSkipFrame(state, center)) return;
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
  const quiet = !didHeavyWork && flushed === 0;
  state.far.follow(center, quiet);
  state.idleCenter = quiet ? center : null;
}

function primeSpawnChunk(state: StreamerState, x: number, z: number): void {
  state.idleCenter = null;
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
      ...perf,
      loadedChunks: loaded.size,
      farTiles: far.tileCount(),
      sceneryObjects: batcher.objectCount(),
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
      state.idleCenter = null;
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
      disposeSceneryTemplates(context.templates);
      context.material.dispose(false, true);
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
  const radius = options.viewRadiusChunks ?? WORLD_STREAMING.VIEW_RADIUS_CHUNKS;
  const material = createTerrainSplatMaterial(
    scene,
    options.terrainTextureSize ?? terrainTextureSize,
    undefined,
    undefined,
    options.terrainAnisotropy,
  );
  const context: StreamerContext = {
    scene,
    layout,
    material,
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
    viewRadiusChunks: radius,
    batcher: createWorldSceneryBatcher(context),
    loaded: new Map(),
    pending: new Map(),
    readyQueue: [],
    far: createWorldFarTerrain(
      scene,
      layout,
      material,
      options.view ?? view,
      (cx, cz) => state.loaded.has(chunkId({ cx, cz })),
      pool ? { pool } : {},
    ),
    perf: { chunkBuildsTotal: 0, lastChunkMs: 0, maxChunkMs: 0, lastColliderMs: 0 },
    lastX: spawn.x,
    lastZ: spawn.z,
    headingX: 0,
    headingZ: 1,
    idleCenter: null,
    wantedAround: createWantedChunksReader(radius),
  };
  return buildStreamerHandle(state);
}
