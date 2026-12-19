import {
  type AvatarLocomotion,
  type CharacterKitClip,
  WORLD_SYNC_LIMITS,
  characterKitClipFor,
} from '@covenant/shared';
import {
  type ClipCadenceTable,
  KIT_CLIP_CADENCE,
  isLocomotionCycleClip,
} from '../../../core/engine-ports/character-kit/character-clip-cadence';
import type { WorldMoveInputState } from '../../../core/engine-ports/world-sandbox.port';

export interface DashAxis {
  readonly forward: number;
  readonly right: number;
}

export interface ChibiInputState extends WorldMoveInputState {
  readonly superSprint: boolean;
  readonly dash: DashAxis | null;
}

export interface PlanarVelocity {
  readonly x: number;
  readonly z: number;
}

export const IDLE_CHIBI_INPUT: ChibiInputState = {
  forward: 0,
  right: 0,
  run: false,
  jump: false,
  superSprint: false,
  dash: null,
};

export const CHIBI_MOVEMENT = {
  HEIGHT_M: 1.75,
  CAPSULE_RADIUS_M: 0.3,
  WALK_SPEED_MPS: WORLD_SYNC_LIMITS.MAX_WALK_SPEED_MPS * 0.9,
  RUN_SPEED_MPS: WORLD_SYNC_LIMITS.MAX_RUN_SPEED_MPS * 0.9,
  SPRINT_SPEED_MPS: WORLD_SYNC_LIMITS.MAX_SPRINT_SPEED_MPS * 0.9,
  DASH_SPEED_MPS: 15,
  DASH_DURATION_SEC: 0.16,
  DASH_COOLDOWN_SEC: 0.5,
  GROUND_ACCEL_MPS2: 28,
  GROUND_DECEL_MPS2: 40,
  AIR_CONTROL_FACTOR: 0.45,
  JUMP_SPEED_MPS: 5.2,
  RISE_GRAVITY_MPS2: 13.5,
  FALL_GRAVITY_MPS2: 22,
  MAX_FALL_SPEED_MPS: WORLD_SYNC_LIMITS.MAX_VERTICAL_SPEED_MPS * 0.9,
  COYOTE_SEC: 0.1,
  JUMP_BUFFER_SEC: 0.12,
  GROUND_STICK_SPEED_MPS: 3,
  MAX_STEP_HEIGHT_M: 0.35,
  TURN_RATE_PER_SEC: 18,
  MOVING_THRESHOLD_MPS: 0.15,
  RUN_THRESHOLD_MPS: 3,
  SPRINT_THRESHOLD_MPS: 9.2,
  /** Até aqui o clipe é `walk`; acima, a passada curta do andar teria de tocar rápido demais. */
  WALK_CLIP_MAX_MPS: 1.8,
  /** Daqui para cima o clipe é `sprint` (correr normal já passa da passada do `run`). */
  SPRINT_CLIP_MIN_MPS: 6,
  MIN_PLAYBACK_SCALE: 0.7,
  MAX_PLAYBACK_SCALE: 2.2,
} as const;

const TAU = Math.PI * 2;

function clampAxis(value: number): number {
  return Math.min(1, Math.max(-1, value));
}

export function mergeChibiInputs(
  primary: ChibiInputState,
  secondary: WorldMoveInputState,
): ChibiInputState {
  return {
    ...primary,
    forward: clampAxis(primary.forward + secondary.forward),
    right: clampAxis(primary.right + secondary.right),
    run: primary.run || secondary.run,
    jump: primary.jump || secondary.jump,
  };
}

function targetSpeed(input: ChibiInputState): number {
  if (input.superSprint) return CHIBI_MOVEMENT.SPRINT_SPEED_MPS;
  return input.run ? CHIBI_MOVEMENT.RUN_SPEED_MPS : CHIBI_MOVEMENT.WALK_SPEED_MPS;
}

function cameraRelative(axis: DashAxis, headingRad: number, scale: number): PlanarVelocity {
  const sin = Math.sin(headingRad);
  const cos = Math.cos(headingRad);
  return {
    x: (axis.forward * sin + axis.right * cos) * scale,
    z: (axis.forward * cos - axis.right * sin) * scale,
  };
}

export function dashPlanarVelocity(
  dash: DashAxis,
  headingRad: number,
  facingYawRad: number,
): PlanarVelocity {
  const magnitude = Math.hypot(dash.forward, dash.right);
  if (magnitude < 1e-3) {
    return {
      x: Math.sin(facingYawRad) * CHIBI_MOVEMENT.DASH_SPEED_MPS,
      z: Math.cos(facingYawRad) * CHIBI_MOVEMENT.DASH_SPEED_MPS,
    };
  }
  return cameraRelative(dash, headingRad, CHIBI_MOVEMENT.DASH_SPEED_MPS / magnitude);
}

export function cameraHeadingFromAlpha(alpha: number): number {
  return Math.atan2(-Math.cos(alpha), -Math.sin(alpha));
}

export function computeDesiredPlanarVelocity(
  input: ChibiInputState,
  headingRad: number,
): PlanarVelocity {
  const magnitude = Math.hypot(input.forward, input.right);
  if (magnitude < 1e-3) {
    return { x: 0, z: 0 };
  }
  const scale = (targetSpeed(input) * Math.min(1, magnitude)) / magnitude;
  return cameraRelative(input, headingRad, scale);
}

export function approachPlanarVelocity(
  current: PlanarVelocity,
  target: PlanarVelocity,
  dtSec: number,
  grounded: boolean,
): PlanarVelocity {
  const dx = target.x - current.x;
  const dz = target.z - current.z;
  const gap = Math.hypot(dx, dz);
  if (gap < 1e-4) {
    return target;
  }
  const accelerating = Math.hypot(target.x, target.z) > Math.hypot(current.x, current.z);
  const baseRate = accelerating
    ? CHIBI_MOVEMENT.GROUND_ACCEL_MPS2
    : CHIBI_MOVEMENT.GROUND_DECEL_MPS2;
  const rate = grounded ? baseRate : baseRate * CHIBI_MOVEMENT.AIR_CONTROL_FACTOR;
  const step = Math.min(gap, rate * Math.max(0, dtSec));
  return { x: current.x + (dx / gap) * step, z: current.z + (dz / gap) * step };
}

export function shortestAngleDelta(from: number, to: number): number {
  const delta = (((to - from) % TAU) + TAU) % TAU;
  return delta > Math.PI ? delta - TAU : delta;
}

export function normalizeAngle(angle: number): number {
  return shortestAngleDelta(0, angle);
}

export function dampAngle(
  current: number,
  target: number,
  ratePerSec: number,
  dtSec: number,
): number {
  const t = 1 - Math.exp(-ratePerSec * Math.max(0, dtSec));
  return normalizeAngle(current + shortestAngleDelta(current, target) * t);
}

export function yawFromPlanarVelocity(velocity: PlanarVelocity, fallbackYaw: number): number {
  return Math.hypot(velocity.x, velocity.z) < CHIBI_MOVEMENT.MOVING_THRESHOLD_MPS
    ? fallbackYaw
    : Math.atan2(velocity.x, velocity.z);
}

export interface JumpWindow {
  readonly coyoteSec: number;
  readonly bufferSec: number;
  readonly ascending: boolean;
}

export interface JumpWindowStep {
  readonly next: JumpWindow;
  readonly launch: boolean;
}

export const GROUNDED_JUMP_WINDOW: JumpWindow = {
  coyoteSec: CHIBI_MOVEMENT.COYOTE_SEC,
  bufferSec: 0,
  ascending: false,
};

export function advanceJumpWindow(
  previous: JumpWindow,
  params: {
    readonly supported: boolean;
    readonly jumpPressed: boolean;
    readonly verticalSpeed: number;
    readonly dtSec: number;
  },
): JumpWindowStep {
  const dtSec = Math.max(0, params.dtSec);
  const ascending = previous.ascending && params.verticalSpeed > 0;
  const bufferSec = params.jumpPressed
    ? CHIBI_MOVEMENT.JUMP_BUFFER_SEC
    : Math.max(0, previous.bufferSec - dtSec);
  const coyoteSec =
    params.supported && !ascending
      ? CHIBI_MOVEMENT.COYOTE_SEC
      : Math.max(0, previous.coyoteSec - dtSec);
  if (bufferSec > 0 && coyoteSec > 0) {
    return { next: { coyoteSec: 0, bufferSec: 0, ascending: true }, launch: true };
  }
  return { next: { coyoteSec, bufferSec, ascending }, launch: false };
}

export function airborneVerticalSpeed(verticalSpeed: number, dtSec: number): number {
  const gravity =
    verticalSpeed > 0 ? CHIBI_MOVEMENT.RISE_GRAVITY_MPS2 : CHIBI_MOVEMENT.FALL_GRAVITY_MPS2;
  return Math.max(-CHIBI_MOVEMENT.MAX_FALL_SPEED_MPS, verticalSpeed - gravity * Math.max(0, dtSec));
}

export function resolveLocomotion(params: {
  readonly grounded: boolean;
  readonly verticalSpeed: number;
  readonly planarSpeed: number;
}): AvatarLocomotion {
  if (!params.grounded) {
    return params.verticalSpeed > 0 ? 'jump' : 'fall';
  }
  if (params.planarSpeed < CHIBI_MOVEMENT.MOVING_THRESHOLD_MPS) return 'idle';
  return params.planarSpeed > CHIBI_MOVEMENT.RUN_THRESHOLD_MPS ? 'run' : 'walk';
}

/** Escolhe o clipe de passos pela velocidade, para a passada do clipe chegar perto do chão. */
export function resolveLocomotionClip(
  locomotion: AvatarLocomotion,
  planarSpeed: number,
): CharacterKitClip {
  if (locomotion !== 'walk' && locomotion !== 'run') return characterKitClipFor(locomotion);
  if (planarSpeed >= CHIBI_MOVEMENT.SPRINT_CLIP_MIN_MPS) return 'sprint';
  return planarSpeed > CHIBI_MOVEMENT.WALK_CLIP_MAX_MPS ? 'run' : 'walk';
}

/**
 * Ritmo do clipe proporcional à velocidade real (pés sem deslizar), dentro de limites para a
 * cadência não ficar frenética nas velocidades altas do jogo.
 */
export function locomotionPlaybackScale(
  locomotion: AvatarLocomotion,
  planarSpeed: number,
  clip?: CharacterKitClip,
  cadence: ClipCadenceTable = KIT_CLIP_CADENCE,
): number {
  if (locomotion !== 'walk' && locomotion !== 'run') return 1;
  const activeClip = clip ?? resolveLocomotionClip(locomotion, planarSpeed);
  if (!isLocomotionCycleClip(activeClip)) return 1;
  const ratio = Math.max(0, planarSpeed) / cadence[activeClip].naturalMps;
  return Math.min(
    CHIBI_MOVEMENT.MAX_PLAYBACK_SCALE,
    Math.max(CHIBI_MOVEMENT.MIN_PLAYBACK_SCALE, ratio),
  );
}
