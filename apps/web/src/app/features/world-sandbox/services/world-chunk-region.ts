import { chunkPriority, isFarFrom } from './world-chunk-schedule.model';
import type { StreamerState } from './world-chunk-streamer.model';
import { isKnown, memoryRadiusOf, receivePrefetched, regionRadiusOf } from './world-chunk-prefetch';
import type { WorldGenPool } from './world-gen.pool';
import { type ChunkKey, chunkId, chunksAround } from './world-hex-chunk.model';

/**
 * Região guardada: em segundo plano, com os workers que sobram depois da tela,
 * do terreno distante e da grama, gera uma região bem maior que o raio da tela.
 * Ela fica no disco do navegador (o worker guarda o que gera), e só a faixa logo
 * além do raio fica pronta na memória. A entrada não espera por ela (o que está na vista já está
 * pronto, e algo cru na vista abre o carregamento). Durante o jogo ela segue o
 * herói, então andar ou voar por perto monta os pedaços sem gerar de novo.
 */
export const WORLD_REGION = {
  /** Atrás do raio da tela (0–12), do terreno distante (200+) e da grama (50–1.500). */
  PRIORITY_BASE: 5_000,
  /** Resultados guardados além da região mais esta margem saem da memória. */
  KEEP_MARGIN_CHUNKS: 2,
  /**
   * Pedidos da região nos workers ao mesmo tempo sob carga. Com todos ocupados pela região,
   * o pedaço que entrava na vista esperava um worker livre; assim sobram workers para o urgente.
   */
  MAX_IN_FLIGHT: 1,
  /**
   * Pedidos paralelos quando não há trabalho urgente (sem chunks pendentes, terreno distante
   * assentado e fila rasa) e o pool tem workers ociosos disponíveis.
   */
  MAX_IDLE_IN_FLIGHT: 4,
} as const;

const IDLE_QUEUE_THRESHOLD = 4;
const MIN_WORKERS_FOR_PARALLEL_REGION = 3;

function resolveRegionInFlightLimit(state: StreamerState, pool: WorldGenPool): number {
  const pressure = state.readCpuPressure?.() ?? 'unavailable';
  if (pressure === 'serious' || pressure === 'critical') return 0;
  if (
    state.pending.size > 0 ||
    state.far?.isSettled?.() === false ||
    (pool.queuedJobs?.() ?? 0) > IDLE_QUEUE_THRESHOLD
  ) {
    return WORLD_REGION.MAX_IN_FLIGHT;
  }
  const workers = pool.workerCount?.() ?? 0;
  if (workers < MIN_WORKERS_FOR_PARALLEL_REGION) return WORLD_REGION.MAX_IN_FLIGHT;
  return Math.min(
    WORLD_REGION.MAX_IDLE_IN_FLIGHT,
    Math.max(WORLD_REGION.MAX_IN_FLIGHT, Math.floor(workers / 2)),
  );
}

function sameKey(a: ChunkKey | null, b: ChunkKey): boolean {
  return a !== null && a.cx === b.cx && a.cz === b.cz;
}

function dropFarRegion(state: StreamerState, center: ChunkKey, radius: number): void {
  const keep = radius + WORLD_REGION.KEEP_MARGIN_CHUNKS;
  for (const [id, entry] of state.prefetch.pending) {
    if (!isFarFrom(center, entry.key, keep)) continue;
    entry.cancel();
    state.prefetch.pending.delete(id);
  }
  const memory = memoryRadiusOf(state) + WORLD_REGION.KEEP_MARGIN_CHUNKS;
  for (const [id, payload] of state.prefetch.cached) {
    if (!isFarFrom(center, payload.key, memory)) continue;
    // Saiu da faixa: deixa a memória, mas continua no disco do navegador.
    state.prefetch.cached.delete(id);
    state.prefetch.onDisk.set(id, payload.key);
  }
  for (const [id, key] of state.prefetch.onDisk) {
    if (isFarFrom(center, key, keep)) state.prefetch.onDisk.delete(id);
  }
}

function regionInFlight(state: StreamerState): number {
  let count = 0;
  for (const entry of state.prefetch.pending.values()) if (entry.region) count += 1;
  return count;
}

/** Manda para os workers o próximo da fila da região, respeitando o limite dinâmico. */
function pumpRegion(state: StreamerState, pool: WorldGenPool): void {
  const backlog = state.regionBacklog ?? [];
  const limit = resolveRegionInFlightLimit(state, pool);
  let inFlight = regionInFlight(state);
  while (inFlight < limit && backlog.length > 0) {
    const key = backlog.shift();
    if (!key) break;
    const id = chunkId(key);
    if (isKnown(state, id)) continue;
    const cancel = pool.enqueueChunk(
      state.context.layout.mapId,
      key,
      WORLD_REGION.PRIORITY_BASE,
      (result) => {
        receivePrefetched(state, id, key, result, true);
        pumpRegion(state, pool);
      },
      () => {
        // Falhou: a próxima troca de pedaço pede de novo.
        state.prefetch.pending.delete(id);
        state.regionCenter = null;
      },
    );
    state.prefetch.pending.set(id, { key, cancel, region: true });
    inFlight += 1;
  }
}

/**
 * Na troca de pedaço, refaz a fila do que falta da região em volta: primeiro o que
 * fica mais perto e na direção em que o herói anda, e manda aos poucos aos workers.
 */
export function syncRegion(state: StreamerState, center: ChunkKey, pool: WorldGenPool): void {
  if (sameKey(state.regionCenter ?? null, center)) return;
  state.regionCenter = center;
  const radius = regionRadiusOf(state);
  dropFarRegion(state, center, radius);
  const heading = { x: state.headingX, z: state.headingZ };
  state.regionBacklog = chunksAround(center, radius)
    .filter((key) => isFarFrom(center, key, state.viewRadiusChunks))
    // Perto: traz do disco para a memória; longe: só gera o que ainda não está no disco.
    .filter((key) => !isKnown(state, chunkId(key)))
    .filter(
      (key) =>
        !isFarFrom(center, key, memoryRadiusOf(state)) || !state.prefetch.onDisk.has(chunkId(key)),
    )
    .map((key) => ({ key, priority: chunkPriority(center, key, heading) }))
    .sort((a, b) => a.priority - b.priority)
    .map((entry) => entry.key);
  pumpRegion(state, pool);
}
