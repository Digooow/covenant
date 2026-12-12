import { Engine } from '@babylonjs/core/Engines/engine';
import {
  type CharacterKitLook,
  type HardwareTier,
  type WorldMapLayout,
  type WorldPlanarPoint,
  getWorldMapLayout,
  sampleSurfaceHeight,
  wrapPosition,
} from '@covenant/shared';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { enableStageHavokPhysics } from '../../../core/engine-ports/babylon-physics.util';
import { resizeBabylonCanvas } from '../../../core/engine-ports/babylon-stage.util';
import { createCharacterKitAssets } from '../../../core/engine-ports/character-kit/character-kit.assets';
import type {
  LocalAvatarFrame,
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
import { createWorldChunkStreamer } from './world-chunk-streamer';
import { loadNatureKit } from './world-nature-kit.view';
import { createGrassField } from './world-grass-field.view';
import { applyWorldHaze, applyWorldLook } from './world-look.view';
import { TERRAIN_TEXTURE_SIZES, setTerrainCarpetReach } from './world-terrain-splat.material';
import { HORIZON_GRASS_PROFILES } from './world-ground-cover.model';
import { addWorldSandboxLights, spawnVectorFor } from './world-sandbox-terrain';
import { type WorldShadows, createWorldShadows } from './world-shadows.view';
import { applyWorldSky } from './world-sky.view';
import {
  WORLD_VIEW_PROFILES,
  type WorldViewDistances,
  worldViewDistances,
} from './world-far-terrain.model';
import { bindWorldSceneSuspension, createPausableInput } from './world-session-suspension';
import { createFollowingWater } from './world-terrain.mesh';
import {
  type WorldFrameParts,
  type WorldGround,
  bindWorldFrameStep,
  publishRestingPresence,
} from './world-frame-step';

const MAX_HARDWARE_DPR: Readonly<Record<HardwareTier, number>> = {
  lite: 1,
  balanced: 1.25,
  ultra: 2,
};

function createWorldEngine(canvas: HTMLCanvasElement, options: WorldSandboxSceneOptions): Engine {
  const ultra = options.tier === 'ultra';
  const engine = new Engine(canvas, options.tier !== 'lite', {
    preserveDrawingBuffer: false,
    stencil: false,
    audioEngine: false,
    powerPreference: ultra ? 'high-performance' : 'default',
  });
  engine.setHardwareScalingLevel(
    1 / Math.min(globalThis.devicePixelRatio || 1, MAX_HARDWARE_DPR[options.tier]),
  );
  return engine;
}

function createWorldGround(
  scene: Scene,
  layout: WorldMapLayout,
  spawn: Vector3,
  shadows: WorldShadows,
  tier: HardwareTier,
): WorldGround {
  const terrainTextureSize =
    tier === 'lite' ? TERRAIN_TEXTURE_SIZES.LITE : TERRAIN_TEXTURE_SIZES.FULL;
  const view = WORLD_VIEW_PROFILES[tier];
  const streamer = createWorldChunkStreamer(scene, layout, shadows.cast, terrainTextureSize, view);
  setTerrainCarpetReach(streamer.terrainMaterial, HORIZON_GRASS_PROFILES[tier].radiusM);
  streamer.prime(spawn.x, spawn.z);
  loadNatureKit(scene, tier)
    .then((kit) => {
      if (!scene.isDisposed) streamer.useNatureKit(kit);
    })
    .catch(() => undefined);
  const water = createFollowingWater(
    scene,
    layout,
    worldViewDistances(layout, view).cameraMaxZ * 2,
  );
  const grass = createGrassField(scene, layout, tier);
  return {
    follow: (x, z) => {
      streamer.update(x, z);
      grass.update(x, z);
      water.follow(x, z);
    },
    dispose: () => {
      grass.dispose();
      streamer.dispose();
      shadows.dispose();
    },
  };
}

function viewDistancesFor(options: WorldSandboxSceneOptions): WorldViewDistances {
  return worldViewDistances(getWorldMapLayout(options.mapId), WORLD_VIEW_PROFILES[options.tier]);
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
  const keyboard = bindChibiKeyboardInput();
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

function swapLook(local: LocalAvatarSlot, shadows: WorldShadows, look: CharacterKitLook): void {
  void local
    .swap(look)
    .then(() => shadows.castTree(local.current().root))
    .catch(() => undefined);
}

interface AssembledWorld extends WorldFrameParts {
  readonly kit: ReturnType<typeof createCharacterKitAssets>;
}

async function assembleWorld(
  options: WorldSandboxSceneOptions,
  engine: Engine,
  scene: Scene,
): Promise<AssembledWorld> {
  const layout = getWorldMapLayout(options.mapId);
  const spawn = spawnVectorFor(layout);
  const shadows = createWorldShadows(addWorldSandboxLights(scene), options.tier);
  const ground = createWorldGround(scene, layout, spawn, shadows, options.tier);
  const kit = createCharacterKitAssets(scene);
  const character = new ChibiCharacterController(scene, spawn);
  const local = await createLocalAvatarSlot(scene, kit, options.look);
  shadows.castTree(local.current().root);
  const followCamera = createWorldFollowCamera(scene, options, layout, spawn);
  followCamera.camera.maxZ = viewDistancesFor(options).cameraMaxZ;
  applyWorldLook(scene, followCamera.camera, options.tier);
  followCamera.resetBehind(0);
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
  };
}

function wrappedPlanarOf(
  layout: WorldMapLayout,
  frame: LocalAvatarFrame | null,
): WorldPlanarPoint | null {
  if (!frame) return null;
  const wrapped = wrapPosition(layout, frame.position);
  return { x: wrapped.x, z: wrapped.z };
}

export async function mountWorldSandboxScene(
  options: WorldSandboxSceneOptions,
): Promise<WorldSandboxSceneController> {
  const { canvas, sync } = options;
  const engine = createWorldEngine(canvas, options);
  const scene = new Scene(engine);
  const distances = viewDistancesFor(options);
  applyWorldSky(scene, {
    fogStartM: distances.fogStartM,
    fogEndM: distances.fogEndM,
    domeDiameterM: distances.skyDomeDiameterM,
  });
  applyWorldHaze(scene, options.tier);
  await enableStageHavokPhysics(scene);

  const world = await assembleWorld(options, engine, scene);
  const { layout, character, followCamera, local, ground, shadows, remotes, stamina, kit } = world;
  const playerInput = createPausableInput(
    () => bindWorldPlayerInput(scene, options, followCamera, character),
    IDLE_CHIBI_INPUT,
  );
  let reducedMotion = options.reducedMotion;
  const lastFrame = bindWorldFrameStep(world, playerInput, () => reducedMotion);

  engine.onContextLostObservable.add(() => options.onContextLost());
  resizeBabylonCanvas(canvas, engine);
  const renderFrame = () => scene.render();
  const suspension = bindWorldSceneSuspension(
    {
      start: () => engine.runRenderLoop(renderFrame),
      stop: () => engine.stopRenderLoop(renderFrame),
    },
    playerInput,
    () => resizeBabylonCanvas(canvas, engine),
    () => publishRestingPresence(sync, layout, lastFrame()),
  );

  const resize = () => {
    if (!suspension.suspended()) resizeBabylonCanvas(canvas, engine);
  };
  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  resizeObserver?.observe(canvas);

  return {
    setReducedMotion: (reduced) => {
      reducedMotion = reduced;
    },
    setLook: (look) => swapLook(local, shadows, look),
    resetCamera: () => followCamera.resetBehind(character.yaw),
    setStaminaMax: stamina.setMax,
    resize,
    setSuspended: suspension.set,
    localPosition: () => wrappedPlanarOf(layout, lastFrame()),
    dispose: () => {
      resizeObserver?.disconnect();
      engine.stopRenderLoop();
      playerInput.dispose();
      suspension.dispose();
      remotes.dispose();
      ground.dispose();
      character.dispose();
      local.dispose();
      kit.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}
