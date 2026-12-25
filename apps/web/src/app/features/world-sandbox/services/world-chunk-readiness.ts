import { regionReadiness } from './world-chunk-region';
import { isNearActive } from './world-chunk-schedule.model';
import { type StreamerState, WORLD_STREAMING } from './world-chunk-streamer.model';
import { type ChunkKey, chunkId, chunkKeyAt } from './world-hex-chunk.model';
import type { WorldLoadCount } from './world-load-gate.model';
import { type WorldRect, type WorldViewWedge, isRectInView } from './world-view-wedge.model';
import { worldChunkSize } from './world-view-profile.model';

/** Quanto do mapa em volta de um ponto já está na tela e com chão firme. */
export interface WorldChunkReadiness {
  readonly terrain: WorldLoadCount;
  readonly colliders: WorldLoadCount;
  readonly horizon: boolean;
  /** Região guardada em volta (gerada e na memória); só na entrada. */
  readonly region?: WorldLoadCount;
  /** Na tela, nenhum tile distante sem malha (buraco); sobreposição passageira não conta aqui. */
  readonly horizonWhole?: boolean;
  readonly sceneryPending: number;
}

/** Retângulo de pedaços no chão (um pedaço sozinho ou um tile do terreno distante). */
function chunkRect(state: StreamerState, key: ChunkKey, chunks = 1): WorldRect {
  const size = worldChunkSize(state.context.layout);
  const minX = key.cx * chunks * size.x;
  const minZ = key.cz * chunks * size.z;
  return { minX, minZ, maxX: minX + chunks * size.x, maxZ: minZ + chunks * size.z };
}

/** Colisores do anel perto (pedaço do herói e vizinhos), visíveis ou não: é o chão sob os pés. */
function nearColliders(state: StreamerState, center: ChunkKey): WorldLoadCount {
  if (state.context.scene.getPhysicsEngine() === null) return { done: 0, total: 0 };
  let total = 0;
  let done = 0;
  for (const key of state.wantedAround(center)) {
    if (!isNearActive(center, key, WORLD_STREAMING.ACTIVE_PHYSICS_RADIUS_CHUNKS)) continue;
    total += 1;
    const chunk = state.loaded.get(chunkId(key));
    if (chunk?.nearActive && chunk.hasSceneryColliders) done += 1;
  }
  return { done, total };
}

/**
 * Raio dos pedaços vigiados na tela: os de fora entram aos poucos por trás do
 * terreno distante e dos cartazes de árvores (é a transição normal, não defeito).
 */
export function watchedRadiusChunks(state: StreamerState): number {
  return Math.max(WORLD_STREAMING.ACTIVE_PHYSICS_RADIUS_CHUNKS, state.viewRadiusChunks - 2);
}

/**
 * Só o que está na tela: pedaços visíveis montados e com a natureza desenhada,
 * tiles do terreno distante visíveis sem buraco nem sobreposição, e o chão firme
 * sob os pés. É o que decide abrir e fechar o carregamento durante o jogo.
 */
export function readChunkReadinessInView(
  state: StreamerState,
  x: number,
  z: number,
  view: WorldViewWedge,
): WorldChunkReadiness {
  const center = chunkKeyAt(state.context.layout, x, z);
  const radius = watchedRadiusChunks(state);
  let visible = 0;
  let loaded = 0;
  let undrawn = 0;
  for (const key of state.wantedAround(center)) {
    if (!isNearActive(center, key, radius) || !isRectInView(view, chunkRect(state, key))) continue;
    visible += 1;
    const id = chunkId(key);
    if (!state.loaded.has(id)) continue;
    loaded += 1;
    if (!state.batcher.isChunkDrawn(id)) undrawn += 1;
  }
  const farInView = state.far
    .unsettledTiles()
    .filter(({ tile, tileChunks }) => isRectInView(view, chunkRect(state, tile, tileChunks)));
  return {
    terrain: { done: loaded, total: visible },
    colliders: nearColliders(state, center),
    horizon: farInView.length === 0,
    horizonWhole: farInView.every((tile) => tile.hasMesh),
    sceneryPending: undrawn,
  };
}

/**
 * Pedaços queridos já montados, colisores do anel perto ligados (com pedras e
 * troncos), terreno distante assentado e regiões de natureza ainda por montar.
 */
export function readChunkReadiness(
  state: StreamerState,
  x: number,
  z: number,
): WorldChunkReadiness {
  const center = chunkKeyAt(state.context.layout, x, z);
  const wanted = state.wantedAround(center);
  const loaded = wanted.filter((key) => state.loaded.has(chunkId(key))).length;
  return {
    terrain: { done: loaded, total: wanted.length },
    colliders: nearColliders(state, center),
    horizon: state.far.isSettled(),
    ...(state.pool?.isActive() ? { region: regionReadiness(state, center) } : {}),
    sceneryPending:
      state.batcher.pendingCount() + (state.readyQueue.length - state.readyHead.value),
  };
}

/** Pedaço do herói e o anel em volta já montados (voo mais rápido que o mapa segura o jogo). */
export function isAreaAroundLoaded(state: StreamerState, x: number, z: number): boolean {
  const center = chunkKeyAt(state.context.layout, x, z);
  for (const key of state.wantedAround(center)) {
    if (!isNearActive(center, key, WORLD_STREAMING.ACTIVE_PHYSICS_RADIUS_CHUNKS)) continue;
    if (!state.loaded.has(chunkId(key))) return false;
  }
  return true;
}
