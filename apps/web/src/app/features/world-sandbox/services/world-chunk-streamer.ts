import type { Scene } from '@babylonjs/core/scene';
import { type WorldMapLayout, worldSpawnPosition } from '@covenant/shared';
import { type StreamerContext, releaseChunk } from './world-chunk-assembly';
import {
  isAreaAroundLoaded,
  readChunkReadiness,
  readChunkReadinessInView,
} from './world-chunk-readiness';
import { cancelPrefetch, createChunkPrefetch } from './world-chunk-prefetch';
import {
  enqueueWantedChunks,
  primeSpawnChunk,
  syncChunksAround,
} from './world-chunk-streaming.step';
import {
  type StreamerState,
  WORLD_STREAMING,
  type WorldChunkStreamer,
  type WorldChunkStreamerOptions,
} from './world-chunk-streamer.model';
import { createWorldFarTerrain } from './world-far-terrain';
import { WORLD_VIEW_PROFILES, type WorldViewProfile } from './world-view-profile.model';
import { chunkId, chunkKeyAt, createWantedChunksReader } from './world-hex-chunk.model';
import { worldNatureRevealM } from './world-atmosphere.model';
import {
  type ShadowCaster,
  createSceneryTemplates,
  disposeSceneryTemplates,
} from './world-scenery.view';
import { type WorldSceneryBatcher, createWorldSceneryBatcher } from './world-scenery-batcher.view';
import { followFixedRegion } from './world-region-chunks';
import { refitSceneryColliders } from './world-scenery-collider-refit';
import { footprintLookupFor } from './world-scenery-footprint.view';
import { forEachTrunkNear } from './world-scenery-trunks.util';
import { sampleChunkHeightField } from './world-terrain-heightfield.model';
import { createTerrainMeshPool } from './world-terrain-mesh.pool';
import { TERRAIN_TEXTURE_SIZES, createTerrainSplatMaterial } from './world-terrain-splat.material';

export type { WorldStreamerPerfStats } from './world-perf-probe';
export type { WorldChunkStreamer, WorldChunkStreamerOptions } from './world-chunk-streamer.model';

function prewarmAround(state: StreamerState, x: number, z: number): void {
  if (state.pool?.isActive()) {
    enqueueWantedChunks(state, chunkKeyAt(state.context.layout, x, z), state.pool, true);
  }
}

function disposeStreamer(state: StreamerState): void {
  const { loaded, pending, readyQueue, batcher, far, context } = state;
  for (const cancel of pending.values()) cancel();
  pending.clear();
  cancelPrefetch(state.prefetch);
  state.failedRetryAt.clear();
  readyQueue.length = 0;
  state.readyHead.value = 0;
  for (const [id, chunk] of loaded) {
    releaseChunk(batcher, id, chunk, context.physicsClient, context.terrainPool);
  }
  loaded.clear();
  batcher.dispose();
  far.dispose();
  context.terrainPool?.dispose();
  disposeSceneryTemplates(context.templates);
  context.material.dispose(false, true);
}

function buildStreamerHandle(state: StreamerState): WorldChunkStreamer {
  const { loaded, batcher, far, perf, context } = state;
  let trunkFootprints = footprintLookupFor(context.nature);
  return {
    prime: (x, z) => primeSpawnChunk(state, x, z),
    prewarm: (x, z) => prewarmAround(state, x, z),
    update: (x, z, skipSceneryColliders, motion) =>
      syncChunksAround(state, x, z, skipSceneryColliders, motion),
    readiness: (x, z, view) =>
      view ? readChunkReadinessInView(state, x, z, view) : readChunkReadiness(state, x, z),
    isAreaLoaded: (x, z) => isAreaAroundLoaded(state, x, z),
    loadedCount: () => loaded.size,
    farTileCount: far.tileCount,
    perfStats: () => ({
      ...perf,
      loadedChunks: loaded.size,
      farTiles: far.tileCount(),
      sceneryObjects: batcher.objectCount(),
      lastFarTileMs: far.lastRebuildMs(),
      farDiagnostics: far.diagnostics(),
    }),
    resetPerf: () => {
      perf.lastChunkMs = 0;
      perf.maxChunkMs = 0;
      perf.lastColliderMs = 0;
    },
    useNatureKit: (kit) => {
      context.nature = kit;
      trunkFootprints = footprintLookupFor(kit);
      refitSceneryColliders(state, kit);
      batcher.markAllDirty();
      state.idleCenter = null;
      state.nearSync = undefined;
    },
    trunksNear: (x, z, reachM, visit) =>
      forEachTrunkNear(
        context.layout,
        batcher.chunkPlacements,
        x,
        z,
        reachM,
        visit,
        trunkFootprints,
      ),
    sampleHeight: (x, z) => {
      const chunk = loaded.get(chunkId(chunkKeyAt(context.layout, x, z)));
      return chunk ? sampleChunkHeightField(chunk.heightField, x, z) : null;
    },
    terrainMaterial: context.material,
    dispose: () => disposeStreamer(state),
  };
}

/** Quem desenha as plantas: a placa (doc 41), se foi pedida, ou os lotes de sempre. */
function createBatcher(
  context: StreamerContext,
  options: WorldChunkStreamerOptions,
): WorldSceneryBatcher {
  return (
    options.createBatcher?.(() => context.nature) ??
    createWorldSceneryBatcher(context, options.batchPool ?? null)
  );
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
    terrainPool: createTerrainMeshPool(scene, material),
    templates: createSceneryTemplates(scene),
    cast,
    removeShadow: options.removeShadow,
    physicsClient: options.physicsClient,
    fixedRegion: options.fixedRegion,
    nature: null,
    spawn,
    spawnKey: chunkKeyAt(layout, spawn.x, spawn.z),
  };
  const revealM = worldNatureRevealM(context.layout, radius);
  const state: StreamerState = {
    context,
    pool,
    viewRadiusChunks: radius,
    readCpuPressure: options.readCpuPressure,
    batcher: createBatcher(context, options),
    loaded: new Map(),
    pending: new Map(),
    failedRetryAt: new Map(),
    readyQueue: [],
    readyHead: { value: 0 },
    far: createWorldFarTerrain(
      scene,
      layout,
      material,
      options.view ?? view,
      (cx, cz) => state.loaded.has(chunkId({ cx, cz })),
      pool ? { pool, impostorRevealM: revealM } : { impostorRevealM: revealM },
    ),
    perf: { chunkBuildsTotal: 0, lastChunkMs: 0, maxChunkMs: 0, lastColliderMs: 0 },
    lastX: spawn.x,
    lastZ: spawn.z,
    headingX: 0,
    headingZ: 1,
    idleCenter: null,
    wantedAround: createWantedChunksReader(radius),
    prefetch: createChunkPrefetch(),
    realCoverage: { version: -1, cx: Number.NaN, cz: Number.NaN },
  };
  followFixedRegion(state);
  return buildStreamerHandle(state);
}
