import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import {
  WORLD_SYNC_LIMITS,
  type WorldMapLayout,
  type WorldVector3,
  nearestImage,
  sampleSurfaceHeight,
  wrapPosition,
} from '@covenant/shared';
import type { CharacterAvatar } from '../../../core/engine-ports/character-kit/character-avatar.assembler';
import type {
  FreeFlightSource,
  LocalAvatarFrame,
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
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { CpuPressureLevel, WorldFollowMotion } from './world-chunk-streamer.model';
import type { WorldStreamerPerfStats } from './world-chunk-streamer';
import type { WorldGenWorkerStat } from './world-gen.pool';
import {
  type WorldGroundReadiness,
  type WorldLoadStep,
  holdIfOutrun,
  holdIfViewDefective,
  stepWorldLoad,
} from './world-load-step';
import { createPeerScratch, exchangeWithPeers } from './world-peer-exchange';
import type { WorldViewWedge } from './world-view-wedge.model';
export { attachWorldFpsWatchdog } from './world-fps-watchdog';
import type { WorldPerfProbe } from './world-perf-probe';
import type { WorldShadows } from './world-shadows.view';
import { restingFrame } from './world-session-suspension';
import { setGrassActors } from './world-wind.model';
import type { FixedRegion } from './world-region-scenery';
import type { TrunkLookup } from './world-scenery-trunks.util';
import type { HeroXray } from './world-hero-xray.view';
import type { ShaderWarmTarget } from './world-shader-warmup';

const MAX_FRAME_DT_SEC = 1 / 20;
const CAMERA_SNAP_DISTANCE_M = 6;
const HIGH_FLIGHT_COLLIDER_SKIP_M = 35;

export interface WorldGround {
  readonly ready?: () => Promise<void>;
  /** Malhas escondidas de tudo que pode aparecer (todos os biomas), para compilar na entrada. */
  readonly warmTargets?: () => ShaderWarmTarget[];
  /** Monta já o pedaço (malha + colisor) sob um ponto, para um pouso longe não cair no vazio. */
  readonly primeAt?: (x: number, z: number) => void;
  readonly follow: (
    x: number,
    z: number,
    skipSceneryColliders?: boolean,
    motion?: WorldFollowMotion,
  ) => void;
  readonly terrainMaterial?: StandardMaterial;
  /** Atualiza o foco do jogador no canal `SharedArrayBuffer` do worker de simulação (`sim-1`). */
  readonly syncSimulation?: (x: number, y: number, z: number, nowMs: number) => void;
  /** O que falta em volta do ponto: chão, colisores, horizonte, natureza e grama (com `view`, só o visível). */
  readonly readiness?: (x: number, z: number, view?: WorldViewWedge) => WorldGroundReadiness;
  /** Pedaço do ponto e o anel em volta já montados. */
  readonly isAreaLoaded?: (x: number, z: number) => boolean;
  readonly perfStats?: () => WorldStreamerPerfStats;
  readonly resetPerf?: () => void;
  readonly workerStats?: () => readonly WorldGenWorkerStat[];
  /** Leitura de pressão térmica/CPU (`PressureObserver`), quando suportada pelo navegador. */
  readonly cpuPressure?: () => CpuPressureLevel;
  /** Troncos em volta de um ponto: a câmera encosta neles em vez de atravessar. */
  readonly trunksNear?: TrunkLookup;
  /** Altura rápida via `heightField` do chunk carregado (null fora da área). */
  readonly sampleHeight?: (x: number, z: number) => number | null;
  /** Região com objetos fixos do servidor (`?regiao=fixa`). */
  readonly fixedRegion?: FixedRegion | null;
  readonly dispose: () => void;
}

/** Pés de um pouso longe: nunca abaixo do relevo atual (posição salva pode ser de outro terreno). */
function landingFeet(layout: WorldMapLayout, point: WorldVector3): Vector3 {
  const surface = sampleSurfaceHeight(layout, { x: point.x, z: point.z });
  const y = Math.max(point.y, surface + WORLD_SYNC_LIMITS.TELEPORT_LIFT_M);
  return new Vector3(point.x, y, point.z);
}

function applyServerCorrection(
  parts: WorldFrameParts,
  correction: WorldVector3,
  nowMs: number,
): void {
  const { layout, character, followCamera, ground } = parts;
  const local = nearestImage(layout, character.feetPosition(), correction);
  const near = new Vector3(local.x, local.y, local.z);
  if (Vector3.Distance(near, character.feetPosition()) <= CAMERA_SNAP_DISTANCE_M) {
    character.teleportFeet(near);
    return;
  }
  // Ao recarregar, o spawn restaurado cai num pedaço ainda sem colisor: monta antes de pousar
  // e segura o jogo na tela de carregamento até o lugar novo estar pronto.
  const feet = landingFeet(layout, local);
  ground.primeAt?.(feet.x, feet.z);
  parts.load?.gate.hold('viagem', nowMs);
  character.teleportFeet(feet);
  followCamera.snapTo(feet);
}

function arriveAtTeleport(parts: WorldFrameParts, arrival: WorldVector3, nowMs: number): void {
  const feet = new Vector3(arrival.x, arrival.y + WORLD_SYNC_LIMITS.TELEPORT_LIFT_M, arrival.z);
  (parts.ground.primeAt ?? parts.ground.follow)(feet.x, feet.z);
  parts.load?.gate.hold('viagem', nowMs);
  parts.character.teleportFeet(feet);
  parts.followCamera.snapTo(feet);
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
  readonly engine: AbstractEngine;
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
  /** Tela de carregamento: segura o herói até o mundo em volta estar pronto. */
  readonly load?: WorldLoadStep;
  /** Contorno do herói através das copas com a câmera acima delas. */
  readonly heroXray?: HeroXray;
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

/** Com a tela de carregamento na frente o herói fica parado; ao soltar, o que foi apertado é descartado. */
function steerOrHold(
  parts: WorldFrameParts,
  playerInput: WorldFrameInput,
  dtSec: number,
  flight: ReturnType<NonNullable<WorldFrameParts['freeFlight']>['read']> | undefined,
  nowMs: number,
): LocalAvatarFrame {
  const flying = flight?.active === true;
  holdIfOutrun(parts, flying, nowMs);
  holdIfViewDefective(parts, flying, nowMs);
  const loadState = stepWorldLoad(parts, flying, nowMs);
  if (loadState === 'holding') return parts.character.holdFrame();
  if (loadState === 'released') playerInput.reset();
  return steerCharacter(parts, playerInput.read(), dtSec, flight);
}

function followGroundForFrame(
  { ground, followCamera }: WorldFrameParts,
  frame: LocalAvatarFrame,
  flight: ReturnType<NonNullable<WorldFrameParts['freeFlight']>['read']> | undefined,
): { readonly groundMs: number; readonly altitudeAboveGroundM: number } {
  const groundY = ground.sampleHeight?.(frame.position.x, frame.position.z);
  const altitudeAboveGroundM =
    groundY !== null && groundY !== undefined
      ? Math.max(0, frame.position.y - groundY)
      : frame.position.y;
  const skipColliders =
    flight?.active === true &&
    (flight.noclip ||
      flight.speedMultiplier > 2 ||
      altitudeAboveGroundM > HIGH_FLIGHT_COLLIDER_SKIP_M);
  const start = performance.now();
  ground.follow(frame.position.x, frame.position.z, skipColliders, {
    flying: flight?.active === true,
    speedMps: Math.hypot(frame.velocity.x, frame.velocity.z),
    altitudeAboveGroundM,
    focusY: frame.position.y,
    eyeY: followCamera.camera.globalPosition.y,
  });
  return { groundMs: performance.now() - start, altitudeAboveGroundM };
}

export function bindWorldFrameStep(
  parts: WorldFrameParts,
  playerInput: WorldFrameInput,
  reducedMotion: () => boolean,
  perfProbe?: WorldPerfProbe,
): () => LocalAvatarFrame | null {
  const { engine, scene, sync, layout, followCamera, local, ground, shadows } = parts;
  const scratch = createPeerScratch();
  let lastFrame: LocalAvatarFrame | null = null;
  scene.onAfterPhysicsObservable.add(() => {
    const dtSec = Math.min(MAX_FRAME_DT_SEC, engine.getDeltaTime() / 1000);
    if (dtSec <= 0) return;

    const logicStart = performance.now();
    const correction = sync.consumeCorrection();
    if (correction) applyServerCorrection(parts, correction, logicStart);
    const arrival = sync.consumeTeleport();
    if (arrival) {
      arriveAtTeleport(parts, arrival, logicStart);
      playerInput.reset();
    }

    const flight = parts.freeFlight?.read();
    const frame = steerOrHold(parts, playerInput, dtSec, flight, logicStart);
    lastFrame = frame;
    const avatar = local.current();
    poseLocalAvatar(avatar, frame, reducedMotion());
    followCamera.follow(avatar.root.position, dtSec);
    const view = followCamera.camera;
    parts.heroXray?.update(avatar.root, view.radius * Math.cos(view.beta));
    const { groundMs, altitudeAboveGroundM } = followGroundForFrame(parts, frame, flight);
    ground.syncSimulation?.(frame.position.x, frame.position.y, frame.position.z, logicStart);
    const speedMps = Math.hypot(frame.velocity.x, frame.velocity.z);
    shadows.follow(
      frame.position.x,
      frame.position.y,
      frame.position.z,
      altitudeAboveGroundM,
      speedMps,
    );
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
