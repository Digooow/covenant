import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';
import { type WorldMapLayout, worldSpawnPosition } from '@covenant/shared';
import { type StreamerContext, releaseChunk } from './world-chunk-assembly';
import {
  type StreamerState,
  WORLD_STREAMING,
  primeSpawnChunk,
  syncChunksAround,
} from './world-chunk-streaming.step';
import { createWorldFarTerrain } from './world-far-terrain';
import { WORLD_VIEW_PROFILES, type WorldViewProfile } from './world-view-profile.model';
import type { WorldGenPool } from './world-gen.pool';
import { chunkId, chunkKeyAt, createWantedChunksReader } from './world-hex-chunk.model';
import { type NatureKit, applyTreeFadeRange } from './world-nature-kit.view';
import {
  type ShadowCaster,
  type ShadowRemover,
  createSceneryTemplates,
  disposeSceneryTemplates,
} from './world-scenery.view';
import { createWorldSceneryBatcher } from './world-scenery-batcher.view';
import type { WorldStreamerPerfStats } from './world-perf-probe';
import { TERRAIN_TEXTURE_SIZES, createTerrainSplatMaterial } from './world-terrain-splat.material';

export type { WorldStreamerPerfStats } from './world-perf-probe';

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
    wantedAround: createWantedChunksReader(radius),
  };
  return buildStreamerHandle(state);
}
