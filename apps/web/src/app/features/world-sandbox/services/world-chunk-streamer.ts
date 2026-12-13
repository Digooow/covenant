import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { PhysicsShapeType } from '@babylonjs/core/Physics/v2/IPhysicsEnginePlugin';
import { PhysicsAggregate } from '@babylonjs/core/Physics/v2/physicsAggregate';
import type { IDisposable, Scene } from '@babylonjs/core/scene';
import {
  type WorldMapLayout,
  type WorldVector3,
  worldPeriod,
  worldSpawnPosition,
  wrapIndex,
} from '@covenant/shared';
import { measureWorldPerfSpan } from '../../../core/engine-ports/world-perf.port';
import { type ChunkKey, chunkId, chunkKeyAt, chunksAround } from './world-hex-chunk.model';
import { buildSpawnPlaza } from './world-plaza.view';
import { generateChunkScenery } from './world-scenery.model';
import {
  type SceneryTemplates,
  type ShadowCaster,
  createSceneryTemplates,
  placeChunkScenery,
} from './world-scenery.view';
import type { NatureKit } from './world-nature-kit.view';
import { WORLD_STATIC_BODY } from './world-terrain.mesh';
import { createTerrainMesh, createWorldFarTerrain } from './world-far-terrain';
import {
  WORLD_VIEW_PROFILES,
  type WorldViewProfile,
  withBorderSkirts,
} from './world-far-terrain.model';
import { TERRAIN_TEXTURE_SIZES, createTerrainSplatMaterial } from './world-terrain-splat.material';
import { TERRAIN_GRID, buildTerrainSurface } from './world-terrain-surface.model';

export const WORLD_STREAMING = {
  VIEW_RADIUS_CHUNKS: 2,
  UNLOAD_MARGIN_CHUNKS: 1,
  BUILDS_PER_FRAME: 2,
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
  readonly useNatureKit: (kit: NatureKit) => void;
  readonly terrainMaterial: StandardMaterial;
  readonly dispose: () => void;
}

interface StreamerContext {
  readonly scene: Scene;
  readonly layout: WorldMapLayout;
  readonly material: StandardMaterial;
  readonly templates: SceneryTemplates;
  readonly cast: ShadowCaster;
  nature: NatureKit | null;
  readonly spawn: WorldVector3;
  readonly spawnKey: ChunkKey;
}

function createSurfaceMesh(context: StreamerContext, key: ChunkKey): Mesh {
  const surface = withBorderSkirts(
    buildTerrainSurface(context.layout, key),
    TERRAIN_GRID.CELLS_X,
    TERRAIN_GRID.CELLS_Z,
  );
  const mesh = createTerrainMesh(
    context.scene,
    `world-chunk-${chunkId(key)}`,
    surface,
    context.material,
  );
  mesh.receiveShadows = true;
  return mesh;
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

interface LoadedChunk {
  readonly key: ChunkKey;
  readonly ground: readonly IDisposable[];
  scenery: readonly IDisposable[];
}

function buildChunkScenery(context: StreamerContext, key: ChunkKey): IDisposable[] {
  return placeChunkScenery(
    context,
    generateChunkScenery(context.layout, key),
    `world-${chunkId(key)}`,
  );
}

interface ChunkBuildMetrics {
  readonly chunk: LoadedChunk;
  readonly totalMs: number;
  readonly colliderMs: number;
}

function buildChunk(context: StreamerContext, key: ChunkKey): ChunkBuildMetrics {
  let colliderMs = 0;
  const { result: chunk, durationMs: totalMs } = measureWorldPerfSpan('world:chunk-build', () => {
    const surface = measureWorldPerfSpan('world:chunk-mesh', () =>
      createSurfaceMesh(context, key),
    ).result;
    const colliderSpan = measureWorldPerfSpan(
      'world:chunk-collider',
      () => new PhysicsAggregate(surface, PhysicsShapeType.MESH, WORLD_STATIC_BODY, context.scene),
    );
    colliderMs = colliderSpan.durationMs;
    const plazaOrigin = plazaOriginFor(context, key);
    const plaza = plazaOrigin ? buildSpawnPlaza(context.scene, plazaOrigin, context.cast) : [];
    const scenery = measureWorldPerfSpan('world:chunk-scenery', () =>
      buildChunkScenery(context, key),
    ).result;
    return { key, ground: [...plaza, colliderSpan.result, surface], scenery };
  });
  return { chunk, totalMs, colliderMs };
}

function releaseChunk(chunk: LoadedChunk): void {
  for (const part of chunk.scenery) part.dispose();
  for (const part of chunk.ground) part.dispose();
}

function isFarFrom(center: ChunkKey, key: ChunkKey): boolean {
  const limit = WORLD_STREAMING.VIEW_RADIUS_CHUNKS + WORLD_STREAMING.UNLOAD_MARGIN_CHUNKS;
  return Math.max(Math.abs(key.cx - center.cx), Math.abs(key.cz - center.cz)) > limit;
}

function createStreamerContext(
  scene: Scene,
  layout: WorldMapLayout,
  cast: ShadowCaster,
  terrainTextureSize: number,
): StreamerContext {
  const spawn = worldSpawnPosition(layout);
  return {
    scene,
    layout,
    material: createTerrainSplatMaterial(scene, terrainTextureSize),
    templates: createSceneryTemplates(scene),
    cast,
    nature: null,
    spawn,
    spawnKey: chunkKeyAt(layout, spawn.x, spawn.z),
  };
}

interface StreamerPerfCounters {
  sceneryObjects: number;
  chunkBuildsTotal: number;
  lastChunkMs: number;
  maxChunkMs: number;
  lastColliderMs: number;
}

function recordChunkBuild(perf: StreamerPerfCounters, built: ChunkBuildMetrics): void {
  perf.sceneryObjects += built.chunk.scenery.length;
  perf.chunkBuildsTotal += 1;
  perf.lastChunkMs = built.totalMs;
  if (built.totalMs > perf.maxChunkMs) perf.maxChunkMs = built.totalMs;
  perf.lastColliderMs = built.colliderMs;
}

interface StreamerState {
  readonly context: StreamerContext;
  readonly loaded: Map<string, LoadedChunk>;
  readonly staleScenery: Set<string>;
  readonly far: ReturnType<typeof createWorldFarTerrain>;
  readonly perf: StreamerPerfCounters;
}

function refreshStaleScenery(state: StreamerState, budget: number): void {
  let refreshed = 0;
  for (const id of state.staleScenery) {
    if (refreshed >= budget) break;
    state.staleScenery.delete(id);
    const chunk = state.loaded.get(id);
    if (!chunk) continue;
    state.perf.sceneryObjects -= chunk.scenery.length;
    for (const part of chunk.scenery) part.dispose();
    chunk.scenery = buildChunkScenery(state.context, chunk.key);
    state.perf.sceneryObjects += chunk.scenery.length;
    refreshed += 1;
  }
}

function syncChunksAround(state: StreamerState, x: number, z: number, budget: number): void {
  const center = chunkKeyAt(state.context.layout, x, z);
  let built = 0;
  for (const key of chunksAround(center, WORLD_STREAMING.VIEW_RADIUS_CHUNKS)) {
    if (built >= budget) break;
    const id = chunkId(key);
    if (state.loaded.has(id)) continue;
    const builtChunk = buildChunk(state.context, key);
    state.loaded.set(id, builtChunk.chunk);
    recordChunkBuild(state.perf, builtChunk);
    state.far.markChunkChanged(key);
    built += 1;
  }
  for (const [id, chunk] of state.loaded) {
    if (!isFarFrom(center, chunk.key)) continue;
    state.perf.sceneryObjects -= chunk.scenery.length;
    releaseChunk(chunk);
    state.loaded.delete(id);
    state.staleScenery.delete(id);
    state.far.markChunkChanged(chunk.key);
  }
  state.far.follow(center);
  refreshStaleScenery(state, budget - built);
}

export function createWorldChunkStreamer(
  scene: Scene,
  layout: WorldMapLayout,
  cast: ShadowCaster,
  terrainTextureSize: number = TERRAIN_TEXTURE_SIZES.FULL,
  view: WorldViewProfile = WORLD_VIEW_PROFILES.balanced,
): WorldChunkStreamer {
  const context = createStreamerContext(scene, layout, cast, terrainTextureSize);
  const loaded = new Map<string, LoadedChunk>();
  const staleScenery = new Set<string>();
  const far = createWorldFarTerrain(scene, layout, context.material, view, (cx, cz) =>
    loaded.has(chunkId({ cx, cz })),
  );
  const perf: StreamerPerfCounters = {
    sceneryObjects: 0,
    chunkBuildsTotal: 0,
    lastChunkMs: 0,
    maxChunkMs: 0,
    lastColliderMs: 0,
  };
  const state: StreamerState = { context, loaded, staleScenery, far, perf };
  return {
    prime: (x, z) => syncChunksAround(state, x, z, Number.POSITIVE_INFINITY),
    update: (x, z) => syncChunksAround(state, x, z, WORLD_STREAMING.BUILDS_PER_FRAME),
    loadedCount: () => loaded.size,
    farTileCount: far.tileCount,
    perfStats: () => ({
      loadedChunks: loaded.size,
      farTiles: far.tileCount(),
      sceneryObjects: Math.max(0, perf.sceneryObjects),
      chunkBuildsTotal: perf.chunkBuildsTotal,
      lastChunkMs: perf.lastChunkMs,
      maxChunkMs: perf.maxChunkMs,
      lastColliderMs: perf.lastColliderMs,
      lastFarTileMs: far.lastRebuildMs(),
    }),
    useNatureKit: (kit) => {
      context.nature = kit;
      for (const id of loaded.keys()) staleScenery.add(id);
    },
    terrainMaterial: context.material,
    dispose: () => {
      for (const chunk of loaded.values()) releaseChunk(chunk);
      loaded.clear();
      staleScenery.clear();
      perf.sceneryObjects = 0;
      far.dispose();
    },
  };
}
