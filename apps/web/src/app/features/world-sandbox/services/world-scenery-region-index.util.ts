import type { ChunkKey } from './world-hex-chunk.model';
import { type FocusPoint, placementDistanceM } from './world-scenery-focus';
import { treeRoll } from './world-scenery-detail.model';
import type { SceneryKind, SceneryPlacement } from './world-scenery.model';
import {
  type PackedScenery,
  extractPackedPlacements,
  isPackedScenery,
  packScenery,
} from './world-scenery-pack.model';
import { TRUNK_OBSTACLE } from './world-scenery-trunks.util';

/**
 * Só o miúdo do chão sai longe, medido no chão: pedrinhas e folhas secas além de ~120 m, capim
 * baixo e flores (já como cartaz) além de ~200 m. Samambaias e arbustos ficam sempre (regra do
 * Rodrigo, 2026-12-22: nada de corte por distância; voando ele via o cenário sumir a 172 m).
 */
const UNDERSTORY_CULL_BAND_M = 16;
const UNDERSTORY_CULL_M: Readonly<Partial<Record<SceneryKind, number>>> = {
  pebbles: 120,
  litter: 120,
  grass: 200,
  flowers: 200,
};

/** Até onde (m, no chão) um tipo é desenhado; infinito para o que nunca some. */
export function understoryReachM(kind: SceneryKind): number {
  return UNDERSTORY_CULL_M[kind] ?? Number.POSITIVE_INFINITY;
}

const TRUNK_CACHE = new WeakMap<PackedScenery, readonly SceneryPlacement[]>();

export function isCulledMicroProp(focus: FocusPoint | null, placement: SceneryPlacement): boolean {
  if (!focus) return false;
  const cullM = UNDERSTORY_CULL_M[placement.kind];
  if (cullM === undefined) return false;
  return (
    placementDistanceM(focus, placement) >
    cullM + treeRoll(placement.x, placement.z) * UNDERSTORY_CULL_BAND_M
  );
}

export function trunksOfPacked(packed: PackedScenery): readonly SceneryPlacement[] {
  const cached = TRUNK_CACHE.get(packed);
  if (cached) return cached;
  const trunks = extractPackedPlacements(packed, (kind) => TRUNK_OBSTACLE[kind] !== undefined);
  TRUNK_CACHE.set(packed, trunks);
  return trunks;
}

const NEAR_REGION_SPAN_CHUNKS = 2;
const FAR_REGION_SPAN_CHUNKS = 2;

export interface StoredChunkScenery {
  readonly key: ChunkKey;
  readonly packed: PackedScenery;
  near: boolean;
  regionKey: string;
  /** Região antiga que segue desenhando o pedaço até a nova ser montada (sem árvore sumindo). */
  leftRegion?: string;
  /** Já está na tela (a região dele foi montada): o cartaz do horizonte desse pedaço some. */
  drawn?: boolean;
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

const REGION_CHUNK_ESTIMATE_X = 69;
const REGION_CHUNK_ESTIMATE_Z = 60;

/** Escolhe a região suja mais próxima do foco (respeitando `filter` quando informado). */
export function pickClosestRegionKey(
  source: ReadonlySet<string>,
  focus: { readonly x: number; readonly z: number } | null,
  filter?: (key: string) => boolean,
): string | null {
  let bestKey: string | null = null;
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (const key of source) {
    if (filter && !filter(key)) continue;
    if (!focus) return key;
    const parts = key.split(':');
    const span = parts[0] === 'n' ? NEAR_REGION_SPAN_CHUNKS : FAR_REGION_SPAN_CHUNKS;
    const cx = (Number(parts[1]) + 0.5) * span * REGION_CHUNK_ESTIMATE_X;
    const cz = (Number(parts[2]) + 0.5) * span * REGION_CHUNK_ESTIMATE_Z;
    const dx = cx - focus.x;
    const dz = cz - focus.z;
    const distSq = dx * dx + dz * dz;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestKey = key;
    }
  }
  return bestKey;
}

function addToRegionIndex(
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
  state.totalObjects -= prev.packed.count;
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
  placementsOrPacked: readonly SceneryPlacement[] | PackedScenery,
  near: boolean,
): void {
  const packed = isPackedScenery(placementsOrPacked)
    ? placementsOrPacked
    : packScenery(placementsOrPacked);
  const nextRegion = regionKeyFor(key, near);
  const prev = state.chunks.get(id);
  /** Na mesma região, as árvores antigas seguem na tela até ela ser remontada. */
  const wasDrawn = prev?.drawn === true && prev.regionKey === nextRegion && !prev.leftRegion;
  dropStoredChunk(state, id);
  const stored: StoredChunkScenery = {
    key,
    packed,
    near,
    regionKey: nextRegion,
    drawn: wasDrawn,
  };
  state.chunks.set(id, stored);
  addToRegionIndex(state.regionChunks, nextRegion, stored);
  state.totalObjects += packed.count;
  state.dirty.add(nextRegion);
}
