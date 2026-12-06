import { Engine } from '@babylonjs/core/Engines/engine';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { getWorldMapLayout } from '@covenant/shared';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { enableStageHavokPhysics } from '../../../core/engine-ports/babylon-physics.util';
import {
  createPavilionContactShadow,
  resizeBabylonCanvas,
} from '../../../core/engine-ports/babylon-stage.util';
import type {
  WorldSandboxSceneController,
  WorldSandboxSceneOptions,
} from '../../../core/engine-ports/world-sandbox.port';
import { LOCAL_CHIBI_PALETTE, createChibiAvatar } from './chibi-avatar.factory';
import { ChibiCharacterController } from './chibi-character.controller';
import { createChibiFollowCamera } from './chibi-follow-camera';
import { bindChibiKeyboardInput } from './chibi-keyboard-input';
import { mergeChibiInputs } from './chibi-locomotion.model';
import { computeChibiPose } from './chibi-pose.model';
import { createRemoteAvatarsView } from './remote-avatars.view';
import {
  addWorldSandboxLights,
  buildWorldSandboxTerrain,
  spawnVectorFor,
} from './world-sandbox-terrain';

const MAX_FRAME_DT_SEC = 1 / 20;
const CONTACT_SHADOW_LIFT_M = 0.66;
const SKY_RGB = [0.55, 0.8, 0.98] as const;
const FOG_START_M = 70;
const FOG_END_M = 190;

function applySkyAndFog(scene: Scene): void {
  const [r, g, b] = SKY_RGB;
  scene.clearColor = new Color4(r, g, b, 1);
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = new Color3(r, g, b);
  scene.fogStart = FOG_START_M;
  scene.fogEnd = FOG_END_M;
}

function createWorldEngine(canvas: HTMLCanvasElement, options: WorldSandboxSceneOptions): Engine {
  const ultra = options.tier === 'ultra';
  const engine = new Engine(canvas, ultra, {
    preserveDrawingBuffer: false,
    stencil: false,
    audioEngine: false,
    powerPreference: ultra ? 'high-performance' : 'default',
  });
  engine.setHardwareScalingLevel(1 / Math.min(globalThis.devicePixelRatio || 1, ultra ? 2 : 1.25));
  return engine;
}

export async function mountWorldSandboxScene(
  options: WorldSandboxSceneOptions,
): Promise<WorldSandboxSceneController> {
  const { canvas, sync, touchInput } = options;
  const engine = createWorldEngine(canvas, options);
  const scene = new Scene(engine);
  applySkyAndFog(scene);
  await enableStageHavokPhysics(scene);

  const layout = getWorldMapLayout(options.mapId);
  const spawn = spawnVectorFor(layout);
  addWorldSandboxLights(scene);
  buildWorldSandboxTerrain(scene, layout);

  const character = new ChibiCharacterController(scene, spawn);
  const avatar = createChibiAvatar(scene, 'local-chibi', LOCAL_CHIBI_PALETTE);
  const shadow = createPavilionContactShadow(scene);
  shadow.parent = avatar.root;
  shadow.position.y += CONTACT_SHADOW_LIFT_M;
  const followCamera = createChibiFollowCamera(scene, canvas, spawn);
  followCamera.resetBehind(0);
  const keyboard = bindChibiKeyboardInput();
  const remotes = createRemoteAvatarsView(scene);
  let reducedMotion = options.reducedMotion;
  let elapsedSec = 0;

  scene.onAfterPhysicsObservable.add(() => {
    const dtSec = Math.min(MAX_FRAME_DT_SEC, engine.getDeltaTime() / 1000);
    if (dtSec <= 0) return;
    elapsedSec += dtSec;

    const correction = sync.consumeCorrection();
    if (correction) character.teleportFeet(new Vector3(correction.x, correction.y, correction.z));

    const frame = character.update(
      dtSec,
      mergeChibiInputs(keyboard.consume(), touchInput.consume()),
      followCamera.heading(),
    );
    avatar.root.position.set(frame.position.x, frame.position.y, frame.position.z);
    avatar.root.rotation.y = frame.yawRad;
    avatar.applyPose(computeChibiPose(frame.locomotion, elapsedSec, reducedMotion));
    followCamera.follow(avatar.root.position, dtSec);

    const nowMs = performance.now();
    sync.publishLocalFrame(frame, nowMs);
    remotes.render(sync.sampleRemoteAvatars(nowMs), elapsedSec, reducedMotion);
  });

  engine.onContextLostObservable.add(() => options.onContextLost());
  resizeBabylonCanvas(canvas, engine);
  engine.runRenderLoop(() => scene.render());

  return {
    setReducedMotion: (reduced) => {
      reducedMotion = reduced;
    },
    resetCamera: () => followCamera.resetBehind(character.yaw),
    resize: () => resizeBabylonCanvas(canvas, engine),
    dispose: () => {
      engine.stopRenderLoop();
      keyboard.dispose();
      remotes.dispose();
      character.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}
