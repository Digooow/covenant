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

export interface WorldChunkStreamer {
  readonly prime: (x: number, z: number) => void;
  readonly update: (x: number, z: number) => void;
  readonly loadedCount: () => number;
  readonly farTileCount: () => number;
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

function buildChunk(context: StreamerContext, key: ChunkKey): LoadedChunk {
  const surface = createSurfaceMesh(context, key);
  const collider = new PhysicsAggregate(
    surface,
    PhysicsShapeType.MESH,
    WORLD_STATIC_BODY,
    context.scene,
  );
  const plazaOrigin = plazaOriginFor(context, key);
  const plaza = plazaOrigin ? buildSpawnPlaza(context.scene, plazaOrigin, context.cast) : [];
  return { key, ground: [...plaza, collider, surface], scenery: buildChunkScenery(context, key) };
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

  const releaseAll = () => {
    for (const chunk of loaded.values()) releaseChunk(chunk);
    loaded.clear();
    staleScenery.clear();
    far.dispose();
  };

  const refreshScenery = (budget: number) => {
    let refreshed = 0;
    for (const id of staleScenery) {
      if (refreshed >= budget) break;
      staleScenery.delete(id);
      const chunk = loaded.get(id);
      if (!chunk) continue;
      for (const part of chunk.scenery) part.dispose();
      chunk.scenery = buildChunkScenery(context, chunk.key);
      refreshed += 1;
    }
  };

  const sync = (x: number, z: number, budget: number) => {
    const center = chunkKeyAt(layout, x, z);
    let built = 0;
    for (const key of chunksAround(center, WORLD_STREAMING.VIEW_RADIUS_CHUNKS)) {
      if (built >= budget) break;
      const id = chunkId(key);
      if (loaded.has(id)) continue;
      loaded.set(id, buildChunk(context, key));
      far.markChunkChanged(key);
      built += 1;
    }
    for (const [id, chunk] of loaded) {
      if (!isFarFrom(center, chunk.key)) continue;
      releaseChunk(chunk);
      loaded.delete(id);
      staleScenery.delete(id);
      far.markChunkChanged(chunk.key);
    }
    far.follow(center);
    refreshScenery(budget - built);
  };

  return {
    prime: (x, z) => sync(x, z, Number.POSITIVE_INFINITY),
    update: (x, z) => sync(x, z, WORLD_STREAMING.BUILDS_PER_FRAME),
    loadedCount: () => loaded.size,
    farTileCount: far.tileCount,
    useNatureKit: (kit) => {
      context.nature = kit;
      for (const id of loaded.keys()) staleScenery.add(id);
    },
    terrainMaterial: context.material,
    dispose: releaseAll,
  };
}
