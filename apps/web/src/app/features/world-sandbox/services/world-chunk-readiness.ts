import { isNearActive } from './world-chunk-schedule.model';
import { type StreamerState, WORLD_STREAMING } from './world-chunk-streamer.model';
import { chunkId, chunkKeyAt } from './world-hex-chunk.model';
import type { WorldLoadCount } from './world-load-gate.model';

/** Quanto do mapa em volta de um ponto já está na tela e com chão firme. */
export interface WorldChunkReadiness {
  readonly terrain: WorldLoadCount;
  readonly colliders: WorldLoadCount;
  readonly horizon: boolean;
  readonly sceneryPending: number;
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
  const physics = state.context.scene.getPhysicsEngine() !== null;
  let loaded = 0;
  let nearTotal = 0;
  let nearReady = 0;
  const wanted = state.wantedAround(center);
  for (const key of wanted) {
    const chunk = state.loaded.get(chunkId(key));
    if (chunk) loaded += 1;
    if (!physics || !isNearActive(center, key, WORLD_STREAMING.ACTIVE_PHYSICS_RADIUS_CHUNKS)) {
      continue;
    }
    nearTotal += 1;
    if (chunk?.nearActive && chunk.hasSceneryColliders) nearReady += 1;
  }
  return {
    terrain: { done: loaded, total: wanted.length },
    colliders: { done: nearReady, total: nearTotal },
    horizon: state.far.isSettled(),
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
