import { Engine } from '@babylonjs/core/Engines/engine';
import {
  type CharacterKitLook,
  type WorldMapLayout,
  getWorldMapLayout,
  sampleSurfaceHeight,
} from '@covenant/shared';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { enableStageHavokPhysics } from '../../../core/engine-ports/babylon-physics.util';
import { resizeBabylonCanvas } from '../../../core/engine-ports/babylon-stage.util';
import { createCharacterKitAssets } from '../../../core/engine-ports/character-kit/character-kit.assets';
import type {
  WorldSandboxSceneController,
  WorldSandboxSceneOptions,
} from '../../../core/engine-ports/world-sandbox.port';
import { ChibiCharacterController } from './chibi-character.controller';
import {
  type ChibiFollowCamera,
  type GroundHeightSampler,
  bindWorldRightClickReset,
  createChibiFollowCamera,
} from './chibi-follow-camera';
import { bindChibiKeyboardInput } from './chibi-keyboard-input';
import { type ChibiInputState, IDLE_CHIBI_INPUT, mergeChibiInputs } from './chibi-locomotion.model';
import { bindClickToMove, withClickToMove } from './click-to-move';
import { bindRightButtonGuard } from './right-button-guard';
import { createStaminaGauge } from './chibi-stamina.model';
import { type LocalAvatarSlot, createLocalAvatarSlot } from './local-avatar.slot';
import { createRemoteAvatarsView } from './remote-avatars.view';
import { applyWorldLook } from './world-look.view';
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
  createWorldEngine,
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

function groundHeightSampler(layout: WorldMapLayout): GroundHeightSampler {
  return (x, z) => Math.max(layout.waterLevelM, sampleSurfaceHeight(layout, { x, z }));
}

function createWorldFollowCamera(
  scene: Scene,
  options: WorldSandboxSceneOptions,
  layout: WorldMapLayout,
  spawn: Vector3,
): ChibiFollowCamera {
  return createChibiFollowCamera(
    scene,
    options.canvas,
    spawn,
    groundHeightSampler(layout),
    options.coarsePointer,
  );
}

interface WorldPlayerInput {
  readonly read: () => ChibiInputState;
  readonly dispose: () => void;
}

function bindWorldPlayerInput(
  scene: Scene,
  options: WorldSandboxSceneOptions,
  followCamera: ChibiFollowCamera,
  character: ChibiCharacterController,
): WorldPlayerInput {
  const layout = getWorldMapLayout(options.mapId);
  const keyboard = bindChibiKeyboardInput(globalThis.window, () => options.canvas.isConnected);
  const clickToMove = bindClickToMove(
    scene,
    options.canvas,
    followCamera.camera,
    groundHeightSampler(layout),
  );
  const releaseRightButton = bindRightButtonGuard(options.canvas, clickToMove.cancel);
  const unbindRightClickReset = bindWorldRightClickReset({
    scene,
    canvas: options.canvas,
    camera: followCamera.camera,
    onReset: () => followCamera.resetBehind(character.yaw),
  });
  return {
    read: () =>
      withClickToMove(
        mergeChibiInputs(keyboard.consume(), options.touchInput.consume()),
        clickToMove,
        character.feetPosition(),
        followCamera.heading(),
      ),
    dispose: () => {
      keyboard.dispose();
      clickToMove.dispose();
      releaseRightButton();
      unbindRightClickReset();
    },
  };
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
  readonly createEngine?: (canvas: HTMLCanvasElement, options: WorldSandboxSceneOptions) => Engine;
  readonly enablePhysics?: (scene: Scene) => Promise<void>;
  readonly createGround?: typeof createWorldGround;
  readonly createCharacter?: (scene: Scene, spawn: Vector3) => ChibiCharacterController;
  readonly loadLocalAvatar?: typeof createLocalAvatarSlot;
}

async function assembleWorld(
  options: WorldSandboxSceneOptions,
  engine: Engine,
  scene: Scene,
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
  const character = deps.createCharacter
    ? deps.createCharacter(scene, spawn)
    : new ChibiCharacterController(scene, spawn);
  let local: LocalAvatarSlot;
  try {
    const [loadedAvatar] = await Promise.all([
      (deps.loadLocalAvatar ?? createLocalAvatarSlot)(scene, kit, options.look, (root) => {
        for (const mesh of root.getChildMeshes(false)) shadows.remove(mesh);
      }),
      ground.ready?.() ?? Promise.resolve(),
    ]);
    local = loadedAvatar;
  } catch (error) {
    character.dispose();
    kit.dispose();
    ground.dispose();
    throw error;
  }
  shadows.castTree(local.current().root);
  const followCamera = createWorldFollowCamera(scene, options, layout, spawn);
  followCamera.camera.maxZ = viewDistancesFor(options).cameraMaxZ;
  const worldLook = applyWorldLook(scene, followCamera.camera, options.tier);
  followCamera.resetBehind(0);
  ground.warmShaders?.();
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
  };
}

function createWorldScene(engine: Engine): Scene {
  try {
    return new Scene(engine);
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
    : createWorldEngine(canvas, options.tier, Engine, options.coarsePointer);
  const scene = createWorldScene(engine);
  scene.skipPointerMovePicking = true;
  const handles = createMountCleanupHandles(engine, scene);

  try {
    const distances = viewDistancesFor(options);
    const legacyDome = prepareWorldBackdrop(scene, distances, hazeDensityFor(options, distances));
    await (deps.enablePhysics ?? enableStageHavokPhysics)(scene);

    const world = await assembleWorld(options, engine, scene, deps);
    handles.world = world;
    handles.look = world.look;
    attachWorldSky({
      ...world,
      tier: options.tier,
      domeDiameterM: distances.skyDomeDiameterM,
      legacyDome,
    });
    const playerInput = createPausableInput(
      () => bindWorldPlayerInput(scene, options, world.followCamera, world.character),
      IDLE_CHIBI_INPUT,
    );
    handles.playerInput = playerInput;
    let reducedMotion = options.reducedMotion;
    const perfProbe = attachWorldPerfProbe(handles, world);
    attachWorldFpsWatchdog(engine, scene, options.onAutoDowngrade);
    const lastFrame = bindWorldFrameStep(world, playerInput, () => reducedMotion, perfProbe);

    engine.onContextLostObservable.add(() => options.onContextLost());
    resizeBabylonCanvas(canvas, engine);
    const renderFrame = () => scene.render();
    handles.suspension = bindWorldSceneSuspension(
      {
        start: () => engine.runRenderLoop(renderFrame),
        stop: () => engine.stopRenderLoop(renderFrame),
      },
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
