import type { HardwareTier, WorldMapId } from '@covenant/shared';
import type { FarImpostorBatch } from './world-far-terrain.model';
import type { FarTerrainLevel } from './world-view-profile.model';
import type { TileKey, TileScatter } from './world-grass-scatter.model';
import type { ChunkKey } from './world-hex-chunk.model';
import type { SceneryPlacement } from './world-scenery.model';
import type { ChunkHeightField, TerrainSurface } from './world-terrain-surface.model';

export type GrassRingName = 'close' | 'near' | 'far' | 'horizon';

export type WorldGenRequest =
  | {
      readonly id: number;
      readonly kind: 'chunk';
      readonly mapId: WorldMapId;
      readonly key: ChunkKey;
    }
  | {
      readonly id: number;
      readonly kind: 'farTile';
      readonly mapId: WorldMapId;
      readonly level: FarTerrainLevel;
      readonly tile: ChunkKey;
      readonly openMask: Uint8Array;
      readonly openCount: number;
    }
  | {
      readonly id: number;
      readonly kind: 'grassTile';
      readonly mapId: WorldMapId;
      readonly tile: TileKey;
      readonly tier: HardwareTier;
      readonly ring: GrassRingName;
    };

export type WorldGenResponse =
  | {
      readonly id: number;
      readonly kind: 'chunk';
      readonly durationMs: number;
      readonly surface: TerrainSurface;
      readonly heightField: ChunkHeightField;
      readonly scenery: readonly SceneryPlacement[];
    }
  | {
      readonly id: number;
      readonly kind: 'farTile';
      readonly durationMs: number;
      readonly surface: TerrainSurface | null;
      readonly impostors?: FarImpostorBatch | null;
    }
  | {
      readonly id: number;
      readonly kind: 'grassTile';
      readonly durationMs: number;
      readonly scatter: TileScatter;
    };

function pushSurfaceBuffers(surface: TerrainSurface, seen: Set<ArrayBuffer>): void {
  seen.add(surface.positions.buffer as ArrayBuffer);
  seen.add(surface.normals.buffer as ArrayBuffer);
  seen.add(surface.indices.buffer as ArrayBuffer);
  for (const channel of surface.splat) {
    seen.add(channel.buffer as ArrayBuffer);
  }
}

export function collectTransferableBuffers(response: WorldGenResponse): ArrayBuffer[] {
  const seen = new Set<ArrayBuffer>();
  if (response.kind === 'chunk') {
    pushSurfaceBuffers(response.surface, seen);
    seen.add(response.heightField.heights.buffer as ArrayBuffer);
  } else if (response.kind === 'farTile') {
    if (response.surface) pushSurfaceBuffers(response.surface, seen);
    if (response.impostors) {
      seen.add(response.impostors.matrices.buffer as ArrayBuffer);
      seen.add(response.impostors.meta.buffer as ArrayBuffer);
    }
  } else {
    for (const batch of Object.values(response.scatter)) {
      seen.add(batch.matrices.buffer as ArrayBuffer);
      seen.add(batch.tints.buffer as ArrayBuffer);
    }
  }
  return Array.from(seen);
}
