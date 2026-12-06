import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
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
import {
  type ChunkKey,
  buildChunkCollider,
  buildChunkSurface,
  chunkId,
  chunkKeyAt,
  chunksAround,
} from './world-hex-chunk.model';
import { buildSpawnPlaza } from './world-plaza.view';
import { generateChunkScenery } from './world-scenery.model';
import {
  type SceneryTemplates,
  createSceneryTemplates,
  placeChunkScenery,
} from './world-scenery.view';
import { WORLD_STATIC_BODY, createChunkMaterial } from './world-terrain.mesh';

export const WORLD_STREAMING = {
  VIEW_RADIUS_CHUNKS: 2,
  UNLOAD_MARGIN_CHUNKS: 1,
  BUILDS_PER_FRAME: 2,
} as const;

export interface WorldChunkStreamer {
  readonly prime: (x: number, z: number) => void;
  readonly update: (x: number, z: number) => void;
  readonly loadedCount: () => number;
  readonly dispose: () => void;
}

interface StreamerContext {
  readonly scene: Scene;
  readonly layout: WorldMapLayout;
  readonly material: StandardMaterial;
  readonly templates: SceneryTemplates;
  readonly spawn: WorldVector3;
  readonly spawnKey: ChunkKey;
}

function createSurfaceMesh(context: StreamerContext, key: ChunkKey): Mesh {
  const surface = buildChunkSurface(context.layout, key);
  const mesh = new Mesh(`world-chunk-${chunkId(key)}`, context.scene);
  const data = new VertexData();
  data.positions = surface.positions;
  data.indices = surface.indices;
  data.colors = surface.colors;
  const normals: number[] = [];
  VertexData.ComputeNormals(surface.positions, surface.indices, normals);
  data.normals = normals;
  data.applyToMesh(mesh);
  mesh.material = context.material;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  return mesh;
}

function createColliderMesh(context: StreamerContext, key: ChunkKey): Mesh {
  const collider = buildChunkCollider(context.layout, key);
  const mesh = new Mesh(`world-chunk-collider-${chunkId(key)}`, context.scene);
  const data = new VertexData();
  data.positions = collider.positions;
  data.indices = collider.indices;
  data.applyToMesh(mesh);
  mesh.isVisible = false;
  mesh.isPickable = false;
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

function buildChunk(context: StreamerContext, key: ChunkKey): IDisposable[] {
  const surface = createSurfaceMesh(context, key);
  const colliderMesh = createColliderMesh(context, key);
  const collider = new PhysicsAggregate(
    colliderMesh,
    PhysicsShapeType.MESH,
    WORLD_STATIC_BODY,
    context.scene,
  );
  const scenery = placeChunkScenery(
    context.scene,
    context.templates,
    generateChunkScenery(context.layout, key),
    `world-${chunkId(key)}`,
  );
  const plazaOrigin = plazaOriginFor(context, key);
  const plaza = plazaOrigin ? buildSpawnPlaza(context.scene, plazaOrigin) : [];
  return [...plaza, ...scenery, collider, colliderMesh, surface];
}

function isFarFrom(center: ChunkKey, key: ChunkKey): boolean {
  const limit = WORLD_STREAMING.VIEW_RADIUS_CHUNKS + WORLD_STREAMING.UNLOAD_MARGIN_CHUNKS;
  return Math.max(Math.abs(key.cx - center.cx), Math.abs(key.cz - center.cz)) > limit;
}

export function createWorldChunkStreamer(scene: Scene, layout: WorldMapLayout): WorldChunkStreamer {
  const spawn = worldSpawnPosition(layout);
  const context: StreamerContext = {
    scene,
    layout,
    material: createChunkMaterial(scene),
    templates: createSceneryTemplates(scene),
    spawn,
    spawnKey: chunkKeyAt(layout, spawn.x, spawn.z),
  };
  const loaded = new Map<string, { readonly key: ChunkKey; readonly parts: IDisposable[] }>();

  const sync = (x: number, z: number, budget: number) => {
    const center = chunkKeyAt(layout, x, z);
    let built = 0;
    for (const key of chunksAround(center, WORLD_STREAMING.VIEW_RADIUS_CHUNKS)) {
      if (built >= budget) break;
      const id = chunkId(key);
      if (loaded.has(id)) continue;
      loaded.set(id, { key, parts: buildChunk(context, key) });
      built += 1;
    }
    for (const [id, chunk] of loaded) {
      if (!isFarFrom(center, chunk.key)) continue;
      for (const part of chunk.parts) part.dispose();
      loaded.delete(id);
    }
  };

  return {
    prime: (x, z) => sync(x, z, Number.POSITIVE_INFINITY),
    update: (x, z) => sync(x, z, WORLD_STREAMING.BUILDS_PER_FRAME),
    loadedCount: () => loaded.size,
    dispose: () => {
      for (const chunk of loaded.values()) for (const part of chunk.parts) part.dispose();
      loaded.clear();
    },
  };
}
