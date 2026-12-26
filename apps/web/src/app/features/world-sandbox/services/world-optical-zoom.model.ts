import { WORLD_LONG_RANGE } from '@covenant/shared';

/**
 * Máquina de estados de zoom óptico "Olhos de Águia" (MEL-61).
 * Reutiliza o mesmo objeto `OpticalZoomState` por frame (zero alocações no render loop).
 */
export const OPTICAL_ZOOM = {
  LEVELS: WORLD_LONG_RANGE.OPTICAL_ZOOM_LEVELS,
  DEFAULT_FACTOR: 1,
  SMOOTH_RATE_PER_SEC: 10,
  EPSILON: 1e-4,
} as const;

export interface OpticalZoomState {
  levelIndex: number;
  targetFactor: number;
  currentFactor: number;
}

export function createOpticalZoomState(): OpticalZoomState {
  return {
    levelIndex: 0,
    targetFactor: OPTICAL_ZOOM.LEVELS[0],
    currentFactor: OPTICAL_ZOOM.LEVELS[0],
  };
}

export function cycleOpticalZoom(state: OpticalZoomState): number {
  state.levelIndex = (state.levelIndex + 1) % OPTICAL_ZOOM.LEVELS.length;
  state.targetFactor = OPTICAL_ZOOM.LEVELS[state.levelIndex] ?? OPTICAL_ZOOM.DEFAULT_FACTOR;
  return state.targetFactor;
}

export function setOpticalZoomLevel(state: OpticalZoomState, factor: number): number {
  const safe = Number.isFinite(factor) && factor > 0 ? factor : OPTICAL_ZOOM.DEFAULT_FACTOR;
  const levels = OPTICAL_ZOOM.LEVELS;
  let bestIndex = 0;
  let bestDistance = Math.abs(levels[0] - safe);
  for (let i = 1; i < levels.length; i++) {
    const level = levels[i];
    if (level === undefined) continue;
    const distance = Math.abs(level - safe);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = i;
    }
  }
  state.levelIndex = bestIndex;
  state.targetFactor = levels[bestIndex] ?? OPTICAL_ZOOM.DEFAULT_FACTOR;
  return state.targetFactor;
}

export function stepOpticalZoom(state: OpticalZoomState, dtSec: number): number {
  const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;
  const delta = state.targetFactor - state.currentFactor;
  if (Math.abs(delta) <= OPTICAL_ZOOM.EPSILON) {
    state.currentFactor = state.targetFactor;
    return state.currentFactor;
  }
  const alpha = 1 - Math.exp(-OPTICAL_ZOOM.SMOOTH_RATE_PER_SEC * safeDt);
  state.currentFactor += delta * alpha;
  if (Math.abs(state.targetFactor - state.currentFactor) <= OPTICAL_ZOOM.EPSILON) {
    state.currentFactor = state.targetFactor;
  }
  return state.currentFactor;
}

/**
 * FOV vertical para ampliação óptica exata (`tan(fov / 2) / zoomFactor`),
 * preservando a geometria em perspectiva sem distorção angular.
 */
export function fovRadForZoom(baseFovRad: number, zoomFactor: number): number {
  const safeFactor =
    Number.isFinite(zoomFactor) && zoomFactor > 0 ? zoomFactor : OPTICAL_ZOOM.DEFAULT_FACTOR;
  return 2 * Math.atan(Math.tan(baseFovRad / 2) / safeFactor);
}

export function nextOpticalZoomFactor(currentFactor: number): number {
  const levels: readonly number[] = OPTICAL_ZOOM.LEVELS;
  const index = levels.indexOf(currentFactor);
  const nextIndex = (index + 1) % OPTICAL_ZOOM.LEVELS.length;
  return OPTICAL_ZOOM.LEVELS[nextIndex] ?? OPTICAL_ZOOM.DEFAULT_FACTOR;
}
