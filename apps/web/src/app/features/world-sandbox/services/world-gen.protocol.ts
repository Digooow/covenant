import type { HardwareTier, WorldMapId } from '@covenant/shared';
import type { FarImpostorBatch } from './world-far-terrain.model';
import type { FarTerrainLevel } from './world-view-profile.model';
import type { TileKey, TileScatter } from './world-grass-scatter.model';
import type { ChunkKey } from './world-hex-chunk.model';
import type { SceneryPlacement } from './world-scenery.model';
import { type PackedScenery, pushPackedSceneryBuffers } from './world-scenery-pack.model';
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
      readonly scenery?: readonly SceneryPlacement[];
      readonly packedScenery?: PackedScenery;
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
    }
  | {
      /** O worker capturou uma exceção: o job falhou, mas o worker continua vivo. */
      readonly id: number;
      readonly kind: 'error';
      readonly durationMs: number;
      readonly message: string;
    };

export interface WorldGenChunkResult {
  readonly surface: TerrainSurface;
  readonly heightField: ChunkHeightField;
  readonly scenery?: readonly SceneryPlacement[];
  readonly packedScenery?: PackedScenery;
  readonly durationMs: number;
}

export interface WorldGenFarTileResult {
  readonly surface: TerrainSurface | null;
  readonly impostors?: FarImpostorBatch | null;
  readonly durationMs: number;
}

export interface WorldGenGrassTileResult {
  readonly scatter: TileScatter;
  readonly durationMs: number;
}

/** Chamado uma única vez quando o job falha de vez (erro no gerador ou workers esgotados). */
export type WorldGenFailureHandler = (reason: string) => void;

export interface WorldGenWorkerStat {
  readonly id: string;
  readonly busyMs: number;
}

export type WorldGenWorkerFactory = () => Worker | null;

export interface WorldGenPool {
  readonly isActive: () => boolean;
  readonly workerCount?: () => number;
  readonly workerStats: () => readonly WorldGenWorkerStat[];
  /** Jobs esperando um worker livre (os cancelados saem da fila na hora). */
  readonly queuedJobs: () => number;
  /** Limita dinamicamente quantos workers ficam ativos ao mesmo tempo (econômico vs burst). */
  readonly setMaxActiveWorkers?: (limit: number) => void;
  readonly enqueueChunk: (
    mapId: WorldMapId,
    key: ChunkKey,
    priority: number,
    onDone: (result: WorldGenChunkResult) => void,
    onFailure?: WorldGenFailureHandler,
  ) => () => void;
  readonly enqueueFarTile: (
    mapId: WorldMapId,
    level: FarTerrainLevel,
    tile: ChunkKey,
    mask: { readonly openMask: Uint8Array; readonly openCount: number },
    priority: number,
    onDone: (result: WorldGenFarTileResult) => void,
    onFailure?: WorldGenFailureHandler,
  ) => () => void;
  readonly enqueueGrassTile: (
    mapId: WorldMapId,
    tile: TileKey,
    tier: HardwareTier,
    ring: GrassRingName,
    priority: number,
    onDone: (result: WorldGenGrassTileResult) => void,
    onFailure?: WorldGenFailureHandler,
  ) => () => void;
  readonly dispose: () => void;
}

/** Converte uma exceção do gerador na resposta de erro tipada que o pool entende. */
export function buildWorldGenErrorResponse(
  request: WorldGenRequest,
  error: unknown,
  startedAt: number,
): WorldGenResponse {
  let message = '';
  if (error instanceof Error) message = error.message;
  else if (typeof error === 'string') message = error;
  return {
    id: request.id,
    kind: 'error',
    durationMs: performance.now() - startedAt,
    message: message || 'erro desconhecido',
  };
}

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
    if (response.packedScenery) pushPackedSceneryBuffers(response.packedScenery, seen);
  } else if (response.kind === 'farTile') {
    if (response.surface) pushSurfaceBuffers(response.surface, seen);
    if (response.impostors) {
      seen.add(response.impostors.matrices.buffer as ArrayBuffer);
      seen.add(response.impostors.meta.buffer as ArrayBuffer);
      seen.add(response.impostors.chunks.buffer as ArrayBuffer);
    }
  } else if (response.kind === 'grassTile') {
    for (const batch of Object.values(response.scatter)) {
      seen.add(batch.transforms.buffer as ArrayBuffer);
      seen.add(batch.tints.buffer as ArrayBuffer);
    }
  }
  return Array.from(seen);
}
