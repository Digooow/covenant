import { type SolidCircleObstacle, resolveSegmentAgainstCircles } from '@covenant/shared';
import type { SolidCollider } from './world-scenery-footprint.model';
import { sampleChunkHeightField } from './world-terrain-heightfield.model';
import type { ChunkHeightField } from './world-terrain-surface.model';

/** `[x, y, z, radiusM, heightM]` por colisor sólido (transferível sem objetos JS). */
export const SOLID_COLLIDER_STRIDE = 5;

export interface SpatialSegmentQuery {
  readonly fromX: number;
  readonly fromY: number;
  readonly fromZ: number;
  readonly toX: number;
  readonly toY: number;
  readonly toZ: number;
  readonly radiusM: number;
}

export interface SpatialQueryResult {
  readonly groundY: number | null;
  readonly resolvedX: number;
  readonly resolvedY: number;
  readonly resolvedZ: number;
  readonly blocked: boolean;
}

export type PhysicsWorkerRequest =
  | {
      readonly kind: 'upsertChunk';
      readonly id: string;
      readonly heightField: ChunkHeightField;
      readonly colliders: Float32Array;
    }
  | { readonly kind: 'removeChunk'; readonly id: string }
  | {
      readonly kind: 'queryBatch';
      readonly jobId: number;
      readonly queries: readonly SpatialSegmentQuery[];
    };

export type PhysicsWorkerResponse =
  | {
      readonly kind: 'queryResult';
      readonly jobId: number;
      readonly results: readonly SpatialQueryResult[];
      readonly durationMs: number;
    }
  | {
      readonly kind: 'error';
      readonly jobId?: number;
      readonly durationMs: number;
      readonly message: string;
    };

export interface StoredPhysicsChunk {
  readonly heightField: ChunkHeightField;
  readonly colliders: Float32Array;
}

export function packSolidColliders(colliders: readonly SolidCollider[]): Float32Array {
  const out = new Float32Array(colliders.length * SOLID_COLLIDER_STRIDE);
  for (let i = 0; i < colliders.length; i += 1) {
    const c = colliders[i];
    if (!c) continue;
    const base = i * SOLID_COLLIDER_STRIDE;
    out[base] = c.x;
    out[base + 1] = c.y;
    out[base + 2] = c.z;
    out[base + 3] = c.radiusM;
    out[base + 4] = c.heightM;
  }
  return out;
}

function sampleHeightAcrossChunks(
  chunks: ReadonlyMap<string, StoredPhysicsChunk>,
  x: number,
  z: number,
): number | null {
  for (const chunk of chunks.values()) {
    const h = sampleChunkHeightField(chunk.heightField, x, z);
    if (h !== null) return h;
  }
  return null;
}

function collectNearbyObstacles(
  chunks: ReadonlyMap<string, StoredPhysicsChunk>,
  query: SpatialSegmentQuery,
): SolidCircleObstacle[] {
  const minX = Math.min(query.fromX, query.toX) - query.radiusM - 2;
  const maxX = Math.max(query.fromX, query.toX) + query.radiusM + 2;
  const minZ = Math.min(query.fromZ, query.toZ) - query.radiusM - 2;
  const maxZ = Math.max(query.fromZ, query.toZ) + query.radiusM + 2;
  const out: SolidCircleObstacle[] = [];
  for (const chunk of chunks.values()) {
    const arr = chunk.colliders;
    for (let i = 0; i < arr.length; i += SOLID_COLLIDER_STRIDE) {
      const x = arr[i] ?? 0;
      const z = arr[i + 2] ?? 0;
      const r = arr[i + 3] ?? 0;
      if (x + r < minX || x - r > maxX || z + r < minZ || z - r > maxZ) continue;
      out.push({ x, z, radiusM: r });
    }
  }
  return out;
}

/**
 * Executa um lote de consultas espaciais (altura bilinear + colisão de segmento contra cilindros)
 * sobre o índice espacial fora da thread principal.
 */
export function executeSpatialQueries(
  chunks: ReadonlyMap<string, StoredPhysicsChunk>,
  queries: readonly SpatialSegmentQuery[],
): SpatialQueryResult[] {
  const results: SpatialQueryResult[] = [];
  for (const q of queries) {
    const obstacles = collectNearbyObstacles(chunks, q);
    const resolved = resolveSegmentAgainstCircles(
      null,
      { x: q.fromX, y: q.fromY, z: q.fromZ },
      { x: q.toX, y: q.toY, z: q.toZ },
      q.radiusM,
      obstacles,
    );
    results.push({
      groundY: sampleHeightAcrossChunks(chunks, resolved.position.x, resolved.position.z),
      resolvedX: resolved.position.x,
      resolvedY: resolved.position.y,
      resolvedZ: resolved.position.z,
      blocked: resolved.blocked,
    });
  }
  return results;
}
