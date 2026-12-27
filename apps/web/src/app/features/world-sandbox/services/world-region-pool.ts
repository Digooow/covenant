import type { FarImpostorBatch } from './world-far-terrain.model';
import type { WorldGenPool } from './world-gen.pool';
import type { ChunkKey } from './world-hex-chunk.model';

const MATRIX_FLOATS = 16;
const VEC4_FLOATS = 4;

/** Tira os cartazes dos pedaços que `isFixed` cobre: ali quem aparece de longe é a lista fixa. */
export function withoutFixedChunks(
  batch: FarImpostorBatch | null | undefined,
  isFixed: (chunk: ChunkKey) => boolean,
): FarImpostorBatch | null | undefined {
  if (!batch) return batch;
  const kept: number[] = [];
  for (let index = 0; index < batch.count; index += 1) {
    const at = index * VEC4_FLOATS;
    const chunk = { cx: batch.chunks[at] ?? 0, cz: batch.chunks[at + 1] ?? 0 };
    if (!isFixed(chunk)) kept.push(index);
  }
  if (kept.length === batch.count) return batch;
  if (kept.length === 0) return null;
  const pick = (source: Float32Array, stride: number): Float32Array => {
    const out = new Float32Array(kept.length * stride);
    for (const [to, from] of kept.entries()) {
      out.set(source.subarray(from * stride, (from + 1) * stride), to * stride);
    }
    return out;
  };
  return {
    ...batch,
    matrices: pick(batch.matrices, MATRIX_FLOATS),
    meta: pick(batch.meta, VEC4_FLOATS),
    chunks: pick(batch.chunks, VEC4_FLOATS),
    count: kept.length,
  };
}

/** O mesmo pool do gerador, com os cartazes da região fixa filtrados na entrega. */
export function withFixedRegionPool(
  pool: WorldGenPool,
  isFixed: (chunk: ChunkKey) => boolean,
): WorldGenPool {
  return {
    ...pool,
    enqueueFarTile: (mapId, level, tile, mask, priority, onDone, onFailure) =>
      pool.enqueueFarTile(
        mapId,
        level,
        tile,
        mask,
        priority,
        (result) => onDone({ ...result, impostors: withoutFixedChunks(result.impostors, isFixed) }),
        onFailure,
      ),
  };
}
