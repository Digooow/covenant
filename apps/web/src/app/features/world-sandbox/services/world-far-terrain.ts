import type { Material } from '@babylonjs/core/Materials/material';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { WorldMapLayout } from '@covenant/shared';
import { measureWorldPerfSpan } from '../../../core/engine-ports/world-perf.port';
import { type ChunkKey, chunkId, chunksAround } from './world-hex-chunk.model';
import {
  type ChunkCoverage,
  type FarTerrainLevel,
  type WorldViewProfile,
  buildFarTerrainTile,
  farTileKeyAt,
} from './world-far-terrain.model';
import { TERRAIN_SPLAT_ATTRIBUTES } from './world-terrain-layers';
import type { TerrainSurface } from './world-terrain-surface.model';

const SPLAT_STRIDE = 4;

export interface WorldFarTerrain {
  readonly follow: (center: ChunkKey) => void;
  readonly markChunkChanged: (chunk: ChunkKey) => void;
  readonly tileCount: () => number;
  readonly lastRebuildMs: () => number;
  readonly dispose: () => void;
}

interface FarTerrainContext {
  readonly scene: Scene;
  readonly layout: WorldMapLayout;
  readonly material: Material;
}

export function createTerrainMesh(
  scene: Scene,
  name: string,
  surface: TerrainSurface,
  material: Material,
): Mesh {
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = surface.positions;
  data.normals = surface.normals;
  data.indices = surface.indices;
  data.applyToMesh(mesh);
  TERRAIN_SPLAT_ATTRIBUTES.forEach((attribute, group) => {
    mesh.setVerticesData(attribute.name, surface.splat[group] ?? [], false, SPLAT_STRIDE);
  });
  mesh.material = material;
  mesh.receiveShadows = false;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  mesh.doNotSyncBoundingInfo = true;
  return mesh;
}

class FarTerrainRing {
  private readonly tiles = new Map<string, { key: ChunkKey; mesh: Mesh | null }>();
  private readonly dirty = new Set<string>();
  private center: ChunkKey | null = null;

  constructor(
    private readonly context: FarTerrainContext,
    private readonly level: FarTerrainLevel,
    private readonly covered: ChunkCoverage,
    private readonly onTileChanged: (chunk: ChunkKey) => void,
  ) {}

  readonly covers: ChunkCoverage = (cx, cz) => {
    if (!this.center) return false;
    const tile = farTileKeyAt(this.level, { cx, cz });
    const radius = this.level.radiusTiles;
    return (
      Math.abs(tile.cx - this.center.cx) <= radius && Math.abs(tile.cz - this.center.cz) <= radius
    );
  };

  count(): number {
    return [...this.tiles.values()].filter((tile) => tile.mesh).length;
  }

  markChunkChanged(chunk: ChunkKey): void {
    const id = chunkId(farTileKeyAt(this.level, chunk));
    if (this.tiles.has(id)) this.dirty.add(id);
  }

  follow(chunk: ChunkKey): void {
    const next = farTileKeyAt(this.level, chunk);
    if (this.center && chunkId(this.center) === chunkId(next)) return;
    this.center = next;
    const wanted = new Map(
      chunksAround(next, this.level.radiusTiles).map((key) => [chunkId(key), key]),
    );
    for (const [id, tile] of this.tiles) {
      if (wanted.has(id)) continue;
      tile.mesh?.dispose();
      this.tiles.delete(id);
      this.dirty.delete(id);
      this.notify(tile.key);
    }
    for (const [id, key] of wanted) {
      if (this.tiles.has(id)) continue;
      this.tiles.set(id, { key, mesh: null });
      this.dirty.add(id);
      this.notify(key);
    }
  }

  rebuildDirty(): number {
    if (this.dirty.size === 0) return 0;
    const { durationMs } = measureWorldPerfSpan('world:far-tile-build', () => {
      for (const id of this.dirty) {
        const tile = this.tiles.get(id);
        if (!tile) continue;
        tile.mesh?.dispose();
        const surface = buildFarTerrainTile(
          this.context.layout,
          this.level,
          tile.key,
          this.covered,
        );
        tile.mesh = surface
          ? createTerrainMesh(
              this.context.scene,
              `world-far-${this.level.tileChunks}-${id}`,
              surface,
              this.context.material,
            )
          : null;
      }
      this.dirty.clear();
    });
    return durationMs;
  }

  dispose(): void {
    for (const tile of this.tiles.values()) tile.mesh?.dispose();
    this.tiles.clear();
    this.dirty.clear();
  }

  private notify(tile: ChunkKey): void {
    const span = this.level.tileChunks;
    this.onTileChanged({ cx: tile.cx * span, cz: tile.cz * span });
  }
}

export function createWorldFarTerrain(
  scene: Scene,
  layout: WorldMapLayout,
  material: Material,
  profile: WorldViewProfile,
  nearCovers: ChunkCoverage,
): WorldFarTerrain {
  const context: FarTerrainContext = { scene, layout, material };
  const rings: FarTerrainRing[] = [];
  profile.levels.forEach((level, index) => {
    const inner = rings[index - 1];
    const ring = new FarTerrainRing(context, level, inner ? inner.covers : nearCovers, (chunk) =>
      rings[index + 1]?.markChunkChanged(chunk),
    );
    rings.push(ring);
  });
  let lastRebuildDurationMs = 0;
  return {
    follow: (center) => {
      for (const ring of rings) ring.follow(center);
      let rebuiltMs = 0;
      for (const ring of rings) rebuiltMs += ring.rebuildDirty();
      if (rebuiltMs > 0) lastRebuildDurationMs = rebuiltMs;
    },
    markChunkChanged: (chunk) => rings[0]?.markChunkChanged(chunk),
    tileCount: () => rings.reduce((total, ring) => total + ring.count(), 0),
    lastRebuildMs: () => lastRebuildDurationMs,
    dispose: () => {
      for (const ring of rings) ring.dispose();
    },
  };
}
