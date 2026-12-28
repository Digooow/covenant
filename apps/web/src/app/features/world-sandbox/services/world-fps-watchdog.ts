import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { Scene } from '@babylonjs/core/scene';
import type { CpuPressureLevel } from './world-chunk-streamer.model';

export const WORLD_WATCHDOG_RULES = {
  WARMUP_MS: 6_000,
  WINDOW_MS: 4_000,
  LOW_FPS_SCALE_THRESHOLD: 40,
  CRITICAL_FPS_DOWNGRADE_THRESHOLD: 20,
  RECOVER_FPS_THRESHOLD: 56,
  SCALE_STEP: 0.15,
  MAX_SCALE_MULTIPLIER: 1.4,
  COOLDOWN_MS: 10_000,
} as const;

export interface WorldFpsWatchdogOptions {
  readonly baseScalingLevel: number;
  readonly applyScalingLevel: (level: number) => void;
  readonly onDowngradeTier?: () => void;
  readonly readCpuPressure?: () => CpuPressureLevel;
}

export interface WorldFpsWatchdog {
  readonly recordFrame: (dtMs: number, nowMs: number) => void;
  readonly currentScalingLevel: () => number;
  readonly reset: (nowMs?: number) => void;
}

interface WatchdogMutableState {
  currentLevel: number;
  lastActionMs: number;
  downgradeTriggered: boolean;
}

function evaluateWatchdogWindow(
  avgFps: number,
  nowMs: number,
  limits: { readonly minLevel: number; readonly maxLevel: number },
  state: WatchdogMutableState,
  options: WorldFpsWatchdogOptions,
): void {
  if (nowMs - state.lastActionMs < WORLD_WATCHDOG_RULES.COOLDOWN_MS) return;
  const pressure = options.readCpuPressure?.() ?? 'unavailable';
  const applyScale = (next: number) => {
    const clamped = Number(Math.min(limits.maxLevel, Math.max(limits.minLevel, next)).toFixed(3));
    if (clamped === state.currentLevel) return;
    state.currentLevel = clamped;
    state.lastActionMs = nowMs;
    options.applyScalingLevel(clamped);
  };
  if (
    (avgFps < WORLD_WATCHDOG_RULES.LOW_FPS_SCALE_THRESHOLD || pressure === 'critical') &&
    state.currentLevel < limits.maxLevel
  ) {
    applyScale(state.currentLevel + WORLD_WATCHDOG_RULES.SCALE_STEP);
    return;
  }
  if (
    avgFps < WORLD_WATCHDOG_RULES.CRITICAL_FPS_DOWNGRADE_THRESHOLD &&
    state.currentLevel >= limits.maxLevel &&
    !state.downgradeTriggered
  ) {
    state.downgradeTriggered = true;
    state.lastActionMs = nowMs;
    options.onDowngradeTier?.();
    return;
  }
  if (
    avgFps >= WORLD_WATCHDOG_RULES.RECOVER_FPS_THRESHOLD &&
    pressure !== 'serious' &&
    pressure !== 'critical' &&
    state.currentLevel > limits.minLevel
  ) {
    applyScale(state.currentLevel - WORLD_WATCHDOG_RULES.SCALE_STEP);
  }
}

export function createWorldFpsWatchdog(options: WorldFpsWatchdogOptions): WorldFpsWatchdog {
  const minLevel = Math.max(0.5, options.baseScalingLevel);
  const maxLevel = Number((minLevel * WORLD_WATCHDOG_RULES.MAX_SCALE_MULTIPLIER).toFixed(3));
  const state: WatchdogMutableState = {
    currentLevel: minLevel,
    lastActionMs: Number.NEGATIVE_INFINITY,
    downgradeTriggered: false,
  };
  let startedAtMs: number | null = null;
  let windowFrames = 0;
  let windowSumMs = 0;
  let windowStartMs = 0;

  return {
    recordFrame: (dtMs, nowMs) => {
      if (!Number.isFinite(dtMs) || dtMs <= 0 || dtMs > 1_000) return;
      if (startedAtMs === null) {
        startedAtMs = nowMs;
        windowStartMs = nowMs;
        return;
      }
      if (nowMs - startedAtMs < WORLD_WATCHDOG_RULES.WARMUP_MS) {
        windowStartMs = nowMs;
        return;
      }
      windowFrames += 1;
      windowSumMs += Math.min(dtMs, 1_000);
      if (nowMs - windowStartMs < WORLD_WATCHDOG_RULES.WINDOW_MS) return;
      const avgMs = windowSumMs / Math.max(1, windowFrames);
      const avgFps = avgMs > 0 ? 1_000 / avgMs : 60;
      windowFrames = 0;
      windowSumMs = 0;
      windowStartMs = nowMs;
      evaluateWatchdogWindow(avgFps, nowMs, { minLevel, maxLevel }, state, options);
    },
    currentScalingLevel: () => state.currentLevel,
    reset: (nowMs = performance.now()) => {
      startedAtMs = nowMs;
      windowStartMs = nowMs;
      windowFrames = 0;
      windowSumMs = 0;
      state.lastActionMs = Number.NEGATIVE_INFINITY;
      state.downgradeTriggered = false;
    },
  };
}

/**
 * Só mede depois que o mundo abre: durante o carregamento o FPS é baixo por
 * natureza e rebaixaria o tier (remontando tudo) antes de o jogador entrar.
 */
export function attachWorldFpsWatchdog(
  engine: AbstractEngine,
  scene: Scene,
  onAutoDowngrade?: () => void,
  load?: { readonly gate: { readonly holding: () => boolean } },
  readCpuPressure?: () => CpuPressureLevel,
): void {
  const watchdog = createWorldFpsWatchdog({
    baseScalingLevel: engine.getHardwareScalingLevel(),
    applyScalingLevel: (level) => engine.setHardwareScalingLevel(level),
    onDowngradeTier: onAutoDowngrade,
    readCpuPressure,
  });
  let lastTickMs = performance.now();
  let wasLoading = true;
  const observer = scene.onAfterRenderObservable.add(() => {
    const now = performance.now();
    const loading = load?.gate.holding() ?? false;
    if (loading) {
      wasLoading = true;
    } else if (wasLoading) {
      wasLoading = false;
      watchdog.reset(now);
    } else {
      watchdog.recordFrame(now - lastTickMs, now);
    }
    lastTickMs = now;
  });
  scene.onDisposeObservable.addOnce(() => scene.onAfterRenderObservable.remove(observer));
}

/** Teto térmico suave (~74 Hz): em 60 Hz não pula quadro; em 120–240 Hz evita fritar a GPU. */
export const MIN_THERMAL_FRAME_MS = 13.5;

export function createThermalRenderFrame(scene: Scene): () => void {
  let lastRenderedAtMs = Number.NEGATIVE_INFINITY;
  return () => {
    const now = performance.now();
    const elapsed = now - lastRenderedAtMs;
    if (elapsed > 0 && elapsed < MIN_THERMAL_FRAME_MS) return;
    lastRenderedAtMs = now;
    scene.render();
  };
}
