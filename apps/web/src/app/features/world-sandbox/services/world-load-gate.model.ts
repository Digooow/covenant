import type {
  WorldLoadProgress,
  WorldLoadReason,
  WorldLoadStageId,
  WorldLoadStageProgress,
} from '../../../core/engine-ports/world-sandbox.port';
import {
  type WorldLoadTimes,
  createLoadTimes,
  describeLoadTimes,
  recordStageTimes,
  restartLoadTimes,
} from './world-load-timing.model';

export interface WorldLoadCount {
  readonly done: number;
  readonly total: number;
}

/** Etapas montadas antes do primeiro quadro (física, modelo do herói, modelos da natureza). */
export type WorldMountStage = 'physics' | 'hero' | 'nature';

/** O que falta no mundo em volta do herói, lido a cada quadro enquanto a tela segura o jogo. */
export interface WorldLoadReadiness {
  readonly position: boolean;
  readonly terrain: WorldLoadCount;
  readonly colliders: WorldLoadCount;
  readonly horizon: boolean;
  /** Região guardada na memória em volta (entrada); pronta de cara nas viagens. */
  readonly region: WorldLoadCount;
  /** Regiões de árvores, pedras e plantas ainda por montar (conta regressiva). */
  readonly sceneryPending: number;
  readonly grass: WorldLoadCount;
  readonly textures: WorldLoadCount;
  readonly shaders: WorldLoadCount;
}

export const WORLD_LOAD_STAGE_LABELS: Readonly<Record<WorldLoadStageId, string>> = {
  physics: 'Física',
  hero: 'Seu personagem',
  nature: 'Modelos da natureza',
  position: 'Sua posição no mundo',
  terrain: 'Terreno em volta',
  colliders: 'Chão firme sob os pés',
  horizon: 'Terreno distante',
  region: 'Região guardada em volta',
  scenery: 'Árvores, pedras e plantas',
  grass: 'Grama',
  textures: 'Texturas',
  shaders: 'Efeitos visuais',
};

const STAGE_ORDER = Object.keys(WORLD_LOAD_STAGE_LABELS) as readonly WorldLoadStageId[];

export const WORLD_LOAD_LIMITS = {
  /** Quadros seguidos com tudo pronto antes de soltar (trabalho novo pode surgir no quadro seguinte). */
  SETTLE_TICKS: 4,
  /** Sem nenhuma etapa andar por este tempo, solta e avisa no console (algo travou). */
  STALL_MS: 15_000,
  /** Teto da entrada para pessoas: um pedaço que nunca chega não prende o jogo para sempre. */
  ENTRY_MAX_MS: 120_000,
  TRAVEL_MAX_MS: 45_000,
  /** Navegador de teste do CI (sem placa de vídeo): segura pouco para os testes não estourarem. */
  AUTOMATED_MAX_MS: 6_000,
  PROGRESS_EMIT_MS: 120,
} as const;

export interface WorldLoadGate {
  readonly markMounted: (stage: WorldMountStage) => void;
  readonly holding: () => boolean;
  readonly hold: (reason: WorldLoadReason, nowMs: number) => void;
  /** `'released'` só no quadro em que solta; `'holding'` enquanto segura; `'idle'` fora do carregamento. */
  readonly tick: (readiness: WorldLoadReadiness, nowMs: number) => 'holding' | 'released' | 'idle';
  readonly progress: () => WorldLoadProgress;
  readonly reason: () => WorldLoadReason;
  /** Quando o último carregamento soltou sem terminar (travou ou bateu no teto). */
  readonly lastGiveUpMs: () => number;
}

export interface WorldLoadGateOptions {
  readonly automated: boolean;
  readonly startedAtMs: number;
  readonly onProgress?: (progress: WorldLoadProgress) => void;
  /** Relógio para as etapas montadas antes do primeiro quadro (física, herói, natureza). */
  readonly now?: () => number;
}

const MOUNTED_COUNT: WorldLoadCount = { done: 1, total: 1 };
const PENDING_COUNT: WorldLoadCount = { done: 0, total: 1 };

function flag(ready: boolean): WorldLoadCount {
  return ready ? MOUNTED_COUNT : PENDING_COUNT;
}

function countDown(pending: number, peak: number): WorldLoadCount {
  return peak <= 0 ? MOUNTED_COUNT : { done: Math.max(0, peak - pending), total: peak };
}

function isDone(count: WorldLoadCount): boolean {
  return count.done >= count.total;
}

function stageFraction(count: WorldLoadCount): number {
  return count.total <= 0 ? 1 : Math.min(1, count.done / count.total);
}

export function maxHoldMs(reason: WorldLoadReason, automated: boolean): number {
  if (automated) return WORLD_LOAD_LIMITS.AUTOMATED_MAX_MS;
  return reason === 'entrada' ? WORLD_LOAD_LIMITS.ENTRY_MAX_MS : WORLD_LOAD_LIMITS.TRAVEL_MAX_MS;
}

interface GateState {
  holding: boolean;
  reason: WorldLoadReason;
  startedAtMs: number;
  lastChangeMs: number;
  lastEmitMs: number;
  stableTicks: number;
  sceneryPeak: number;
  signature: string;
  gaveUpAtMs: number;
  lastNowMs: number;
  readonly times: WorldLoadTimes;
  counts: Record<WorldLoadStageId, WorldLoadCount>;
  readonly mounted: Set<WorldMountStage>;
}

function mountedCounts(
  mounted: ReadonlySet<WorldMountStage>,
): Record<WorldMountStage, WorldLoadCount> {
  return {
    physics: flag(mounted.has('physics')),
    hero: flag(mounted.has('hero')),
    nature: flag(mounted.has('nature')),
  };
}

function initialCounts(
  mounted: ReadonlySet<WorldMountStage>,
): Record<WorldLoadStageId, WorldLoadCount> {
  const pending = Object.fromEntries(STAGE_ORDER.map((id) => [id, PENDING_COUNT])) as Record<
    WorldLoadStageId,
    WorldLoadCount
  >;
  return { ...pending, ...mountedCounts(mounted) };
}

function readinessCounts(
  state: GateState,
  readiness: WorldLoadReadiness,
): Record<WorldLoadStageId, WorldLoadCount> {
  state.sceneryPeak = Math.max(state.sceneryPeak, readiness.sceneryPending);
  return {
    ...mountedCounts(state.mounted),
    position: flag(readiness.position),
    terrain: readiness.terrain,
    colliders: readiness.colliders,
    horizon: flag(readiness.horizon),
    region: readiness.region,
    scenery: countDown(readiness.sceneryPending, state.sceneryPeak),
    grass: readiness.grass,
    textures: readiness.textures,
    shaders: readiness.shaders,
  };
}

function toProgress(state: GateState): WorldLoadProgress {
  const stages: WorldLoadStageProgress[] = STAGE_ORDER.map((id) => ({
    id,
    label: WORLD_LOAD_STAGE_LABELS[id],
    done: Math.min(state.counts[id].done, state.counts[id].total),
    total: state.counts[id].total,
  }));
  const fraction = stages.reduce((sum, stage) => sum + stageFraction(stage), 0) / stages.length;
  return {
    reason: state.reason,
    holding: state.holding,
    fraction,
    stages,
    elapsedMs: Math.max(0, state.lastNowMs - state.startedAtMs),
  };
}

function signatureOf(counts: Record<WorldLoadStageId, WorldLoadCount>): string {
  return STAGE_ORDER.map((id) => `${counts[id].done}/${counts[id].total}`).join(',');
}

function stalledStages(state: GateState): string {
  return STAGE_ORDER.filter((id) => !isDone(state.counts[id])).join(', ');
}

/** Lê o mundo e diz se já pode soltar: tudo pronto por alguns quadros, travado ou no teto. */
function shouldRelease(
  state: GateState,
  readiness: WorldLoadReadiness,
  nowMs: number,
  automated: boolean,
): boolean {
  state.counts = readinessCounts(state, readiness);
  recordStageTimes(state.times, state.counts, nowMs);
  const signature = signatureOf(state.counts);
  if (signature !== state.signature) {
    state.signature = signature;
    state.lastChangeMs = nowMs;
  }
  const allDone = STAGE_ORDER.every((id) => isDone(state.counts[id]));
  state.stableTicks = allDone ? state.stableTicks + 1 : 0;
  const settled = state.stableTicks >= WORLD_LOAD_LIMITS.SETTLE_TICKS;
  if (!settled && hasGivenUp(state, nowMs, automated)) {
    console.warn(`[WorldLoad] Liberado sem terminar: ${stalledStages(state)}.`);
    state.gaveUpAtMs = nowMs;
    return true;
  }
  if (settled) {
    const summary = describeLoadTimes(state.times, WORLD_LOAD_STAGE_LABELS, nowMs);
    console.info(
      `[WorldLoad] ${state.reason === 'entrada' ? 'Entrada' : 'Viagem'} pronta ${summary}.`,
    );
  }
  return settled;
}

function hasGivenUp(state: GateState, nowMs: number, automated: boolean): boolean {
  const stalled = nowMs - state.lastChangeMs >= WORLD_LOAD_LIMITS.STALL_MS;
  return stalled || nowMs - state.startedAtMs >= maxHoldMs(state.reason, automated);
}

/**
 * Tela de carregamento do mundo: segura o jogo até chão, colisores, natureza,
 * grama, texturas e shaders em volta do herói estarem prontos, com o progresso
 * real de cada etapa. Tem teto de tempo e solta se tudo parar de andar.
 */
export function createWorldLoadGate(options: WorldLoadGateOptions): WorldLoadGate {
  const mounted = new Set<WorldMountStage>();
  const state: GateState = {
    holding: true,
    reason: 'entrada',
    startedAtMs: options.startedAtMs,
    lastChangeMs: options.startedAtMs,
    lastEmitMs: Number.NEGATIVE_INFINITY,
    stableTicks: 0,
    sceneryPeak: 0,
    signature: '',
    gaveUpAtMs: Number.NEGATIVE_INFINITY,
    lastNowMs: options.startedAtMs,
    times: createLoadTimes(options.startedAtMs),
    counts: initialCounts(mounted),
    mounted,
  };
  const clock = options.now ?? (() => performance.now());
  const emit = (nowMs: number, force: boolean) => {
    state.lastNowMs = Math.max(state.lastNowMs, nowMs);
    if (!force && nowMs - state.lastEmitMs < WORLD_LOAD_LIMITS.PROGRESS_EMIT_MS) return;
    state.lastEmitMs = nowMs;
    options.onProgress?.(toProgress(state));
  };
  return {
    markMounted: (stage) => {
      mounted.add(stage);
      state.counts = { ...state.counts, ...mountedCounts(mounted) };
      const nowMs = clock();
      recordStageTimes(state.times, mountedCounts(mounted), nowMs);
      emit(nowMs, true);
    },
    holding: () => state.holding,
    hold: (reason, nowMs) => {
      // No navegador de teste do CI as viagens não seguram: lá o mapa demora e o voo pararia.
      if (state.holding || (options.automated && reason === 'viagem')) return;
      Object.assign(state, {
        holding: true,
        reason,
        startedAtMs: nowMs,
        lastChangeMs: nowMs,
        stableTicks: 0,
        sceneryPeak: 0,
        signature: '',
      });
      restartLoadTimes(state.times, nowMs);
      emit(nowMs, true);
    },
    tick: (readiness, nowMs) => {
      if (!state.holding) return 'idle';
      const released = shouldRelease(state, readiness, nowMs, options.automated);
      if (released) state.holding = false;
      emit(nowMs, released);
      return released ? 'released' : 'holding';
    },
    progress: () => toProgress(state),
    reason: () => state.reason,
    lastGiveUpMs: () => state.gaveUpAtMs,
  };
}
