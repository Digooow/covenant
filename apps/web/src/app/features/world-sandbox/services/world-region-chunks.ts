import type { StreamerState } from './world-chunk-streamer.model';
import { chunkId } from './world-hex-chunk.model';

/**
 * Uma árvore da região fixa foi cortada ou voltou: o pedaço já montado refaz só as plantas e os
 * colisores, sem gerar o chão de novo.
 */
export function followFixedRegion(state: StreamerState): void {
  const region = state.context.fixedRegion;
  region?.onChunkChanged((key) => {
    const id = chunkId(key);
    const chunk = state.loaded.get(id);
    if (!chunk) return;
    chunk.packed = region.edit(key, chunk.packed);
    chunk.solidPlacements = undefined;
    chunk.hasSceneryColliders = false;
    state.batcher.setChunk(id, key, chunk.packed, chunk.nearActive);
    state.idleCenter = null;
    state.nearSync = undefined;
  });
}
