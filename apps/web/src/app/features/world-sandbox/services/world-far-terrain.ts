import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import type { Material } from '@babylonjs/core/Materials/material';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { WorldMapLayout } from '@covenant/shared';
import { measureWorldPerfSpan } from '../../../core/engine-ports/world-perf.port';
import { type ChunkKey, chunkId, chunksAround } from './world-hex-chunk.model';
import {
  type ChunkCoverage,
  buildFarTerrainTile,
  collectFarTileOpenCells,
  farTileKeyAt,
} from './world-far-terrain.model';
import { type FarTerrainLevel, type WorldViewProfile } from './world-view-profile.model';
import type { WorldGenPool } from './world-gen.pool';
import { TERRAIN_SPLAT_ATTRIBUTES } from './world-terrain-layers';
import type { TerrainSurface } from './world-terrain-surface.model';

const SPLAT_STRIDE = 4;
const FAR_TILE_APPLIES_PER_FRAME = 1;
const FAR_PRIORITY_BASE = 200;

export interface WorldFarTerrain {
  readonly follow: (center: ChunkKey, allowApply?: boolean) => void;
  readonly markChunkChanged: (chunk: ChunkKey) => void;
  readonly tileCount: () => number;
  readonly lastRebuildMs: () => number;
  readonly dispose: () => void;
}

export interface WorldFarTerrainOptions {
  readonly pool?: WorldGenPool;
  readonly maxAppliesPerFrame?: number;
}

interface FarTerrainContext {
  readonly scene: Scene;
  readonly layout: WorldMapLayout;
  readonly material: Material;
  readonly pool: WorldGenPool | null;
}

interface FarTileEntry {
  readonly key: ChunkKey;
  mesh: Mesh | null;
  cancelPending: (() => void) | null;
  revision: number;
}

interface ReadyFarTile {
  readonly id: string;
  readonly revision: number;
  readonly surface: TerrainSurface | null;
}

export function createTerrainMesh(
  scene: Scene,
  name: string,
  surface: TerrainSurface,
  material: Material,
): Mesh {
  const mesh = new Mesh(name, scene);
  mesh.doNotSyncBoundingInfo = true;
  mesh.setVerticesData(VertexBuffer.NormalKind, surface.normals, false, 3);
  for (let group = 0; group < TERRAIN_SPLAT_ATTRIBUTES.length; group += 1) {
    const attribute = TERRAIN_SPLAT_ATTRIBUTES[group];
    const data = surface.splat[group];
    if (attribute && data) mesh.setVerticesData(attribute.name, data, false, SPLAT_STRIDE);
  }
  mesh.setIndices(surface.indices, null, false, true);
  if (surface.bounds && mesh.geometry) {
    const { min, max } = surface.bounds;
    mesh.geometry.useBoundingInfoFromGeometry = true;
    (mesh.geometry as unknown as { _boundingInfo: BoundingInfo })._boundingInfo = new BoundingInfo(
      new Vector3(min[0], min[1], min[2]),
      new Vector3(max[0], max[1], max[2]),
    );
  }
  mesh.setVerticesData(VertexBuffer.PositionKind, surface.positions, false, 3);
  if (!surface.bounds) mesh.refreshBoundingInfo();
  mesh.material = material;
  mesh.receiveShadows = false;
  mesh.isPickable = false;
  mesh.cullingStrategy = AbstractMesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
  mesh.freezeWorldMatrix();
  return mesh;
}

class FarTerrainRing {
  private readonly tiles = new Map<string, FarTileEntry>();
  private readonly dirty = new Set<string>();
  private readonly ready: ReadyFarTile[] = [];
  private center: ChunkKey | null = null;

  constructor(
    private readonly context: FarTerrainContext,
    private readonly level: FarTerrainLevel,
    private readonly covered: ChunkCoverage,
    private readonly onTileChanged: (chunk: ChunkKey) => void,
    private readonly ringOrder: number,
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
    let active = 0;
    for (const tile of this.tiles.values()) if (tile.mesh) active += 1;
    return active;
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
      tile.cancelPending?.();
      tile.mesh?.dispose();
      this.tiles.delete(id);
      this.dirty.delete(id);
      this.notify(tile.key);
    }
    for (const [id, key] of wanted) {
      if (this.tiles.has(id)) continue;
      this.tiles.set(id, { key, mesh: null, cancelPending: null, revision: 0 });
      this.dirty.add(id);
      this.notify(key);
    }
  }

  step(budget: number): { readonly applied: number; readonly durationMs: number } {
    if (this.context.pool?.isActive()) {
      this.dispatchDirtyAsync(this.context.pool);
      return this.applyReady(budget);
    }
    return this.rebuildDirtySync(budget);
  }

  dispose(): void {
    for (const tile of this.tiles.values()) {
      tile.cancelPending?.();
      tile.mesh?.dispose();
    }
    this.tiles.clear();
    this.dirty.clear();
    this.ready.length = 0;
  }

  private dispatchDirtyAsync(pool: WorldGenPool): void {
    if (this.dirty.size === 0) return;
    const center = this.center ?? { cx: 0, cz: 0 };
    for (const id of this.dirty) {
      const tile = this.tiles.get(id);
      if (!tile) continue;
      tile.cancelPending?.();
      tile.revision += 1;
      const rev = tile.revision;
      const mask = collectFarTileOpenCells(this.level, tile.key, this.covered);
      if (mask.openCount === 0) {
        tile.cancelPending = null;
        this.ready.push({ id, revision: rev, surface: null });
        continue;
      }
      const dist = Math.hypot(tile.key.cx - center.cx, tile.key.cz - center.cz);
      const priority = FAR_PRIORITY_BASE + this.ringOrder * 50 + dist;
      tile.cancelPending = pool.enqueueFarTile(
        this.context.layout.mapId,
        this.level,
        tile.key,
        mask,
        priority,
        (result) => {
          const current = this.tiles.get(id);
          if (current?.revision !== rev) return;
          current.cancelPending = null;
          this.ready.push({ id, revision: rev, surface: result.surface });
        },
      );
    }
    this.dirty.clear();
  }

  private applyReady(budget: number): { readonly applied: number; readonly durationMs: number } {
    if (this.ready.length === 0 || budget <= 0) return { applied: 0, durationMs: 0 };
    let applied = 0;
    const { durationMs } = measureWorldPerfSpan('world:far-tile-build', () => {
      while (applied < budget && this.ready.length > 0) {
        const next = this.ready.shift();
        if (!next) break;
        const tile = this.tiles.get(next.id);
        if (tile?.revision !== next.revision) continue;
        this.swapTileMesh(tile, next.id, next.surface);
        applied += 1;
      }
    });
    return { applied, durationMs };
  }

  private rebuildDirtySync(budget: number): {
    readonly applied: number;
    readonly durationMs: number;
  } {
    if (this.dirty.size === 0 || budget <= 0) return { applied: 0, durationMs: 0 };
    let applied = 0;
    const { durationMs } = measureWorldPerfSpan('world:far-tile-build', () => {
      for (const id of this.dirty) {
        if (applied >= budget) break;
        this.dirty.delete(id);
        const tile = this.tiles.get(id);
        if (!tile) continue;
        const surface = buildFarTerrainTile(
          this.context.layout,
          this.level,
          tile.key,
          this.covered,
        );
        this.swapTileMesh(tile, id, surface);
        applied += 1;
      }
    });
    return { applied, durationMs };
  }

  private swapTileMesh(tile: FarTileEntry, id: string, surface: TerrainSurface | null): void {
    const previous = tile.mesh;
    tile.mesh = surface
      ? createTerrainMesh(
          this.context.scene,
          `world-far-${this.level.tileChunks}-${id}`,
          surface,
          this.context.material,
        )
      : null;
    previous?.dispose();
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
  options: WorldFarTerrainOptions = {},
): WorldFarTerrain {
  const pool = options.pool ?? null;
  const context: FarTerrainContext = { scene, layout, material, pool };
  const maxAppliesPerFrame =
    options.maxAppliesPerFrame ?? (pool ? FAR_TILE_APPLIES_PER_FRAME : Number.POSITIVE_INFINITY);
  const rings: FarTerrainRing[] = [];
  profile.levels.forEach((level, index) => {
    const inner = rings[index - 1];
    const ring = new FarTerrainRing(
      context,
      level,
      inner ? inner.covers : nearCovers,
      (chunk) => rings[index + 1]?.markChunkChanged(chunk),
      index,
    );
    rings.push(ring);
  });
  let lastRebuildDurationMs = 0;
  return {
    follow: (center, allowApply = true) => {
      for (const ring of rings) ring.follow(center);
      let remaining = allowApply ? maxAppliesPerFrame : 0;
      let rebuiltMs = 0;
      for (const ring of rings) {
        const res = ring.step(remaining);
        remaining = Math.max(0, remaining - res.applied);
        rebuiltMs += res.durationMs;
      }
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
