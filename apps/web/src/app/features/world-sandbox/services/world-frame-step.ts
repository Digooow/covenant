import type { Engine } from '@babylonjs/core/Engines/engine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import {
  WORLD_SYNC_LIMITS,
  type WorldMapLayout,
  type WorldVector3,
  nearestImage,
  wrapPosition,
} from '@covenant/shared';
import type { CharacterAvatar } from '../../../core/engine-ports/character-kit/character-avatar.assembler';
import type {
  FreeFlightSource,
  LocalAvatarFrame,
  RemoteAvatarView,
  WorldSyncPort,
} from '../../../core/engine-ports/world-sandbox.port';
import { freeFlightVelocity } from '../free-flight/world-free-flight.model';
import type { ChibiCharacterController } from './chibi-character.controller';
import type { ChibiFollowCamera } from './chibi-follow-camera';
import type { StaminaGauge } from './chibi-stamina.model';
import {
  CHIBI_MOVEMENT,
  type ChibiInputState,
  locomotionPlaybackScale,
  resolveLocomotionClip,
} from './chibi-locomotion.model';
import type { LocalAvatarSlot } from './local-avatar.slot';
import type { createRemoteAvatarsView } from './remote-avatars.view';
import type { WorldStreamerPerfStats } from './world-chunk-streamer';
import type { WorldGenWorkerStat } from './world-gen.pool';
export { attachWorldFpsWatchdog } from './world-fps-watchdog';
import type { WorldPerfProbe } from './world-perf-probe';
import type { WorldShadows } from './world-shadows.view';
import { restingFrame } from './world-session-suspension';
import { setGrassActors } from './world-wind.model';

const MAX_FRAME_DT_SEC = 1 / 20;
const CAMERA_SNAP_DISTANCE_M = 6;

export interface WorldGround {
  readonly ready?: () => Promise<void>;
  readonly warmShaders?: () => void;
  readonly follow: (x: number, z: number) => void;
  readonly perfStats?: () => WorldStreamerPerfStats;
  readonly resetPerf?: () => void;
  readonly workerStats?: () => readonly WorldGenWorkerStat[];
  readonly dispose: () => void;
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

function arriveAtTeleport(parts: WorldFrameParts, arrival: WorldVector3): void {
  const feet = new Vector3(arrival.x, arrival.y + WORLD_SYNC_LIMITS.TELEPORT_LIFT_M, arrival.z);
  parts.ground.follow(feet.x, feet.z);
  parts.character.teleportFeet(feet);
  parts.followCamera.snapTo(feet);
}

function exchangeWithPeers(
  sync: WorldSyncPort,
  layout: WorldMapLayout,
  frame: LocalAvatarFrame,
  nowMs: number,
  publish: boolean,
): readonly RemoteAvatarView[] {
  // MEL-34: em voo livre nada sai; o pouso vira um `world:teleport` autoritativo e os
  // limites anti-teleporte do servidor seguem intactos.
  if (publish) {
    sync.publishLocalFrame({ ...frame, position: wrapPosition(layout, frame.position) }, nowMs);
  }
  return sync
    .sampleRemoteAvatars(nowMs)
    .map((view) => ({ ...view, position: nearestImage(layout, frame.position, view.position) }));
}

function poseLocalAvatar(
  avatar: CharacterAvatar,
  frame: LocalAvatarFrame,
  reducedMotion: boolean,
): void {
  avatar.root.position.set(frame.position.x, frame.position.y, frame.position.z);
  avatar.root.rotation.y = frame.yawRad;
  const planarSpeed = Math.hypot(frame.velocity.x, frame.velocity.z);
  const clip = resolveLocomotionClip(frame.locomotion, planarSpeed);
  const leanTarget =
    !reducedMotion && clip === 'sprint' && planarSpeed >= CHIBI_MOVEMENT.SPRINT_THRESHOLD_MPS
      ? 0.055
      : 0;
  avatar.root.rotation.x += (leanTarget - avatar.root.rotation.x) * 0.18;
  avatar.play(
    clip,
    reducedMotion,
    locomotionPlaybackScale(frame.locomotion, planarSpeed, clip, avatar.cadence),
  );
}

export function publishRestingPresence(
  sync: WorldSyncPort,
  layout: WorldMapLayout,
  frame: LocalAvatarFrame | null,
): void {
  if (!frame) return;
  const resting = restingFrame(frame);
  sync.publishLocalFrame(
    { ...resting, position: wrapPosition(layout, resting.position) },
    performance.now(),
  );
}

export interface WorldFrameParts {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly sync: WorldSyncPort;
  readonly layout: WorldMapLayout;
  readonly character: ChibiCharacterController;
  readonly followCamera: ChibiFollowCamera;
  readonly local: LocalAvatarSlot;
  readonly ground: WorldGround;
  readonly shadows: WorldShadows;
  readonly remotes: ReturnType<typeof createRemoteAvatarsView>;
  readonly stamina: StaminaGauge;
  readonly freeFlight?: FreeFlightSource;
}

function steerCharacter(
  parts: WorldFrameParts,
  input: ChibiInputState,
  dtSec: number,
): LocalAvatarFrame {
  const flight = parts.freeFlight?.read();
  if (flight?.active) {
    const velocity = freeFlightVelocity(
      input,
      flight.vertical,
      parts.followCamera.heading(),
      flight.speedMultiplier,
    );
    return parts.character.fly(dtSec, velocity, flight.noclip);
  }
  const gated = parts.stamina.gate(input);
  const frame = parts.character.update(dtSec, gated, parts.followCamera.heading());
  parts.stamina.settle({
    sprinting: gated.superSprint && (gated.forward !== 0 || gated.right !== 0),
    dashed: parts.character.consumeDashStarted(),
    dtSec,
  });
  return frame;
}

export interface WorldFrameInput {
  readonly read: () => ChibiInputState;
  readonly reset: () => void;
}

export function bindWorldFrameStep(
  parts: WorldFrameParts,
  playerInput: WorldFrameInput,
  reducedMotion: () => boolean,
  perfProbe?: WorldPerfProbe,
): () => LocalAvatarFrame | null {
  const { engine, scene, sync, layout, character, followCamera, local, ground, shadows } = parts;
  let lastFrame: LocalAvatarFrame | null = null;
  scene.onAfterPhysicsObservable.add(() => {
    const dtSec = Math.min(MAX_FRAME_DT_SEC, engine.getDeltaTime() / 1000);
    if (dtSec <= 0) return;

    const logicStart = performance.now();
    const correction = sync.consumeCorrection();
    if (correction) applyServerCorrection(layout, correction, character, followCamera);
    const arrival = sync.consumeTeleport();
    if (arrival) {
      arriveAtTeleport(parts, arrival);
      playerInput.reset();
    }

    const frame = steerCharacter(parts, playerInput.read(), dtSec);
    lastFrame = frame;
    const avatar = local.current();
    poseLocalAvatar(avatar, frame, reducedMotion());
    followCamera.follow(avatar.root.position, dtSec);
    const groundStart = performance.now();
    ground.follow(frame.position.x, frame.position.z);
    const groundMs = performance.now() - groundStart;
    shadows.follow(frame.position.x, frame.position.y, frame.position.z);
    const flying = parts.freeFlight?.read().active === true;
    const nearby = exchangeWithPeers(sync, layout, frame, performance.now(), !flying);
    parts.remotes.render(nearby, reducedMotion());
    setGrassActors(scene, [frame.position, ...nearby.map((view) => view.position)]);
    perfProbe?.recordWorldBuildMs(groundMs);
    perfProbe?.recordLogicMs(Math.max(0, performance.now() - logicStart - groundMs));
  });
  return () => lastFrame;
}
