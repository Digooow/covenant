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
  /** Quantos pedaços à frente fica o centro previsto em voo normal. */
  AHEAD_CHUNKS: 4,
  /** Alcance máximo do centro previsto em voo de alta velocidade. */
  MAX_AHEAD_CHUNKS: 14,
  /** Velocidade (m/s) para cada pedaço extra de antecipação à frente. */
  SPEED_PER_EXTRA_CHUNK_MPS: 40,
  /** Velocidade no chão (m/s) a partir da qual ativa prefetch leve. */
  GROUND_FAST_SPEED_MPS: 8,
  /** Alcance base de antecipação em movimento rápido no chão. */
  GROUND_AHEAD_CHUNKS: 3,
  /** Pedidos antecipados no worker ao mesmo tempo (o raio normal sempre vem antes na fila). */
  MAX_PENDING: 32,
  /** Teto de pedidos antecipados em voo de alta velocidade. */
  MAX_PENDING_FAST_FLIGHT: 48,
  /** Produto escalar mínimo antes de replanejar o corredor no mesmo chunk (curva brusca). */
  HEADING_REPLAN_DOT: 0.82,
  /** Folga de resultados guardados além da faixa na memória (os mais antigos saem primeiro). */
  CACHE_SLACK: 16,
  /** Prioridade bem atrás do raio normal, do terreno distante e da grama. */
  PRIORITY_BASE: 10_000,
  /**
   * Região extra pré-gerada além do raio da tela (MEL-82): contida em 2 pedaços para não
   * disparar centenas de gerações e escritas no IndexedDB andando.
   */
  REGION_EXTRA_CHUNKS: 2,
  /**
   * Faixa logo além do raio da tela que fica pronta na memória, para montar sem esperar.
   */
  MEMORY_EXTRA_CHUNKS: 1,
} as const;

interface PendingPrefetch {
  readonly key: ChunkKey;
  readonly cancel: () => void;
  /** Pedido da região guardada (segue o herói por conta própria; o voo rápido não o cancela). */
  readonly region?: boolean;
}

export interface ChunkPrefetch {
  readonly pending: Map<string, PendingPrefetch>;
  readonly cached: Map<string, ReadyChunkPayload>;
  /** Gerados e guardados só no disco do navegador (longe demais para ficar na memória). */
  readonly onDisk: Map<string, ChunkKey>;
  lastCenter: ChunkKey | null;
  lastHeadingX: number;
  lastHeadingZ: number;
  lastAheadChunks: number;
}

export function createChunkPrefetch(): ChunkPrefetch {
  return {
    pending: new Map(),
    cached: new Map(),
    onDisk: new Map(),
    lastCenter: null,
    lastHeadingX: 0,
    lastHeadingZ: 0,
    lastAheadChunks: 0,
  };
}

/** Tira o resultado guardado do pedaço, se houver (montado, ele sai da memória). */
export function takePrefetched(prefetch: ChunkPrefetch, id: string): ReadyChunkPayload | undefined {
  const payload = prefetch.cached.get(id);
  if (payload) prefetch.cached.delete(id);
  return payload;
}

/** Raio da faixa que fica pronta na memória, em pedaços. */
export function memoryRadiusOf(state: Pick<StreamerState, 'viewRadiusChunks'>): number {
  return Math.min(
    state.viewRadiusChunks + WORLD_PREFETCH.MEMORY_EXTRA_CHUNKS,
    regionRadiusOf(state),
  );
}

/** Quantos resultados cabem: apenas o anel externo na memória e uma folga (não o disco inteiro). */
export function prefetchCacheLimit(
  memoryRadiusChunks: number,
  viewRadiusChunks: number = Math.max(0, memoryRadiusChunks - WORLD_PREFETCH.MEMORY_EXTRA_CHUNKS),
): number {
  const outerSide = memoryRadiusChunks * 2 + 1;
  const innerSide = Math.max(0, viewRadiusChunks * 2 + 1);
  return Math.max(
    WORLD_PREFETCH.CACHE_SLACK * 2,
    outerSide * outerSide - innerSide * innerSide + WORLD_PREFETCH.CACHE_SLACK,
  );
}

/** Guarda o resultado (o mais antigo sai quando passa do limite). */
export function stashPayload(
  prefetch: ChunkPrefetch,
  payload: ReadyChunkPayload,
  limit: number,
): void {
  prefetch.cached.delete(payload.id);
  prefetch.cached.set(payload.id, payload);
  for (const oldest of prefetch.cached.keys()) {
    if (prefetch.cached.size <= limit) break;
    prefetch.cached.delete(oldest);
  }
}

export function cancelPrefetch(prefetch: ChunkPrefetch): void {
  for (const entry of prefetch.pending.values()) entry.cancel();
  prefetch.pending.clear();
  prefetch.cached.clear();
  prefetch.onDisk.clear();
  prefetch.lastCenter = null;
  prefetch.lastHeadingX = 0;
  prefetch.lastHeadingZ = 0;
  prefetch.lastAheadChunks = 0;
}

export function isKnown(state: StreamerState, id: string): boolean {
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
function dropStalePrefetches(state: StreamerState, ahead: ChunkKey, aheadChunks: number): void {
  const limit = state.viewRadiusChunks + aheadChunks;
  for (const [id, entry] of state.prefetch.pending) {
    if (entry.region || !isFarFrom(ahead, entry.key, limit)) continue;
    entry.cancel();
    state.prefetch.pending.delete(id);
  }
}

/** Resultado de um pedido antecipado (voo rápido ou região guardada). */
export function receivePrefetched(
  state: StreamerState,
  id: string,
  key: ChunkKey,
  result: WorldGenChunkResult,
  region = false,
): void {
  state.prefetch.pending.delete(id);
  const payload: ReadyChunkPayload = {
    id,
    key,
    surface: result.surface,
    heightField: result.heightField,
    ...(result.packedScenery ? { packedScenery: result.packedScenery } : {}),
    scenery: result.scenery ?? [],
  };
  if (state.loaded.has(id)) return;
  // Chegou depois de o pedaço entrar no raio: vai direto para a fila de montagem.
  const center = state.enqueuedCenter ?? null;
  if (center && !isFarFrom(center, key, state.viewRadiusChunks)) {
    state.readyQueue.push(payload);
    return;
  }
  // Longe da faixa na memória: o worker já guardou no disco; aqui fica só a lembrança.
  if (region && center && isFarFrom(center, key, memoryRadiusOf(state))) {
    state.prefetch.onDisk.set(id, key);
    return;
  }
  stashPayload(
    state.prefetch,
    payload,
    prefetchCacheLimit(memoryRadiusOf(state), state.viewRadiusChunks),
  );
}

/** Raio da região guardada em volta do herói, em pedaços. */
export function regionRadiusOf(state: Pick<StreamerState, 'viewRadiusChunks'>): number {
  const extra = Math.min(WORLD_PREFETCH.REGION_EXTRA_CHUNKS, state.viewRadiusChunks);
  return state.viewRadiusChunks + extra;
}

const FAST_FLIGHT_PREFETCH_SPEED_MPS = 42;

function resolveAheadChunks(speedMps: number, flying: boolean): number {
  const extra = speedMps / WORLD_PREFETCH.SPEED_PER_EXTRA_CHUNK_MPS;
  if (flying) {
    return Math.min(
      WORLD_PREFETCH.MAX_AHEAD_CHUNKS,
      Math.max(WORLD_PREFETCH.AHEAD_CHUNKS, Math.round(WORLD_PREFETCH.AHEAD_CHUNKS + extra)),
    );
  }
  return Math.min(
    WORLD_PREFETCH.AHEAD_CHUNKS,
    Math.max(2, Math.round(WORLD_PREFETCH.GROUND_AHEAD_CHUNKS + extra)),
  );
}

/**
 * Coleta um corredor contínuo do raio atual até `ahead` (sem deixar buraco intermediário
 * em voo rápido ou em perfis com raio menor), além do entorno de `ahead`.
 */
function collectCorridorKeys(
  state: StreamerState,
  center: ChunkKey,
  heading: { readonly x: number; readonly z: number },
  aheadChunks: number,
): ChunkKey[] {
  const halfWidth = Math.min(state.viewRadiusChunks, 2);
  const perpX = -heading.z;
  const perpZ = heading.x;
  const seen = new Set<string>();
  const collected: ChunkKey[] = [];
  const pushIfEntering = (key: ChunkKey): void => {
    if (!isFarFrom(center, key, state.viewRadiusChunks)) return;
    const id = chunkId(key);
    if (seen.has(id) || isKnown(state, id)) return;
    seen.add(id);
    collected.push(key);
  };
  for (let step = 1; step <= aheadChunks; step += 1) {
    const baseCx = center.cx + heading.x * step;
    const baseCz = center.cz + heading.z * step;
    for (let lateral = -halfWidth; lateral <= halfWidth; lateral += 1) {
      pushIfEntering({
        cx: Math.round(baseCx + perpX * lateral),
        cz: Math.round(baseCz + perpZ * lateral),
      });
    }
  }
  const ahead = {
    cx: center.cx + Math.round(heading.x * aheadChunks),
    cz: center.cz + Math.round(heading.z * aheadChunks),
  };
  for (const key of state.wantedAround(ahead)) pushIfEntering(key);
  return collected;
}

/** Na troca de pedaço, curva brusca ou aceleração, pede ao worker o corredor que vai entrar. */
export function prefetchAhead(
  state: StreamerState,
  center: ChunkKey,
  pool: WorldGenPool,
  speedMps = 0,
  flying = true,
): void {
  const { prefetch } = state;
  const heading = { x: state.headingX, z: state.headingZ };
  const aheadChunks = resolveAheadChunks(speedMps, flying);
  const sameCenter = prefetch.lastCenter?.cx === center.cx && prefetch.lastCenter.cz === center.cz;
  const headingDot = heading.x * prefetch.lastHeadingX + heading.z * prefetch.lastHeadingZ;
  if (
    sameCenter &&
    headingDot >= WORLD_PREFETCH.HEADING_REPLAN_DOT &&
    aheadChunks <= prefetch.lastAheadChunks
  ) {
    return;
  }
  prefetch.lastCenter = center;
  prefetch.lastHeadingX = heading.x;
  prefetch.lastHeadingZ = heading.z;
  prefetch.lastAheadChunks = aheadChunks;
  const ahead = {
    cx: center.cx + Math.round(heading.x * aheadChunks),
    cz: center.cz + Math.round(heading.z * aheadChunks),
  };
  if (ahead.cx === center.cx && ahead.cz === center.cz) return;
  dropStalePrefetches(state, ahead, aheadChunks);
  const maxPending =
    flying && speedMps >= FAST_FLIGHT_PREFETCH_SPEED_MPS
      ? WORLD_PREFETCH.MAX_PENDING_FAST_FLIGHT
      : WORLD_PREFETCH.MAX_PENDING;
  const entering = collectCorridorKeys(state, center, heading, aheadChunks)
    .map((key) => ({ key, priority: chunkPriority(center, key, heading) }))
    .sort((a, b) => a.priority - b.priority);
  for (const { key, priority } of entering) {
    if (prefetch.pending.size >= maxPending) return;
    const id = chunkId(key);
    const cancel = pool.enqueueChunk(
      state.context.layout.mapId,
      key,
      WORLD_PREFETCH.PRIORITY_BASE + priority,
      (result) => receivePrefetched(state, id, key, result),
      () => {
        // Falhou: a próxima varredura do raio pede de novo pelo caminho normal.
        prefetch.pending.delete(id);
        state.enqueuedCenter = null;
      },
    );
    prefetch.pending.set(id, { key, cancel });
  }
}
