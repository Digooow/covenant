import type { ReadyChunkPayload } from './world-chunk-assembly';
import { chunkPriority, isFarFrom } from './world-chunk-schedule.model';
import type { StreamerState } from './world-chunk-streamer.model';
import type { WorldGenChunkResult, WorldGenPool } from './world-gen.pool';
import { type ChunkKey, chunkId } from './world-hex-chunk.model';

/**
 * Voo rápido: os workers já geram os pedaços que vão entrar na frente do herói,
 * antes de eles serem pedidos. O resultado fica guardado e é montado assim que
 * o pedaço entra no raio (sem esperar o worker), o que encurta ou evita a tela
 * de carregamento. Nada sai da tela: só muda quando o trabalho começa.
 */
export const WORLD_PREFETCH = {
  /** Quantos pedaços à frente fica o centro previsto. */
  AHEAD_CHUNKS: 4,
  /** Pedidos antecipados no worker ao mesmo tempo (o raio normal sempre vem antes na fila). */
  MAX_PENDING: 32,
  /** Resultados guardados (os mais antigos saem primeiro). */
  MAX_CACHED: 96,
  /** Prioridade bem atrás do raio normal, do terreno distante e da grama. */
  PRIORITY_BASE: 10_000,
} as const;

interface PendingPrefetch {
  readonly key: ChunkKey;
  readonly cancel: () => void;
}

export interface ChunkPrefetch {
  readonly pending: Map<string, PendingPrefetch>;
  readonly cached: Map<string, ReadyChunkPayload>;
  lastCenter: ChunkKey | null;
}

export function createChunkPrefetch(): ChunkPrefetch {
  return { pending: new Map(), cached: new Map(), lastCenter: null };
}

/** Tira o resultado guardado do pedaço, se houver. */
export function takePrefetched(prefetch: ChunkPrefetch, id: string): ReadyChunkPayload | undefined {
  const payload = prefetch.cached.get(id);
  if (payload) prefetch.cached.delete(id);
  return payload;
}

function stash(prefetch: ChunkPrefetch, payload: ReadyChunkPayload): void {
  prefetch.cached.delete(payload.id);
  prefetch.cached.set(payload.id, payload);
  for (const oldest of prefetch.cached.keys()) {
    if (prefetch.cached.size <= WORLD_PREFETCH.MAX_CACHED) break;
    prefetch.cached.delete(oldest);
  }
}

export function cancelPrefetch(prefetch: ChunkPrefetch): void {
  for (const entry of prefetch.pending.values()) entry.cancel();
  prefetch.pending.clear();
  prefetch.cached.clear();
  prefetch.lastCenter = null;
}

function isKnown(state: StreamerState, id: string): boolean {
  const { prefetch } = state;
  return (
    state.loaded.has(id) ||
    state.pending.has(id) ||
    state.failedRetryAt.has(id) ||
    prefetch.pending.has(id) ||
    prefetch.cached.has(id)
  );
}

/** Pedidos antigos que ficaram fora do caminho (o herói virou) saem da fila do worker. */
function dropStalePrefetches(state: StreamerState, ahead: ChunkKey): void {
  const limit = state.viewRadiusChunks + WORLD_PREFETCH.AHEAD_CHUNKS;
  for (const [id, entry] of state.prefetch.pending) {
    if (!isFarFrom(ahead, entry.key, limit)) continue;
    entry.cancel();
    state.prefetch.pending.delete(id);
  }
}

function receive(
  state: StreamerState,
  id: string,
  key: ChunkKey,
  result: WorldGenChunkResult,
): void {
  state.prefetch.pending.delete(id);
  if (state.loaded.has(id)) return;
  const payload: ReadyChunkPayload = {
    id,
    key,
    surface: result.surface,
    heightField: result.heightField,
    scenery: result.scenery,
  };
  // Chegou depois de o pedaço entrar no raio: vai direto para a fila de montagem.
  const center = state.enqueuedCenter ?? null;
  if (center && !isFarFrom(center, key, state.viewRadiusChunks)) state.readyQueue.push(payload);
  else stash(state.prefetch, payload);
}

/** Na troca de pedaço durante o voo rápido, pede ao worker a faixa que vai entrar na frente. */
export function prefetchAhead(state: StreamerState, center: ChunkKey, pool: WorldGenPool): void {
  const { prefetch } = state;
  if (prefetch.lastCenter?.cx === center.cx && prefetch.lastCenter.cz === center.cz) return;
  prefetch.lastCenter = center;
  const heading = { x: state.headingX, z: state.headingZ };
  const ahead = {
    cx: center.cx + Math.round(heading.x * WORLD_PREFETCH.AHEAD_CHUNKS),
    cz: center.cz + Math.round(heading.z * WORLD_PREFETCH.AHEAD_CHUNKS),
  };
  if (ahead.cx === center.cx && ahead.cz === center.cz) return;
  dropStalePrefetches(state, ahead);
  const entering = state
    .wantedAround(ahead)
    .filter(
      (key) => isFarFrom(center, key, state.viewRadiusChunks) && !isKnown(state, chunkId(key)),
    )
    .map((key) => ({ key, priority: chunkPriority(center, key, heading) }))
    .sort((a, b) => a.priority - b.priority);
  for (const { key, priority } of entering) {
    if (prefetch.pending.size >= WORLD_PREFETCH.MAX_PENDING) return;
    const id = chunkId(key);
    const cancel = pool.enqueueChunk(
      state.context.layout.mapId,
      key,
      WORLD_PREFETCH.PRIORITY_BASE + priority,
      (result) => receive(state, id, key, result),
      () => {
        // Falhou: a próxima varredura do raio pede de novo pelo caminho normal.
        prefetch.pending.delete(id);
        state.enqueuedCenter = null;
      },
    );
    prefetch.pending.set(id, { key, cancel });
  }
}
