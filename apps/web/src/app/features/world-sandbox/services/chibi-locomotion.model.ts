import { type AvatarLocomotion, WORLD_SYNC_LIMITS } from '@covenant/shared';

export interface ChibiInputState {
  readonly forward: number;
  readonly right: number;
  readonly run: boolean;
  readonly jump: boolean;
}

export interface PlanarVelocity {
  readonly x: number;
  readonly z: number;
}

export const IDLE_CHIBI_INPUT: ChibiInputState = { forward: 0, right: 0, run: false, jump: false };

/** Escala chibi: ~1,05 m de altura, cabeça ≈ 45% do corpo. Velocidades abaixo do teto autoritativo. */
export const CHIBI_MOVEMENT = {
  HEIGHT_M: 1.05,
  CAPSULE_RADIUS_M: 0.26,
  WALK_SPEED_MPS: WORLD_SYNC_LIMITS.MAX_WALK_SPEED_MPS * 0.9,
  RUN_SPEED_MPS: WORLD_SYNC_LIMITS.MAX_RUN_SPEED_MPS * 0.9,
  GROUND_ACCEL_MPS2: 16,
  GROUND_DECEL_MPS2: 20,
  AIR_CONTROL_FACTOR: 0.35,
  JUMP_SPEED_MPS: 4.4,
  TURN_RATE_PER_SEC: 12,
  MOVING_THRESHOLD_MPS: 0.15,
  RUN_THRESHOLD_MPS: WORLD_SYNC_LIMITS.MAX_WALK_SPEED_MPS * 1.05,
} as const;

const TAU = Math.PI * 2;

/** Direção horizontal (heading) para onde a ArcRotateCamera olha, dado seu ângulo `alpha`. */
export function cameraHeadingFromAlpha(alpha: number): number {
  return Math.atan2(-Math.cos(alpha), -Math.sin(alpha));
}

/** Converte input WASD em velocidade planar desejada relativa à câmera (diagonais normalizadas). */
export function computeDesiredPlanarVelocity(
  input: ChibiInputState,
  headingRad: number,
): PlanarVelocity {
  const magnitude = Math.hypot(input.forward, input.right);
  if (magnitude < 1e-3) {
    return { x: 0, z: 0 };
  }
  const speed = input.run ? CHIBI_MOVEMENT.RUN_SPEED_MPS : CHIBI_MOVEMENT.WALK_SPEED_MPS;
  const scale = (speed * Math.min(1, magnitude)) / magnitude;
  const sin = Math.sin(headingRad);
  const cos = Math.cos(headingRad);
  return {
    x: (input.forward * sin + input.right * cos) * scale,
    z: (input.forward * cos - input.right * sin) * scale,
  };
}

/** Aproxima a velocidade atual da desejada com aceleração limitada (menos controle no ar). */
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

/** Suaviza a rotação do avatar pelo menor arco, independente de frame rate. */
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
