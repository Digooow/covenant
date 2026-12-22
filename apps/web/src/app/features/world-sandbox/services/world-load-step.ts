import type { WorldChunkReadiness } from './world-chunk-readiness';
import type { WorldFrameParts } from './world-frame-step';
import type { WorldLoadCount, WorldLoadGate, WorldLoadReadiness } from './world-load-gate.model';
import type { WorldSceneReadiness } from './world-scene-readiness';

export interface WorldGroundReadiness extends WorldChunkReadiness {
  readonly grass: WorldLoadCount;
}

/** Tela de carregamento ligada ao passo de cada quadro. */
export interface WorldLoadStep {
  readonly gate: WorldLoadGate;
  readonly sceneReadiness: () => WorldSceneReadiness;
  readonly positionSettled: () => boolean;
}

export const WORLD_PRELOAD = {
  /** Com a tela na frente, cada quadro gasta até isto montando o mapa (o orçamento normal é 2,5 ms). */
  FRAME_BUDGET_MS: 24,
  MAX_PASSES_PER_FRAME: 24,
  /** O herói segurado é assentado no chão logo abaixo ao soltar, até esta queda. */
  SETTLE_MAX_DROP_M: 400,
} as const;

const READY: WorldLoadCount = { done: 1, total: 1 };

const GROUND_WITHOUT_READINESS: WorldGroundReadiness = {
  terrain: READY,
  colliders: READY,
  horizon: true,
  sceneryPending: 0,
  grass: READY,
};

function preloadAround(parts: WorldFrameParts, x: number, z: number, flying: boolean): void {
  const startedAt = performance.now();
  for (let pass = 0; pass < WORLD_PRELOAD.MAX_PASSES_PER_FRAME; pass += 1) {
    parts.ground.follow(x, z, flying);
    if (performance.now() - startedAt >= WORLD_PRELOAD.FRAME_BUDGET_MS) return;
  }
}

function readWorldLoad(
  parts: WorldFrameParts,
  load: WorldLoadStep,
  x: number,
  z: number,
  flying: boolean,
): WorldLoadReadiness {
  const ground = parts.ground.readiness?.(x, z) ?? GROUND_WITHOUT_READINESS;
  // Voando, o herói não pisa no chão e os colisores de pedras e troncos ficam desligados.
  const colliders = flying ? READY : ground.colliders;
  return {
    ...ground,
    colliders,
    ...load.sceneReadiness(),
    position: load.positionSettled(),
  };
}

/**
 * Quadro com a tela de carregamento: o herói fica parado (sem física), o mapa em
 * volta é montado com orçamento grande e, ao soltar, o herói é assentado no chão
 * firme logo abaixo e a câmera vai junto. Voando, fica na altura em que estava.
 */
export function stepWorldLoad(
  parts: WorldFrameParts,
  flying: boolean,
  nowMs: number,
): 'holding' | 'released' | 'idle' {
  const load = parts.load;
  if (!load?.gate.holding()) return 'idle';
  const { x, z } = parts.character.feetPosition();
  preloadAround(parts, x, z, flying);
  const result = load.gate.tick(readWorldLoad(parts, load, x, z, flying), nowMs);
  if (result === 'released' && !flying) {
    parts.character.settleOnGround(WORLD_PRELOAD.SETTLE_MAX_DROP_M);
    parts.followCamera.snapTo(parts.character.feetPosition());
  }
  return result;
}

/** Voo mais rápido que o mapa: o pedaço sob o herói ainda não chegou, então segura e carrega. */
export function holdIfOutrun(parts: WorldFrameParts, flying: boolean, nowMs: number): void {
  const load = parts.load;
  if (!flying || !load || load.gate.holding()) return;
  const { x, z } = parts.character.feetPosition();
  if (parts.ground.isAreaLoaded?.(x, z) === false) load.gate.hold('viagem', nowMs);
}
