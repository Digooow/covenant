import type { WorldChunkReadiness } from './world-chunk-readiness';
import type { WorldFrameParts } from './world-frame-step';
import type { WorldLoadCount, WorldLoadGate, WorldLoadReadiness } from './world-load-gate.model';
import type { WorldSceneReadiness } from './world-scene-readiness';
import type { WorldViewWedge } from './world-view-wedge.model';

export interface WorldGroundReadiness extends WorldChunkReadiness {
  readonly grass: WorldLoadCount;
}

/** Tela de carregamento ligada ao passo de cada quadro. */
export interface WorldLoadStep {
  readonly gate: WorldLoadGate;
  readonly sceneReadiness: () => WorldSceneReadiness;
  readonly positionSettled: () => boolean;
  /** Leque do que a câmera enxerga agora (sem câmera, `null`). */
  readonly view?: () => WorldViewWedge | null;
  readonly viewWatch?: WorldViewWatch;
}

/** Vigia do que está na tela durante o jogo (quadros contados e desde quando há defeito). */
export interface WorldViewWatch {
  frame: number;
  defectSinceMs: number | null;
}

export function createViewWatch(): WorldViewWatch {
  return { frame: 0, defectSinceMs: null };
}

export const WORLD_VIEW_WATCH = {
  /** A vigia lê a tela a cada tantos quadros (o custo fica perto de zero). */
  CHECK_EVERY_FRAMES: 6,
  /**
   * Defeito precisa durar isto para abrir o carregamento: um pedaço que chega no
   * quadro seguinte não pisca a tela, um buraco que fica, sim.
   */
  DEFECT_GRACE_MS: 300,
  /** Depois de um carregamento que soltou sem terminar, a vigia descansa (não prende em laço). */
  AFTER_GIVE_UP_MS: 30_000,
} as const;

export const WORLD_PRELOAD = {
  /**
   * Com a tela na frente, cada quadro gasta até isto montando o mapa (o orçamento
   * normal é 2,5 ms). Medido num simulador da entrada: com 24 ms os workers ficavam
   * 43% do tempo parados esperando a montagem; só a tela de carregamento aparece.
   */
  FRAME_BUDGET_MS: 40,
  MAX_PASSES_PER_FRAME: 40,
  /** O herói segurado é assentado no chão logo abaixo ao soltar, até esta queda. */
  SETTLE_MAX_DROP_M: 400,
} as const;

const READY: WorldLoadCount = { done: 1, total: 1 };

function isDone(count: WorldLoadCount): boolean {
  return count.done >= count.total;
}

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
  // Na viagem (voo rápido, pulo longe, algo cru na tela) basta o que está na tela ficar pronto.
  const travel = load.gate.reason() === 'viagem';
  const view = travel ? (load.view?.() ?? undefined) : undefined;
  const ground = parts.ground.readiness?.(x, z, view) ?? GROUND_WITHOUT_READINESS;
  // Voando, o herói não pisa no chão e os colisores de pedras e troncos ficam desligados.
  const colliders = flying ? READY : ground.colliders;
  return {
    ...ground,
    // A região guardada é da entrada; numa viagem basta o que está na tela.
    region: travel ? READY : (ground.region ?? READY),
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

/** Tudo que está na tela pronto: pedaços, natureza, terreno distante, grama e (andando) chão firme. */
export function isViewClear(ground: WorldGroundReadiness, flying: boolean): boolean {
  return (
    isDone(ground.terrain) &&
    (flying || isDone(ground.colliders)) &&
    // Andando, só buraco no terreno distante conta; voando alto, troca de tile também aparece.
    (flying ? ground.horizon : (ground.horizonWhole ?? ground.horizon)) &&
    ground.sceneryPending === 0 &&
    isDone(ground.grass)
  );
}

/**
 * Algo ainda cru na tela (pedaço sem montar, árvore sem desenhar, buraco ou
 * sobreposição no terreno distante, grama faltando) por mais que um instante:
 * abre o carregamento em vez de mostrar o cenário com defeito.
 */
export function holdIfViewDefective(parts: WorldFrameParts, flying: boolean, nowMs: number): void {
  const load = parts.load;
  const watch = load?.viewWatch;
  if (!load || !watch || !parts.ground.readiness) return;
  if (load.gate.holding()) {
    watch.defectSinceMs = null;
    return;
  }
  watch.frame += 1;
  if (watch.frame % WORLD_VIEW_WATCH.CHECK_EVERY_FRAMES !== 0) return;
  if (nowMs - load.gate.lastGiveUpMs() < WORLD_VIEW_WATCH.AFTER_GIVE_UP_MS) return;
  const view = load.view?.();
  if (!view) return;
  const { x, z } = parts.character.feetPosition();
  if (isViewClear(parts.ground.readiness(x, z, view), flying)) {
    watch.defectSinceMs = null;
    return;
  }
  watch.defectSinceMs ??= nowMs;
  if (nowMs - watch.defectSinceMs < WORLD_VIEW_WATCH.DEFECT_GRACE_MS) return;
  watch.defectSinceMs = null;
  load.gate.hold('viagem', nowMs);
}
