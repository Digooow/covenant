import { isFarFrom } from './world-chunk-schedule.model';
import type { StreamerState } from './world-chunk-streamer.model';
import { isKnown, receivePrefetched, regionRadiusOf } from './world-chunk-prefetch';
import type { WorldGenPool } from './world-gen.pool';
import { type ChunkKey, chunkId, chunksAround } from './world-hex-chunk.model';
import type { WorldLoadCount } from './world-load-gate.model';

/**
 * Região guardada: a entrada gera (e a tela de carregamento espera) uma região
 * bem maior que o raio da tela, e o resultado fica na memória. Durante o jogo
 * ela segue o herói em segundo plano, então andar ou voar por perto monta os
 * pedaços sem esperar o worker. Nada muda na tela: só quando o trabalho é feito.
 */
export const WORLD_REGION = {
  /** Atrás do raio da tela (0–12), do terreno distante (200+) e da grama (50–1.500). */
  PRIORITY_BASE: 5_000,
  /** Resultados guardados além da região mais esta margem saem da memória. */
  KEEP_MARGIN_CHUNKS: 2,
} as const;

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
  for (const [id, payload] of state.prefetch.cached) {
    if (isFarFrom(center, payload.key, keep)) state.prefetch.cached.delete(id);
  }
}

/** Na troca de pedaço, pede aos workers o que falta da região em volta (mais perto primeiro). */
export function syncRegion(state: StreamerState, center: ChunkKey, pool: WorldGenPool): void {
  if (sameKey(state.regionCenter ?? null, center)) return;
  state.regionCenter = center;
  const radius = regionRadiusOf(state);
  dropFarRegion(state, center, radius);
  const missing = chunksAround(center, radius)
    .filter((key) => isFarFrom(center, key, state.viewRadiusChunks))
    .filter((key) => !isKnown(state, chunkId(key)))
    .map((key) => ({
      key,
      ring: Math.max(Math.abs(key.cx - center.cx), Math.abs(key.cz - center.cz)),
    }))
    .sort((a, b) => a.ring - b.ring);
  for (const { key, ring } of missing) {
    const id = chunkId(key);
    const cancel = pool.enqueueChunk(
      state.context.layout.mapId,
      key,
      WORLD_REGION.PRIORITY_BASE + ring,
      (result) => receivePrefetched(state, id, key, result),
      () => {
        // Falhou: a próxima troca de pedaço pede de novo.
        state.prefetch.pending.delete(id);
        state.regionCenter = null;
      },
    );
    state.prefetch.pending.set(id, { key, cancel, region: true });
  }
}

/** Quanto da região em volta do ponto já está gerado (montado ou guardado na memória). */
export function regionReadiness(state: StreamerState, center: ChunkKey): WorldLoadCount {
  const keys = chunksAround(center, regionRadiusOf(state));
  let done = 0;
  for (const key of keys) {
    const id = chunkId(key);
    if (state.loaded.has(id) || state.prefetch.cached.has(id)) done += 1;
  }
  return { done, total: keys.length };
}
