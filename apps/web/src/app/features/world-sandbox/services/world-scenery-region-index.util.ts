import type { ChunkKey } from './world-hex-chunk.model';
import type { SceneryPlacement } from './world-scenery.model';

const NEAR_REGION_SPAN_CHUNKS = 2;
const FAR_REGION_SPAN_CHUNKS = 3;

export interface StoredChunkScenery {
  readonly key: ChunkKey;
  readonly placements: readonly SceneryPlacement[];
  near: boolean;
  regionKey: string;
  /** Região antiga que segue desenhando o pedaço até a nova ser montada (sem árvore sumindo). */
  leftRegion?: string;
}

export interface ChunkRegionIndexState {
  readonly chunks: Map<string, StoredChunkScenery>;
  readonly regionChunks: Map<string, Set<StoredChunkScenery>>;
  readonly dirty: Set<string>;
  totalObjects: number;
}

/** Região = perto/longe da física + bloco de pedaços; a versão de cada árvore sai da distância. */
export function regionKeyFor(key: ChunkKey, near: boolean): string {
  const span = near ? NEAR_REGION_SPAN_CHUNKS : FAR_REGION_SPAN_CHUNKS;
  return `${near ? 'n' : 'f'}:${Math.floor(key.cx / span)}:${Math.floor(key.cz / span)}`;
}

export function isNearRegionKey(regionKey: string): boolean {
  return regionKey.startsWith('n:');
}

export function addToRegionIndex(
  index: Map<string, Set<StoredChunkScenery>>,
  regionKey: string,
  chunk: StoredChunkScenery,
): void {
  let members = index.get(regionKey);
  if (!members) {
    members = new Set();
    index.set(regionKey, members);
  }
  members.add(chunk);
}

export function removeFromRegionIndex(
  index: Map<string, Set<StoredChunkScenery>>,
  regionKey: string,
  chunk: StoredChunkScenery,
): void {
  const members = index.get(regionKey);
  if (!members) return;
  members.delete(chunk);
  if (members.size === 0) index.delete(regionKey);
}

export function moveStoredChunkRegion(
  index: Map<string, Set<StoredChunkScenery>>,
  dirty: Set<string>,
  chunk: StoredChunkScenery,
  nextRegion: string,
): void {
  if (nextRegion === chunk.regionKey) return;
  const oldRegion = chunk.regionKey;
  if (!chunk.leftRegion) chunk.leftRegion = oldRegion;
  else if (chunk.leftRegion !== oldRegion) removeFromRegionIndex(index, oldRegion, chunk);
  if (chunk.leftRegion === nextRegion) {
    removeFromRegionIndex(index, oldRegion, chunk);
    chunk.leftRegion = undefined;
  }
  chunk.regionKey = nextRegion;
  addToRegionIndex(index, nextRegion, chunk);
  dirty.add(nextRegion);
}

export function dropStoredChunk(state: ChunkRegionIndexState, id: string): void {
  const prev = state.chunks.get(id);
  if (!prev) return;
  state.totalObjects -= prev.placements.length;
  removeFromRegionIndex(state.regionChunks, prev.regionKey, prev);
  state.dirty.add(prev.regionKey);
  if (prev.leftRegion) {
    removeFromRegionIndex(state.regionChunks, prev.leftRegion, prev);
    state.dirty.add(prev.leftRegion);
  }
  state.chunks.delete(id);
}

export function setStoredChunk(
  state: ChunkRegionIndexState,
  id: string,
  key: ChunkKey,
  placements: readonly SceneryPlacement[],
  near: boolean,
): void {
  dropStoredChunk(state, id);
  const nextRegion = regionKeyFor(key, near);
  const stored: StoredChunkScenery = { key, placements, near, regionKey: nextRegion };
  state.chunks.set(id, stored);
  addToRegionIndex(state.regionChunks, nextRegion, stored);
  state.totalObjects += placements.length;
  state.dirty.add(nextRegion);
}
