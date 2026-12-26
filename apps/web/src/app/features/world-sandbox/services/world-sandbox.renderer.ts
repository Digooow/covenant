import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { Engine } from '@babylonjs/core/Engines/engine';
import { type CharacterKitLook, getWorldMapLayout } from '@covenant/shared';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { enableStageHavokPhysics } from '../../../core/engine-ports/babylon-physics.util';
import { resizeBabylonCanvas } from '../../../core/engine-ports/babylon-stage.util';
import { createCharacterKitAssets } from '../../../core/engine-ports/character-kit/character-kit.assets';
import type {
  WorldSandboxSceneController,
  WorldSandboxSceneOptions,
} from '../../../core/engine-ports/world-sandbox.port';
import { ChibiCharacterController } from './chibi-character.controller';
import { type GroundProbe, createPhysicsGroundProbe } from './chibi-ground-probe';
import { IDLE_CHIBI_INPUT } from './chibi-locomotion.model';
import { createStaminaGauge } from './chibi-stamina.model';
import { type LocalAvatarSlot, createLocalAvatarSlot } from './local-avatar.slot';
import { createRemoteAvatarsView } from './remote-avatars.view';
import { applyWorldLook } from './world-look.view';
import { createHeroXray } from './world-hero-xray.view';
import { addWorldSandboxLights, spawnVectorFor } from './world-sandbox-terrain';
import { type WorldShadows, createWorldShadows } from './world-shadows.view';
import { attachWorldSky, prepareWorldBackdrop } from './world-sky.controller';
import {
  worldHazeDensity,
  worldNatureRadiusChunks,
  worldNatureRevealM,
} from './world-atmosphere.model';
import {
  worldViewProfileFor,
  type WorldViewDistances,
  worldViewDistances,
} from './world-view-profile.model';
import { bindWorldSceneSuspension, createPausableInput } from './world-session-suspension';
import { createWorldGround } from './world-sandbox-ground';
import { isAutomatedBrowser } from './world-full-detail.model';
import { type WorldLoadGate, createWorldLoadGate } from './world-load-gate.model';
import { createViewWatch } from './world-load-step';
import { createCameraViewReader } from './world-camera-view';
import { bindWorldPlayerInput, setupWorldFollowCamera } from './world-player-input';
import { createSceneReadinessReader, measureSceneReadiness } from './world-scene-readiness';
import { createShaderWarmup, hiddenEffectTargets } from './world-shader-warmup';
import {
  type WorldFrameParts,
  attachWorldFpsWatchdog,
  bindWorldFrameStep,
  publishRestingPresence,
} from './world-frame-step';
import {
  attachWorldPerfProbe,
  buildWorldSceneController,
  createMountCleanupHandles,
  createWorldEngineAsync,
  watchWebGlContextLost,
  disposeWorldMountResources,
} from './world-mount-lifecycle';

function viewDistancesFor(options: WorldSandboxSceneOptions): WorldViewDistances {
  return worldViewDistances(getWorldMapLayout(options.mapId), worldViewProfileFor(options.tier));
}

function hazeDensityFor(options: WorldSandboxSceneOptions, distances: WorldViewDistances): number {
  const layout = getWorldMapLayout(options.mapId);
  const radius = worldNatureRadiusChunks(options.tier, options.coarsePointer);
  return worldHazeDensity(distances.reachM, worldNatureRevealM(layout, radius));
}

function swapLook(
  scene: Scene,
  local: LocalAvatarSlot,
  shadows: WorldShadows,
  look: CharacterKitLook,
): void {
  void local
    .swap(look)
    .then(() => {
      if (!scene.isDisposed) shadows.castTree(local.current().root);
    })
    .catch((error: unknown) => {
      if (scene.isDisposed) return;
      const reason = error instanceof Error ? error.name : 'UnknownError';
      console.warn(`[WorldSandboxRenderer] Falha ao trocar aparência local (${reason}).`);
    });
}

interface AssembledWorld extends WorldFrameParts {
  readonly kit: ReturnType<typeof createCharacterKitAssets>;
  readonly look: { readonly dispose: () => void };
}

export interface WorldSandboxMountDeps {
  readonly createEngine?: (
    canvas: HTMLCanvasElement,
    options: WorldSandboxSceneOptions,
  ) => AbstractEngine;
  readonly enablePhysics?: (scene: Scene) => Promise<void>;
  readonly createGround?: typeof createWorldGround;
  readonly createCharacter?: (
    scene: Scene,
    spawn: Vector3,
    groundProbe: GroundProbe,
  ) => ChibiCharacterController;
  readonly loadLocalAvatar?: typeof createLocalAvatarSlot;
}

function createLoadGate(options: WorldSandboxSceneOptions): WorldLoadGate {
  return createWorldLoadGate({
    automated: isAutomatedBrowser(globalThis.navigator),
    startedAtMs: performance.now(),
    onProgress: options.onLoadProgress,
  });
}

interface HeroAndNatureDeps {
  readonly options: WorldSandboxSceneOptions;
  readonly scene: Scene;
  readonly kit: ReturnType<typeof createCharacterKitAssets>;
  readonly shadows: WorldShadows;
  readonly ground: WorldFrameParts['ground'];
  readonly gate: WorldLoadGate;
  readonly deps: WorldSandboxMountDeps;
}

/** Modelo do herói e modelos da natureza em paralelo, cada um marcando a sua etapa. */
async function loadHeroAndNature(input: HeroAndNatureDeps): Promise<LocalAvatarSlot> {
  const { options, scene, kit, shadows, ground, gate, deps } = input;
  const [loadedAvatar] = await Promise.all([
    (deps.loadLocalAvatar ?? createLocalAvatarSlot)(scene, kit, options.look, (root) => {
      for (const mesh of root.getChildMeshes(false)) shadows.remove(mesh);
    }).then((slot) => {
      gate.markMounted('hero');
      return slot;
    }),
    (ground.ready?.() ?? Promise.resolve()).then(() => gate.markMounted('nature')),
  ]);
  return loadedAvatar;
}

async function assembleWorld(
  options: WorldSandboxSceneOptions,
  engine: AbstractEngine,
  scene: Scene,
  gate: WorldLoadGate,
  deps: WorldSandboxMountDeps = {},
): Promise<AssembledWorld> {
  const layout = getWorldMapLayout(options.mapId);
  const spawn = spawnVectorFor(layout);
  const shadows = createWorldShadows(addWorldSandboxLights(scene), options.tier);
  const ground = (deps.createGround ?? createWorldGround)(
    scene,
    layout,
    spawn,
    shadows,
    options.tier,
    options.coarsePointer,
  );
  const kit = createCharacterKitAssets(scene);
  const groundProbe = createPhysicsGroundProbe(scene);
  let character: ChibiCharacterController | null = null;
  let local: LocalAvatarSlot | null = null;
  let worldLook: { readonly dispose: () => void } | null = null;
  let heroXray: ReturnType<typeof createHeroXray> | null = null;
  try {
    character = deps.createCharacter
      ? deps.createCharacter(scene, spawn, groundProbe)
      : new ChibiCharacterController(scene, spawn, groundProbe);
    local = await loadHeroAndNature({ options, scene, kit, shadows, ground, gate, deps });
    shadows.castTree(local.current().root);
    const maxZ = viewDistancesFor(options).cameraMaxZ;
    const followCamera = setupWorldFollowCamera(scene, options, layout, spawn, ground, maxZ);
    worldLook = applyWorldLook(scene, followCamera.camera, options.tier);
    followCamera.resetBehind(0);
    heroXray = createHeroXray(scene);
    return {
      engine,
      scene,
      sync: options.sync,
      layout,
      character,
      followCamera,
      kit,
      local,
      ground,
      shadows,
      remotes: createRemoteAvatarsView(kit),
      stamina: createStaminaGauge(options.staminaMax, options.onStaminaChange),
      freeFlight: options.freeFlight,
      look: worldLook,
      heroXray,
      load: createWorldLoad(scene, gate, ground, options),
    };
  } catch (error) {
    heroXray?.dispose();
    worldLook?.dispose();
    local?.dispose();
    character?.dispose();
    kit.dispose();
    ground.dispose();
    throw error;
  }
}

/** Tela de carregamento: o que ela espera (chão, efeitos de todos os biomas) e o que vigia. */
function createWorldLoad(
  scene: Scene,
  gate: WorldLoadGate,
  ground: AssembledWorld['ground'],
  options: WorldSandboxSceneOptions,
): NonNullable<AssembledWorld['load']> {
  const warmup = createShaderWarmup(() => [
    ...(ground.warmTargets?.() ?? []),
    ...hiddenEffectTargets(scene),
  ]);
  return {
    gate,
    sceneReadiness: createSceneReadinessReader(scene, measureSceneReadiness, warmup),
    positionSettled: () => options.sync.spawnSettled?.() ?? true,
    view: createCameraViewReader(scene),
    viewWatch: createViewWatch(),
  };
}

function createWorldScene(engine: AbstractEngine): Scene {
  try {
    const scene = new Scene(engine);
    scene.skipPointerMovePicking = true;
    // O domo do céu cobre 100% do fundo; mantém o clear apenas de depth/stencil (MEL-91).
    scene.autoClear = false;
    return scene;
  } catch (error) {
    engine.dispose();
    throw error;
  }
}

function attachWorldResize(canvas: HTMLCanvasElement, resize: () => void): ResizeObserver {
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    return observer;
  }
  globalThis.addEventListener('resize', resize, { passive: true });
  return {
    observe: () => undefined,
    unobserve: () => undefined,
    disconnect: () => globalThis.removeEventListener('resize', resize),
  };
}

export async function mountWorldSandboxScene(
  options: WorldSandboxSceneOptions,
  deps: WorldSandboxMountDeps = {},
): Promise<WorldSandboxSceneController> {
  const { canvas, sync } = options;
  const engine = deps.createEngine
    ? deps.createEngine(canvas, options)
    : await createWorldEngineAsync(canvas, options.tier, Engine, options.coarsePointer);
  const scene = createWorldScene(engine);
  const handles = createMountCleanupHandles(engine, scene);

  try {
    const distances = viewDistancesFor(options);
    const legacyDome = prepareWorldBackdrop(scene, distances, hazeDensityFor(options, distances));
    const gate = createLoadGate(options);
    await (deps.enablePhysics ?? enableStageHavokPhysics)(scene);
    gate.markMounted('physics');

    const world = await assembleWorld(options, engine, scene, gate, deps);
    handles.world = world;
    handles.look = world.look;
    handles.sky = attachWorldSky({
      ...world,
      tier: options.tier,
      domeDiameterM: distances.skyDomeDiameterM,
      terrainMaterial: world.ground.terrainMaterial,
      legacyDome,
    });
    const playerInput = createPausableInput(
      () => bindWorldPlayerInput(scene, options, world.followCamera, world.character),
      IDLE_CHIBI_INPUT,
    );
    handles.playerInput = playerInput;
    let reducedMotion = options.reducedMotion;
    const perfProbe = attachWorldPerfProbe(handles, world);
    attachWorldFpsWatchdog(engine, scene, options.onAutoDowngrade, world.load);
    const lastFrame = bindWorldFrameStep(world, playerInput, () => reducedMotion, perfProbe);

    engine.onContextLostObservable.add(() => options.onContextLost());
    if (!engine.isWebGPU) watchWebGlContextLost(engine, canvas, options.onContextLost);
    resizeBabylonCanvas(canvas, engine);
    const renderFrame = () => scene.render();
    const startLoop = () => engine.runRenderLoop(renderFrame);
    const stopLoop = () => engine.stopRenderLoop(renderFrame);
    handles.suspension = bindWorldSceneSuspension(
      { start: startLoop, stop: stopLoop },
      playerInput,
      () => resizeBabylonCanvas(canvas, engine),
      () => publishRestingPresence(sync, world.layout, lastFrame()),
    );

    const resize = () => {
      if (!handles.suspension?.suspended()) resizeBabylonCanvas(canvas, engine);
    };
    handles.resizeObserver = attachWorldResize(canvas, resize);

    return buildWorldSceneController(handles, world, {
      resize,
      setReducedMotion: (reduced) => {
        reducedMotion = reduced;
      },
      setLook: (look) => swapLook(scene, world.local, world.shadows, look),
      lastFrame,
    });
  } catch (error) {
    disposeWorldMountResources(handles);
    throw error;
  }
}
