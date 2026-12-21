import {
  advanceStageFpsWatchdog,
  bindStageCanvasListeners,
  createBaseOrbitControls,
  createStageOrbitState,
  restartStageFpsWatchdog,
  startStageRafLoop,
} from './stage-orbit.util';

function pointerEvent(
  type: string,
  init: { button: number; clientX: number; clientY: number; pointerType?: string },
): PointerEvent {
  const event = new MouseEvent(type, {
    button: init.button,
    clientX: init.clientX,
    clientY: init.clientY,
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperties(event, {
    pointerId: { value: 1 },
    pointerType: { value: init.pointerType ?? 'mouse' },
  });
  return event as PointerEvent;
}

describe('stage fps watchdog', () => {
  it('reports low fps after a slow three-second window', () => {
    const state = createStageOrbitState({ autoRotate: false, reducedMotion: true });
    state.fpsWindowStart = 0;
    const onLowFps = vi.fn();
    advanceStageFpsWatchdog(state, 3_100, onLowFps);
    expect(onLowFps).toHaveBeenCalledTimes(1);
  });

  it('ignores the stall of loading a character once the window restarts', () => {
    const state = createStageOrbitState({ autoRotate: false, reducedMotion: true });
    state.fpsWindowStart = 0;
    const onLowFps = vi.fn();
    advanceStageFpsWatchdog(state, 2_900, onLowFps);
    restartStageFpsWatchdog(state, 2_900);
    advanceStageFpsWatchdog(state, 4_000, onLowFps);
    for (let frame = 1; frame <= 260; frame += 1) {
      advanceStageFpsWatchdog(state, 4_400 + frame * 16, onLowFps);
    }
    expect(onLowFps).not.toHaveBeenCalled();
  });
});

describe('stage orbit pointer and right-click controls', () => {
  it('orbits on primary drag, ignores right-drag, and triggers reset+toggle on right-click', () => {
    const canvas = document.createElement('canvas');
    const state = createStageOrbitState({
      autoRotate: true,
      reducedMotion: false,
      orbitPitch: 0.08,
      cameraRadius: 5.15,
    });
    const renderFrame = vi.fn();
    const controls = createBaseOrbitControls({
      state,
      renderFrame,
      defaultPitch: 0.08,
      defaultRadius: 5.15,
      resize: vi.fn(),
    });
    const cleanup = bindStageCanvasListeners({
      canvas,
      state,
      minRadius: 3.2,
      maxRadius: 6.8,
      onSecondaryClick: () => {
        controls.setAutoRotate(!state.autoRotate);
        controls.resetCamera();
      },
      onVisibilityResume: vi.fn(),
      onContextLost: vi.fn(),
      onResize: vi.fn(),
    });

    canvas.dispatchEvent(pointerEvent('pointerdown', { button: 0, clientX: 100, clientY: 100 }));
    expect(state.dragging).toBe(true);
    globalThis.dispatchEvent(
      pointerEvent('pointermove', { button: 0, clientX: 150, clientY: 120 }),
    );
    expect(state.orbitAngle).toBeGreaterThan(0);
    expect(state.orbitPitch).toBeGreaterThan(0.08);
    globalThis.dispatchEvent(pointerEvent('pointerup', { button: 0, clientX: 150, clientY: 120 }));
    expect(state.dragging).toBe(false);

    const ctxEvent = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    canvas.dispatchEvent(ctxEvent);
    expect(ctxEvent.defaultPrevented).toBe(true);

    canvas.dispatchEvent(pointerEvent('pointerdown', { button: 2, clientX: 100, clientY: 100 }));
    expect(state.dragging).toBe(false);
    canvas.dispatchEvent(pointerEvent('pointerup', { button: 2, clientX: 100, clientY: 100 }));
    expect(state.autoRotate).toBe(false);
    expect(state.orbitAngle).toBeCloseTo(0);
    expect(state.orbitPitch).toBeCloseTo(0.08);
    expect(state.cameraRadius).toBeCloseTo(5.15);

    canvas.dispatchEvent(pointerEvent('pointerdown', { button: 2, clientX: 100, clientY: 100 }));
    globalThis.dispatchEvent(
      pointerEvent('pointermove', { button: 2, clientX: 160, clientY: 100 }),
    );
    canvas.dispatchEvent(pointerEvent('pointerup', { button: 2, clientX: 160, clientY: 100 }));
    expect(state.autoRotate).toBe(false);

    canvas.dispatchEvent(pointerEvent('pointerdown', { button: 2, clientX: 100, clientY: 100 }));
    canvas.dispatchEvent(pointerEvent('pointerup', { button: 2, clientX: 100, clientY: 100 }));
    expect(state.autoRotate).toBe(true);

    cleanup();
  });

  it('pauses the rAF loop when idle and wakes on restart', () => {
    const callbacks: FrameRequestCallback[] = [];
    const rafSpy = vi
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockImplementation((cb) => callbacks.push(cb));
    try {
      const state = createStageOrbitState({ autoRotate: false, reducedMotion: true });
      let keepRunning = false;
      const renderFrame = vi.fn();
      const startLoop = startStageRafLoop({
        state,
        renderFrame,
        shouldContinue: () => keepRunning,
      });

      startLoop();
      expect(rafSpy).toHaveBeenCalledTimes(1);
      callbacks.shift()?.(16);
      expect(renderFrame).toHaveBeenCalledTimes(1);
      expect(state.rafId).toBeNull();
      expect(rafSpy).toHaveBeenCalledTimes(1);

      keepRunning = true;
      startLoop();
      callbacks.shift()?.(32);
      expect(rafSpy).toHaveBeenCalledTimes(3);
    } finally {
      rafSpy.mockRestore();
    }
  });
});
