import type { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import type { Engine } from '@babylonjs/core/Engines/engine';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { CharacterBodyModel, CharacterKitLook, CharacterOriginKey } from '@covenant/shared';
import { enableStageHavokPhysics } from '../../../core/engine-ports/babylon-physics.util';
import {
  type StageHologramPalette,
  addBabylonStageLights,
  color3FromHexInt,
  createBabylonStageAndCamera,
  createPavilionContactShadow,
  disposeBabylonStage,
  resizeBabylonCanvas,
} from '../../../core/engine-ports/babylon-stage.util';
import type {
  CharacterHologramMediaState,
  CharacterHologramSceneController,
  CharacterHologramSceneOptions,
} from '../../../core/engine-ports/avatar-stage.port';
import {
  type StageOrbitState,
  advanceStageFpsWatchdog,
  restartStageFpsWatchdog,
  applyCameraOrbit,
  bindStageCanvasListeners,
  createBaseOrbitControls,
  createStageOrbitState,
  startStageRafLoop,
} from '../../../core/engine-ports/stage-orbit.util';
import {
  type StudioAvatarRuntime,
  createStudioAvatarRuntime,
  disposeStudioAvatar,
  selectStudioClip,
  showStudioLook,
  syncStudioMotion,
} from './character-hologram-kit.util';

const ORIGIN_ACCENT: Readonly<Record<CharacterOriginKey, number>> = {
  settler: 0xfbbf24,
  harbor: 0x38bdf8,
  highlands: 0xf97316,
};

function resolvePalette(
  body: CharacterBodyModel,
  origin: CharacterOriginKey,
): StageHologramPalette {
  return {
    primary: body === 'female' ? 0x22d3ee : 0x38bdf8,
    secondary: body === 'female' ? 0xa5f3fc : 0x67e8f9,
    accent: ORIGIN_ACCENT[origin],
  };
}

function resolveStageFraming(stageStyle: CharacterHologramSceneOptions['stageStyle']) {
  const isPavilion = stageStyle === 'pavilion';
  return {
    isPavilion,
    defaultPitch: isPavilion ? 0.08 : 0.14,
    defaultRadius: isPavilion ? 5.15 : 3.45,
    targetY: isPavilion ? 0.22 : 0.16,
    minRadius: isPavilion ? 3.2 : 2.1,
    maxRadius: isPavilion ? 6.8 : 4.8,
  };
}

function buildStageObjects(scene: Scene, options: CharacterHologramSceneOptions) {
  const isPavilion = options.stageStyle === 'pavilion';
  const palette = resolvePalette(options.look.bodyModel, options.originKey);
  const rimLight = addBabylonStageLights(
    scene,
    palette.primary,
    isPavilion ? 'pavilion' : 'hologram',
  );
  const modelAnchor = new TransformNode('char-model-anchor', scene);
  if (isPavilion) {
    createPavilionContactShadow(scene);
  }
  return { isPavilion, rimLight, modelAnchor };
}

function createFrameRenderer(params: {
  readonly scene: Scene;
  readonly camera: FreeCamera;
  readonly stage: ReturnType<typeof buildStageObjects>;
  readonly runtime: StudioAvatarRuntime;
  readonly state: StageOrbitState;
  readonly targetY: number;
  readonly onLowFps: () => void;
}) {
  const { scene, camera, stage, runtime, state, targetY, onLowFps } = params;
  return (now: number) => {
    if (state.disposed) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - state.lastFrameMs) / 1000));
    state.lastFrameMs = now;
    const orbitSpeed = stage.isPavilion ? 0.28 : 0.58;
    if (!state.reducedMotion && state.autoRotate && !state.dragging) {
      state.orbitAngle += dt * orbitSpeed;
    }
    syncStudioMotion(runtime, state.reducedMotion);
    applyCameraOrbit(camera, state, targetY);
    scene.render();
    advanceStageFpsWatchdog(state, now, onLowFps);
  };
}

function watchedMediaState(
  state: StageOrbitState,
  options: CharacterHologramSceneOptions,
): (media: CharacterHologramMediaState) => void {
  return (media) => {
    restartStageFpsWatchdog(state, performance.now());
    options.onMediaStateChange?.(media);
  };
}

function applyStagePalette(
  stage: ReturnType<typeof buildStageObjects>,
  body: CharacterBodyModel,
  origin: CharacterOriginKey,
): void {
  const next = resolvePalette(body, origin);
  stage.rimLight.diffuse = color3FromHexInt(next.primary);
}

function presentStageLook(
  runtime: StudioAvatarRuntime,
  look: CharacterKitLook,
  state: StageOrbitState,
  options: CharacterHologramSceneOptions,
): void {
  void showStudioLook({
    runtime,
    look,
    isDisposed: () => state.disposed,
    onMediaState: watchedMediaState(state, options),
  });
}

function buildController(params: {
  readonly options: CharacterHologramSceneOptions;
  readonly scene: Scene;
  readonly engine: Engine;
  readonly stage: ReturnType<typeof buildStageObjects>;
  readonly runtime: StudioAvatarRuntime;
  readonly state: StageOrbitState;
  readonly controls: ReturnType<typeof createBaseOrbitControls>;
  readonly cleanupListeners: () => void;
}): CharacterHologramSceneController {
  const { options, scene, engine, stage, runtime, state, controls, cleanupListeners } = params;
  let activeLook: CharacterKitLook = options.look;
  let activeOrigin = options.originKey;
  return {
    setLook(nextLook) {
      activeLook = nextLook;
      applyStagePalette(stage, activeLook.bodyModel, activeOrigin);
      presentStageLook(runtime, activeLook, state, options);
    },
    setOriginKey(nextOrigin) {
      activeOrigin = nextOrigin;
      applyStagePalette(stage, activeLook.bodyModel, activeOrigin);
    },
    selectAnimation: (index) => selectStudioClip(runtime, index),
    ...controls,
    dispose() {
      if (state.disposed) return;
      state.disposed = true;
      if (state.rafId !== null) cancelAnimationFrame(state.rafId);
      cleanupListeners();
      disposeStudioAvatar(runtime);
      disposeBabylonStage(scene, engine);
    },
  };
}

function createStageSecondaryHandler(
  state: StageOrbitState,
  controls: ReturnType<typeof createBaseOrbitControls>,
  onAutoRotateChange?: (autoRotate: boolean) => void,
): () => void {
  return () => {
    const nextAutoRotate = !state.autoRotate;
    controls.setAutoRotate(nextAutoRotate);
    onAutoRotateChange?.(nextAutoRotate);
    controls.resetCamera();
  };
}

function bindAndStartStage(params: {
  readonly options: CharacterHologramSceneOptions;
  readonly state: StageOrbitState;
  readonly minRadius: number;
  readonly maxRadius: number;
  readonly renderFrame: (now: number) => void;
  readonly controls: ReturnType<typeof createBaseOrbitControls>;
  readonly resize: () => void;
}): () => void {
  const { options, state, minRadius, maxRadius, renderFrame, controls, resize } = params;
  const startLoop = startStageRafLoop({ state, renderFrame });
  const cleanupListeners = bindStageCanvasListeners({
    canvas: options.canvas,
    state,
    minRadius,
    maxRadius,
    onSecondaryClick: createStageSecondaryHandler(state, controls, options.onAutoRotateChange),
    onVisibilityResume: startLoop,
    onContextLost: options.onContextLost,
    onResize: resize,
  });
  startLoop();
  return () => {
    cleanupListeners();
  };
}

export function mountCharacterHologramScene(
  options: CharacterHologramSceneOptions,
): CharacterHologramSceneController {
  const { canvas } = options;
  const { defaultPitch, defaultRadius, targetY, minRadius, maxRadius } = resolveStageFraming(
    options.stageStyle,
  );
  const { engine, scene, camera } = createBabylonStageAndCamera(canvas, options.tier);
  if (options.enablePhysics) {
    void enableStageHavokPhysics(scene).catch((error: unknown) => {
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.warn(`[CharacterHologram] Havok physics indisponível (${reason}).`);
    });
  }
  const stage = buildStageObjects(scene, options);
  const state = createStageOrbitState({
    autoRotate: options.autoRotate,
    reducedMotion: options.reducedMotion,
    orbitPitch: defaultPitch,
    cameraRadius: defaultRadius,
  });
  const runtime = createStudioAvatarRuntime(scene, stage.modelAnchor);
  const resize = () => resizeBabylonCanvas(canvas, engine, 240);
  resize();

  const renderFrame = createFrameRenderer({
    scene,
    camera,
    stage,
    runtime,
    state,
    targetY,
    onLowFps: options.onLowFps,
  });
  const controls = createBaseOrbitControls({
    state,
    renderFrame,
    defaultPitch,
    defaultRadius,
    resize,
  });
  const cleanupListeners = bindAndStartStage({
    options,
    state,
    minRadius,
    maxRadius,
    renderFrame,
    controls,
    resize,
  });
  presentStageLook(runtime, options.look, state, options);
  return buildController({
    options,
    scene,
    engine,
    stage,
    runtime,
    state,
    controls,
    cleanupListeners,
  });
}
