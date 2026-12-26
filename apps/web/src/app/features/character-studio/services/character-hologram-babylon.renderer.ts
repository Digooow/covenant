import type { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { CharacterBodyModel, CharacterKitLook, CharacterOriginKey } from '@covenant/shared';
import {
  type StageHologramPalette,
  addBabylonStageLights,
  color3FromHexInt,
  createBabylonStageAndCameraAsync,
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
import hologramData from './character-hologram.data.json';

const ORIGIN_ACCENT: Readonly<Record<CharacterOriginKey, number>> = hologramData.originAccent;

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
  return stageStyle === 'pavilion' ? hologramData.framing.pavilion : hologramData.framing.hologram;
}

function buildStageObjects(
  scene: Scene,
  options: CharacterHologramSceneOptions,
  addLights: typeof addBabylonStageLights = addBabylonStageLights,
) {
  const isPavilion = options.stageStyle === 'pavilion';
  const palette = resolvePalette(options.look.bodyModel, options.originKey);
  const rimLight = addLights(scene, palette.primary, isPavilion ? 'pavilion' : 'hologram');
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
  onWake: () => void,
): (media: CharacterHologramMediaState) => void {
  return (media) => {
    restartStageFpsWatchdog(state, performance.now());
    options.onMediaStateChange?.(media);
    if (media.kind === 'glb-animated') onWake();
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
  onWake: () => void,
  showLook: typeof showStudioLook = showStudioLook,
): void {
  void showLook({
    runtime,
    look,
    isDisposed: () => state.disposed,
    onMediaState: watchedMediaState(state, options, onWake),
  });
}

function buildController(params: {
  readonly options: CharacterHologramSceneOptions;
  readonly scene: Scene;
  readonly engine: AbstractEngine;
  readonly stage: ReturnType<typeof buildStageObjects>;
  readonly runtime: StudioAvatarRuntime;
  readonly state: StageOrbitState;
  readonly controls: ReturnType<typeof createBaseOrbitControls>;
  readonly cleanupListeners: () => void;
  readonly startLoop: () => void;
  readonly showLook?: typeof showStudioLook;
}): CharacterHologramSceneController {
  const { options, scene, engine, stage, runtime, state, controls, cleanupListeners, startLoop } =
    params;
  let activeLook: CharacterKitLook = options.look;
  let activeOrigin = options.originKey;
  return {
    setLook(nextLook) {
      activeLook = nextLook;
      applyStagePalette(stage, activeLook.bodyModel, activeOrigin);
      presentStageLook(runtime, activeLook, state, options, startLoop, params.showLook);
      startLoop();
    },
    setOriginKey(nextOrigin) {
      activeOrigin = nextOrigin;
      applyStagePalette(stage, activeLook.bodyModel, activeOrigin);
      startLoop();
    },
    selectAnimation: (index) => {
      selectStudioClip(runtime, index);
      startLoop();
    },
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

function bindAndStartStage(params: {
  readonly options: CharacterHologramSceneOptions;
  readonly state: StageOrbitState;
  readonly runtime: StudioAvatarRuntime;
  readonly framing: ReturnType<typeof resolveStageFraming>;
  readonly renderFrame: (now: number) => void;
  readonly resize: () => void;
}) {
  const { options, state, runtime, framing, renderFrame, resize } = params;
  const shouldContinue = () =>
    state.dragging || (!state.reducedMotion && (state.autoRotate || Boolean(runtime.avatar)));
  const startLoop = startStageRafLoop({ state, renderFrame, shouldContinue });
  const controls = createBaseOrbitControls({
    state,
    renderFrame,
    defaultPitch: framing.defaultPitch,
    defaultRadius: framing.defaultRadius,
    resize,
    onWake: startLoop,
  });
  const cleanupListeners = bindStageCanvasListeners({
    canvas: options.canvas,
    state,
    minRadius: framing.minRadius,
    maxRadius: framing.maxRadius,
    onSecondaryClick: () => {
      const nextAutoRotate = !state.autoRotate;
      controls.setAutoRotate(nextAutoRotate);
      options.onAutoRotateChange?.(nextAutoRotate);
      controls.resetCamera();
    },
    onVisibilityResume: startLoop,
    onContextLost: options.onContextLost,
    onResize: resize,
  });
  startLoop();
  return { startLoop, controls, cleanupListeners };
}

interface CharacterStageCreated {
  readonly engine: AbstractEngine;
  readonly scene: Scene;
  readonly camera: FreeCamera;
}

export interface CharacterHologramMountDeps {
  readonly createStage?: (
    canvas: HTMLCanvasElement,
    tier: CharacterHologramSceneOptions['tier'],
  ) => CharacterStageCreated | Promise<CharacterStageCreated>;
  readonly addLights?: typeof addBabylonStageLights;
  readonly showLook?: typeof showStudioLook;
}

export async function mountCharacterHologramScene(
  options: CharacterHologramSceneOptions,
  deps: CharacterHologramMountDeps = {},
): Promise<CharacterHologramSceneController> {
  const f = resolveStageFraming(options.stageStyle);
  const { engine, scene, camera } = await (deps.createStage ?? createBabylonStageAndCameraAsync)(
    options.canvas,
    options.tier,
  );
  let runtime: StudioAvatarRuntime | null = null;
  let cleanupListeners: (() => void) | null = null;
  try {
    const stage = buildStageObjects(scene, options, deps.addLights);
    const state = createStageOrbitState({
      autoRotate: options.autoRotate,
      reducedMotion: options.reducedMotion,
      orbitPitch: f.defaultPitch,
      cameraRadius: f.defaultRadius,
    });
    runtime = createStudioAvatarRuntime(scene, stage.modelAnchor);
    const resize = () => resizeBabylonCanvas(options.canvas, engine, 240);
    resize();
    const renderFrame = createFrameRenderer({
      scene,
      camera,
      stage,
      runtime,
      state,
      targetY: f.targetY,
      onLowFps: options.onLowFps,
    });
    const bound = bindAndStartStage({ options, state, runtime, framing: f, renderFrame, resize });
    const contextLostObserver = engine.onContextLostObservable.add(() => {
      if (state.rafId !== null) cancelAnimationFrame(state.rafId);
      state.rafId = null;
      options.onContextLost();
    });
    cleanupListeners = () => {
      engine.onContextLostObservable.remove(contextLostObserver);
      bound.cleanupListeners();
    };
    presentStageLook(runtime, options.look, state, options, bound.startLoop, deps.showLook);
    return buildController({
      options,
      scene,
      engine,
      stage,
      runtime,
      state,
      controls: bound.controls,
      cleanupListeners,
      startLoop: bound.startLoop,
      showLook: deps.showLook,
    });
  } catch (error) {
    cleanupListeners?.();
    if (runtime) disposeStudioAvatar(runtime);
    disposeBabylonStage(scene, engine);
    throw error;
  }
}
