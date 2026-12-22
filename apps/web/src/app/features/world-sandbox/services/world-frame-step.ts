import type { Engine } from '@babylonjs/core/Engines/engine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import {
  type CharacterAppearance,
  WORLD_SYNC_LIMITS,
  type WorldMapLayout,
  type WorldVector3,
  nearestImage,
  nearestImageInto,
  sampleSurfaceHeight,
  wrapPosition,
  wrapPositionInto,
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
  /** Monta já o pedaço (malha + colisor) sob um ponto, para um pouso longe não cair no vazio. */
  readonly primeAt?: (x: number, z: number) => void;
  readonly follow: (x: number, z: number, skipSceneryColliders?: boolean) => void;
  readonly perfStats?: () => WorldStreamerPerfStats;
  readonly resetPerf?: () => void;
  readonly workerStats?: () => readonly WorldGenWorkerStat[];
  readonly dispose: () => void;
}

/** Pés de um pouso longe: nunca abaixo do relevo atual (posição salva pode ser de outro terreno). */
function landingFeet(layout: WorldMapLayout, point: WorldVector3): Vector3 {
  const surface = sampleSurfaceHeight(layout, { x: point.x, z: point.z });
  const y = Math.max(point.y, surface + WORLD_SYNC_LIMITS.TELEPORT_LIFT_M);
  return new Vector3(point.x, y, point.z);
}

function applyServerCorrection(parts: WorldFrameParts, correction: WorldVector3): void {
  const { layout, character, followCamera, ground } = parts;
  const local = nearestImage(layout, character.feetPosition(), correction);
  const near = new Vector3(local.x, local.y, local.z);
  if (Vector3.Distance(near, character.feetPosition()) <= CAMERA_SNAP_DISTANCE_M) {
    character.teleportFeet(near);
    return;
  }
  // Ao recarregar, o spawn restaurado cai num pedaço ainda sem colisor: monta antes de pousar.
  const feet = landingFeet(layout, local);
  ground.primeAt?.(feet.x, feet.z);
  character.teleportFeet(feet);
  followCamera.snapTo(feet);
}

function arriveAtTeleport(parts: WorldFrameParts, arrival: WorldVector3): void {
  const feet = new Vector3(arrival.x, arrival.y + WORLD_SYNC_LIMITS.TELEPORT_LIFT_M, arrival.z);
  (parts.ground.primeAt ?? parts.ground.follow)(feet.x, feet.z);
  parts.character.teleportFeet(feet);
  parts.followCamera.snapTo(feet);
}

interface MutableVector3 {
  x: number;
  y: number;
  z: number;
}

interface MutableLocalFrame {
  readonly position: MutableVector3;
  readonly velocity: MutableVector3;
  yawRad: number;
  locomotion: LocalAvatarFrame['locomotion'];
}

interface MutableRemoteSlot {
  accountId: string;
  username: string;
  readonly position: MutableVector3;
  yawRad: number;
  locomotion: RemoteAvatarView['locomotion'];
  appearance?: CharacterAppearance;
}

interface PeerScratch {
  readonly local: MutableLocalFrame;
  readonly pool: MutableRemoteSlot[];
  readonly nearby: RemoteAvatarView[];
  readonly actors: WorldVector3[];
}

function exchangeWithPeers(
  sync: WorldSyncPort,
  layout: WorldMapLayout,
  frame: LocalAvatarFrame,
  nowMs: number,
  publish: boolean,
  scratch: PeerScratch,
): readonly RemoteAvatarView[] {
  // MEL-34: em voo livre nada sai; o pouso vira um `world:teleport` autoritativo e os
  // limites anti-teleporte do servidor seguem intactos.
  if (publish) {
    wrapPositionInto(layout, frame.position, scratch.local.position);
    scratch.local.velocity.x = frame.velocity.x;
    scratch.local.velocity.y = frame.velocity.y;
    scratch.local.velocity.z = frame.velocity.z;
    scratch.local.yawRad = frame.yawRad;
    scratch.local.locomotion = frame.locomotion;
    sync.publishLocalFrame(scratch.local, nowMs);
  }
  const raw = sync.sampleRemoteAvatars(nowMs);
  scratch.nearby.length = 0;
  scratch.actors.length = 1;
  scratch.actors[0] = frame.position;
  for (let i = 0; i < raw.length; i += 1) {
    const view = raw[i];
    if (!view) continue;
    let slot = scratch.pool[i];
    if (!slot) {
      slot = {
        accountId: view.accountId,
        username: view.username,
        position: { x: 0, y: 0, z: 0 },
        yawRad: view.yawRad,
        locomotion: view.locomotion,
        appearance: view.appearance,
      };
      scratch.pool[i] = slot;
    } else {
      slot.accountId = view.accountId;
      slot.username = view.username;
      slot.yawRad = view.yawRad;
      slot.locomotion = view.locomotion;
      slot.appearance = view.appearance;
    }
    nearestImageInto(layout, frame.position, view.position, slot.position);
    scratch.nearby.push(slot);
    scratch.actors.push(slot.position);
  }
  return scratch.nearby;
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
  flight: ReturnType<NonNullable<WorldFrameParts['freeFlight']>['read']> | undefined,
): LocalAvatarFrame {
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
  const { engine, scene, sync, layout, followCamera, local, ground, shadows } = parts;
  const scratch: PeerScratch = {
    local: {
      position: { x: 0, y: 0, z: 0 },
      velocity: { x: 0, y: 0, z: 0 },
      yawRad: 0,
      locomotion: 'idle',
    },
    pool: [],
    nearby: [],
    actors: [],
  };
  let lastFrame: LocalAvatarFrame | null = null;
  scene.onAfterPhysicsObservable.add(() => {
    const dtSec = Math.min(MAX_FRAME_DT_SEC, engine.getDeltaTime() / 1000);
    if (dtSec <= 0) return;

    const logicStart = performance.now();
    const correction = sync.consumeCorrection();
    if (correction) applyServerCorrection(parts, correction);
    const arrival = sync.consumeTeleport();
    if (arrival) {
      arriveAtTeleport(parts, arrival);
      playerInput.reset();
    }

    const flight = parts.freeFlight?.read();
    const frame = steerCharacter(parts, playerInput.read(), dtSec, flight);
    lastFrame = frame;
    const avatar = local.current();
    poseLocalAvatar(avatar, frame, reducedMotion());
    followCamera.follow(avatar.root.position, dtSec);
    const skipColliders = flight?.active === true && (flight.noclip || flight.speedMultiplier > 2);
    const groundStart = performance.now();
    ground.follow(frame.position.x, frame.position.z, skipColliders);
    const groundMs = performance.now() - groundStart;
    shadows.follow(frame.position.x, frame.position.y, frame.position.z);
    const nearby = exchangeWithPeers(
      sync,
      layout,
      frame,
      performance.now(),
      flight?.active !== true,
      scratch,
    );
    parts.remotes.render(nearby, reducedMotion());
    setGrassActors(scene, scratch.actors);
    perfProbe?.recordWorldBuildMs(groundMs);
    perfProbe?.recordLogicMs(Math.max(0, performance.now() - logicStart - groundMs));
  });
  return () => lastFrame;
}
