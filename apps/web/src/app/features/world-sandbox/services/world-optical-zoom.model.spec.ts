import { describe, expect, it } from 'vitest';
import {
  OPTICAL_ZOOM,
  createOpticalZoomState,
  cycleOpticalZoom,
  fovRadForZoom,
  nextOpticalZoomFactor,
  setOpticalZoomLevel,
  stepOpticalZoom,
} from './world-optical-zoom.model';

describe('world optical zoom model (MEL-61)', () => {
  it('starts at 1x and cycles cleanly 1x -> 2x -> 4x -> 1x', () => {
    const state = createOpticalZoomState();
    expect(state).toEqual({ levelIndex: 0, targetFactor: 1, currentFactor: 1 });
    expect(cycleOpticalZoom(state)).toBe(2);
    expect(cycleOpticalZoom(state)).toBe(4);
    expect(cycleOpticalZoom(state)).toBe(1);
    expect(state.levelIndex).toBe(0);
    expect(nextOpticalZoomFactor(1)).toBe(2);
    expect(nextOpticalZoomFactor(2)).toBe(4);
    expect(nextOpticalZoomFactor(4)).toBe(1);
    expect(nextOpticalZoomFactor(99)).toBe(1);
  });

  it('snaps explicit zoom factors to the nearest supported level and guards invalid values', () => {
    const state = createOpticalZoomState();
    expect(setOpticalZoomLevel(state, 2)).toBe(2);
    expect(state.levelIndex).toBe(1);
    expect(setOpticalZoomLevel(state, 3.6)).toBe(4);
    expect(state.levelIndex).toBe(2);
    expect(setOpticalZoomLevel(state, -3)).toBe(OPTICAL_ZOOM.DEFAULT_FACTOR);
    expect(setOpticalZoomLevel(state, Number.NaN)).toBe(OPTICAL_ZOOM.DEFAULT_FACTOR);
    expect(setOpticalZoomLevel(state, Number.POSITIVE_INFINITY)).toBe(OPTICAL_ZOOM.DEFAULT_FACTOR);
  });

  it('smoothly interpolates currentFactor toward targetFactor in place without snapping early', () => {
    const state = createOpticalZoomState();
    setOpticalZoomLevel(state, 4);
    const first = stepOpticalZoom(state, 0.05);
    expect(first).toBeGreaterThan(1);
    expect(first).toBeLessThan(4);
    expect(stepOpticalZoom(state, 0)).toBe(first);
    expect(stepOpticalZoom(state, -1)).toBe(first);
    for (let i = 0; i < 40; i++) stepOpticalZoom(state, 0.05);
    expect(state.currentFactor).toBe(4);
  });

  it('computes exact optical magnification FOV from base FOV and zoom factor', () => {
    const baseFov = (45 * Math.PI) / 180;
    expect(fovRadForZoom(baseFov, 1)).toBeCloseTo(baseFov, 8);
    expect(fovRadForZoom(baseFov, 0)).toBeCloseTo(baseFov, 8);
    expect(fovRadForZoom(baseFov, Number.NaN)).toBeCloseTo(baseFov, 8);

    const tanHalf1x = Math.tan(baseFov / 2);
    expect(Math.tan(fovRadForZoom(baseFov, 2) / 2)).toBeCloseTo(tanHalf1x / 2, 8);
    expect(Math.tan(fovRadForZoom(baseFov, 4) / 2)).toBeCloseTo(tanHalf1x / 4, 8);
  });
});
