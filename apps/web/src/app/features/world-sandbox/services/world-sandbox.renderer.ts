import { Engine } from '@babylonjs/core/Engines/engine';
import {
  type CharacterKitLook,
  type WorldMapLayout,
  type WorldVector3,
  getWorldMapLayout,
  nearestImage,
  sampleTerrainHeight,
  wrapPosition,
} from '@covenant/shared';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { enableStageHavokPhysics } from '../../../core/engine-ports/babylon-physics.util';
import { resizeBabylonCanvas } from '../../../core/engine-ports/babylon-stage.util';
import type { CharacterAvatar } from '../../../core/engine-ports/character-kit/character-avatar.assembler';
import { createCharacterKitAssets } from '../../../core/engine-ports/character-kit/character-kit.assets';
import type {
  LocalAvatarFrame,
  RemoteAvatarView,
  WorldSandboxSceneController,
  WorldSandboxSceneOptions,
  WorldSyncPort,
} from '../../../core/engine-ports/world-sandbox.port';
import { ChibiCharacterController } from './chibi-character.controller';
import {
  type ChibiFollowCamera,
  type GroundHeightSampler,
  bindWorldRightClickReset,
  createChibiFollowCamera,
} from './chibi-follow-camera';
import { bindChibiKeyboardInput } from './chibi-keyboard-input';
import {
  type ChibiInputState,
  locomotionPlaybackScale,
  mergeChibiInputs,
} from './chibi-locomotion.model';
import { bindClickToMove, withClickToMove } from './click-to-move';
import { bindRightButtonGuard } from './right-button-guard';
import { type LocalAvatarSlot, createLocalAvatarSlot } from './local-avatar.slot';
import { createRemoteAvatarsView } from './remote-avatars.view';
import { createWorldChunkStreamer } from './world-chunk-streamer';
import { addWorldSandboxLights, spawnVectorFor } from './world-sandbox-terrain';
import { type WorldShadows, createWorldShadows } from './world-shadows.view';
import { applyWorldSky } from './world-sky.view';
import { createFollowingWater } from './world-terrain.mesh';

const MAX_FRAME_DT_SEC = 1 / 20;
const CAMERA_SNAP_DISTANCE_M = 6;

function createWorldEngine(canvas: HTMLCanvasElement, options: WorldSandboxSceneOptions): Engine {
  const ultra = options.tier === 'ultra';
  const engine = new Engine(canvas, options.tier !== 'lite', {
    preserveDrawingBuffer: false,
    stencil: false,
    audioEngine: false,
    powerPreference: ultra ? 'high-performance' : 'default',
  });
  engine.setHardwareScalingLevel(1 / Math.min(globalThis.devicePixelRatio || 1, ultra ? 2 : 1.25));
  return engine;
}

interface WorldGround {
  readonly follow: (x: number, z: number) => void;
  readonly dispose: () => void;
}

function createWorldGround(
  scene: Scene,
  layout: WorldMapLayout,
  spawn: Vector3,
  shadows: WorldShadows,
): WorldGround {
  const streamer = createWorldChunkStreamer(scene, layout, shadows.cast);
  streamer.prime(spawn.x, spawn.z);
  const water = createFollowingWater(scene, layout);
  return {
    follow: (x, z) => {
      streamer.update(x, z);
      water.follow(x, z);
    },
    dispose: () => {
      streamer.dispose();
      shadows.dispose();
    },
  };
}

function applyServerCorrection(
  layout: WorldMapLayout,
  correction: WorldVector3,
  character: ChibiCharacterController,
  followCamera: ChibiFollowCamera,
): void {
  const local = nearestImage(layout, character.feetPosition(), correction);
  const feet = new Vector3(local.x, local.y, local.z);
  const jumped = Vector3.Distance(feet, character.feetPosition()) > CAMERA_SNAP_DISTANCE_M;
  character.teleportFeet(feet);
  if (jumped) followCamera.snapTo(feet);
}

function exchangeWithPeers(
  sync: WorldSyncPort,
  layout: WorldMapLayout,
  frame: LocalAvatarFrame,
  nowMs: number,
): readonly RemoteAvatarView[] {
  sync.publishLocalFrame({ ...frame, position: wrapPosition(layout, frame.position) }, nowMs);
  return sync
    .sampleRemoteAvatars(nowMs)
    .map((view) => ({ ...view, position: nearestImage(layout, frame.position, view.position) }));
}

function groundHeightSampler(layout: WorldMapLayout): GroundHeightSampler {
  return (x, z) => Math.max(layout.waterLevelM, sampleTerrainHeight(layout, x, z));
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

function poseLocalAvatar(
  avatar: CharacterAvatar,
  frame: LocalAvatarFrame,
  reducedMotion: boolean,
): void {
  avatar.root.position.set(frame.position.x, frame.position.y, frame.position.z);
  avatar.root.rotation.y = frame.yawRad;
  const planarSpeed = Math.hypot(frame.velocity.x, frame.velocity.z);
  avatar.animate(
    frame.locomotion,
    reducedMotion,
    locomotionPlaybackScale(frame.locomotion, planarSpeed),
  );
}

function swapLook(local: LocalAvatarSlot, shadows: WorldShadows, look: CharacterKitLook): void {
  void local
    .swap(look)
    .then(() => shadows.castTree(local.current().root))
    .catch(() => undefined);
}

export async function mountWorldSandboxScene(
  options: WorldSandboxSceneOptions,
): Promise<WorldSandboxSceneController> {
  const { canvas, sync } = options;
  const engine = createWorldEngine(canvas, options);
  const scene = new Scene(engine);
  applyWorldSky(scene);
  await enableStageHavokPhysics(scene);

  const layout = getWorldMapLayout(options.mapId);
  const spawn = spawnVectorFor(layout);
  const shadows = createWorldShadows(addWorldSandboxLights(scene), options.tier);
  const ground = createWorldGround(scene, layout, spawn, shadows);

  const kit = createCharacterKitAssets(scene);

  const character = new ChibiCharacterController(scene, spawn);
  const local = await createLocalAvatarSlot(scene, kit, options.look);
  shadows.castTree(local.current().root);
  const followCamera = createWorldFollowCamera(scene, options, layout, spawn);
  followCamera.resetBehind(0);
  const playerInput = bindWorldPlayerInput(scene, options, followCamera, character);
  const remotes = createRemoteAvatarsView(kit);
  let reducedMotion = options.reducedMotion;

  scene.onAfterPhysicsObservable.add(() => {
    const dtSec = Math.min(MAX_FRAME_DT_SEC, engine.getDeltaTime() / 1000);
    if (dtSec <= 0) return;

    const correction = sync.consumeCorrection();
    if (correction) applyServerCorrection(layout, correction, character, followCamera);

    const frame = character.update(dtSec, playerInput.read(), followCamera.heading());
    const avatar = local.current();
    poseLocalAvatar(avatar, frame, reducedMotion);
    followCamera.follow(avatar.root.position, dtSec);
    ground.follow(frame.position.x, frame.position.z);
    shadows.follow(frame.position.x, frame.position.y, frame.position.z);
    const nearby = exchangeWithPeers(sync, layout, frame, performance.now());
    remotes.render(nearby, reducedMotion);
  });

  engine.onContextLostObservable.add(() => options.onContextLost());
  resizeBabylonCanvas(canvas, engine);
  engine.runRenderLoop(() => scene.render());

  return {
    setReducedMotion: (reduced) => {
      reducedMotion = reduced;
    },
    setLook: (look) => swapLook(local, shadows, look),
    resetCamera: () => followCamera.resetBehind(character.yaw),
    setCameraLocked: (locked) => followCamera.setRotationLocked(locked),
    resize: () => resizeBabylonCanvas(canvas, engine),
    dispose: () => {
      engine.stopRenderLoop();
      playerInput.dispose();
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
