import type { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { bindCanvasSecondaryClick } from './canvas-pointer.util';

export interface StageOrbitState {
  autoRotate: boolean;
  reducedMotion: boolean;
  orbitAngle: number;
  orbitPitch: number;
  cameraRadius: number;
  dragging: boolean;
  lastPointerX: number;
  lastPointerY: number;
  disposed: boolean;
  rafId: number | null;
  lastFrameMs: number;
  fpsWindowStart: number;
  fpsFrames: number;
  lowFpsReported: boolean;
}

export function createStageOrbitState(params: {
  readonly autoRotate: boolean;
  readonly reducedMotion: boolean;
  readonly orbitPitch?: number;
  readonly cameraRadius?: number;
}): StageOrbitState {
  const now = performance.now();
  return {
    autoRotate: params.autoRotate,
    reducedMotion: params.reducedMotion,
    orbitAngle: 0,
    orbitPitch: params.orbitPitch ?? 0.16,
    cameraRadius: params.cameraRadius ?? 3.65,
    dragging: false,
    lastPointerX: 0,
    lastPointerY: 0,
    disposed: false,
    rafId: null,
    lastFrameMs: now,
    fpsWindowStart: now,
    fpsFrames: 0,
    lowFpsReported: false,
  };
}

const STAGE_RIGHT_CLICK_MAX_DRAG_PX = 12;

function bindPointerAndWheel(params: {
  readonly canvas: HTMLCanvasElement;
  readonly state: StageOrbitState;
  readonly minRadius: number;
  readonly maxRadius: number;
  readonly onSecondaryClick?: () => void;
}): () => void {
  const { canvas, state, minRadius, maxRadius, onSecondaryClick } = params;
  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType !== 'touch' && event.button !== 0) return;
    state.dragging = true;
    state.lastPointerX = event.clientX;
    state.lastPointerY = event.clientY;
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!state.dragging) return;
    state.orbitAngle += (event.clientX - state.lastPointerX) * 0.012;
    state.orbitPitch = Math.max(
      -0.35,
      Math.min(0.55, state.orbitPitch + (event.clientY - state.lastPointerY) * 0.008),
    );
    state.lastPointerX = event.clientX;
    state.lastPointerY = event.clientY;
  };
  const onPointerUp = (event: PointerEvent) => {
    if (event.pointerType === 'touch' || event.button === 0) state.dragging = false;
  };
  const onDragCancel = () => {
    state.dragging = false;
  };
  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    state.cameraRadius = Math.max(
      minRadius,
      Math.min(maxRadius, state.cameraRadius + event.deltaY * 0.002),
    );
  };
  const unbindSecondaryClick = onSecondaryClick
    ? bindCanvasSecondaryClick({
        canvas,
        maxDragPx: STAGE_RIGHT_CLICK_MAX_DRAG_PX,
        canStart: () => !state.dragging,
        onSecondaryClick,
      })
    : () => undefined;
  canvas.addEventListener('pointerdown', onPointerDown);
  globalThis.addEventListener('pointermove', onPointerMove);
  globalThis.addEventListener('pointerup', onPointerUp);
  globalThis.addEventListener('pointercancel', onDragCancel);
  globalThis.addEventListener('blur', onDragCancel);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  return () => {
    unbindSecondaryClick();
    canvas.removeEventListener('pointerdown', onPointerDown);
    globalThis.removeEventListener('pointermove', onPointerMove);
    globalThis.removeEventListener('pointerup', onPointerUp);
    globalThis.removeEventListener('pointercancel', onDragCancel);
    globalThis.removeEventListener('blur', onDragCancel);
    canvas.removeEventListener('wheel', onWheel);
  };
}

export function bindStageCanvasListeners(params: {
  readonly canvas: HTMLCanvasElement;
  readonly state: StageOrbitState;
  readonly minRadius: number;
  readonly maxRadius: number;
  readonly onSecondaryClick?: () => void;
  readonly onVisibilityResume: () => void;
  readonly onContextLost: () => void;
  readonly onResize: () => void;
}): () => void {
  const {
    canvas,
    state,
    minRadius,
    maxRadius,
    onSecondaryClick,
    onVisibilityResume,
    onContextLost,
    onResize,
  } = params;
  const unbindInput = bindPointerAndWheel({
    canvas,
    state,
    minRadius,
    maxRadius,
    onSecondaryClick,
  });

  const onVisibilityChange = () => {
    if (document.hidden && state.rafId !== null) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
      return;
    }
    onVisibilityResume();
  };
  const handleContextLost = (event: Event) => {
    event.preventDefault();
    if (state.rafId !== null) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    onContextLost();
  };

  canvas.addEventListener('webglcontextlost', handleContextLost);
  document.addEventListener('visibilitychange', onVisibilityChange);
  globalThis.addEventListener('resize', onResize, { passive: true });
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null;
  if (observer) {
    observer.observe(canvas);
    if (canvas.parentElement) observer.observe(canvas.parentElement);
  }

  return () => {
    observer?.disconnect();
    unbindInput();
    globalThis.removeEventListener('resize', onResize);
    canvas.removeEventListener('webglcontextlost', handleContextLost);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };
}

const FPS_WATCHDOG_GRACE_MS = 1500;

export function restartStageFpsWatchdog(state: StageOrbitState, now: number): void {
  state.fpsWindowStart = now + FPS_WATCHDOG_GRACE_MS;
  state.fpsFrames = 0;
}

export function advanceStageFpsWatchdog(
  state: StageOrbitState,
  now: number,
  onLowFps: () => void,
): void {
  if (now < state.fpsWindowStart) return;
  state.fpsFrames += 1;
  if (state.lowFpsReported || now - state.fpsWindowStart < 3000) return;
  const avgFps = (state.fpsFrames * 1000) / (now - state.fpsWindowStart);
  if (avgFps < 35) {
    state.lowFpsReported = true;
    onLowFps();
  }
  state.fpsWindowStart = now;
  state.fpsFrames = 0;
}

const ORBIT_TARGET_SCRATCH = new Vector3(0, 0, 0);

export function applyCameraOrbit(
  camera: FreeCamera,
  state: StageOrbitState,
  targetY: number,
): void {
  const horiz = Math.cos(state.orbitPitch) * state.cameraRadius;
  camera.position.set(
    Math.sin(state.orbitAngle) * horiz,
    targetY + Math.sin(state.orbitPitch) * state.cameraRadius,
    Math.cos(state.orbitAngle) * horiz,
  );
  ORBIT_TARGET_SCRATCH.set(0, targetY, 0);
  camera.setTarget(ORBIT_TARGET_SCRATCH);
}

export function startStageRafLoop(params: {
  readonly state: StageOrbitState;
  readonly renderFrame: (now: number) => void;
}) {
  const { state, renderFrame } = params;
  const loop = (now: number) => {
    if (state.disposed || document.hidden) {
      state.rafId = null;
      return;
    }
    renderFrame(now);
    state.rafId = requestAnimationFrame(loop);
  };
  return () => {
    if (state.disposed || state.rafId !== null || document.hidden) return;
    state.lastFrameMs = performance.now();
    state.fpsWindowStart = state.lastFrameMs;
    state.fpsFrames = 0;
    state.rafId = requestAnimationFrame(loop);
  };
}

export function createBaseOrbitControls(params: {
  readonly state: StageOrbitState;
  readonly renderFrame: (now: number) => void;
  readonly defaultPitch: number;
  readonly defaultRadius: number;
  readonly resize: () => void;
}) {
  const { state, renderFrame, defaultPitch, defaultRadius, resize } = params;
  return {
    setAutoRotate: (enabled: boolean) => {
      state.autoRotate = enabled;
    },
    setReducedMotion: (reduced: boolean) => {
      state.reducedMotion = reduced;
    },
    nudgeOrbit: (deltaRad: number) => {
      state.orbitAngle += deltaRad;
      renderFrame(performance.now());
    },
    resetCamera: () => {
      state.orbitAngle = 0;
      state.orbitPitch = defaultPitch;
      state.cameraRadius = defaultRadius;
      state.lastFrameMs = performance.now();
      renderFrame(state.lastFrameMs);
    },
    resize,
  };
}
