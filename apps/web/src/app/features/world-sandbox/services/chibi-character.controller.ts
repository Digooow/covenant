import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import {
  type CharacterSurfaceInfo,
  CharacterSupportedState,
  PhysicsCharacterController,
} from '@babylonjs/core/Physics/v2/characterController';
import type { Scene } from '@babylonjs/core/scene';
import type { LocalAvatarFrame } from '../../../core/engine-ports/world-sandbox.port';
import {
  CHIBI_MOVEMENT,
  type ChibiInputState,
  type PlanarVelocity,
  approachPlanarVelocity,
  computeDesiredPlanarVelocity,
  dampAngle,
  resolveLocomotion,
  yawFromPlanarVelocity,
} from './chibi-locomotion.model';

const UP = new Vector3(0, 1, 0);
const DOWN = new Vector3(0, -1, 0);
const GRAVITY = new Vector3(0, -9.81, 0);
const HALF_HEIGHT_OFFSET = new Vector3(0, CHIBI_MOVEMENT.HEIGHT_M / 2, 0);
const KILL_PLANE_Y = -20;

/**
 * Controlador cinemático sobre o `PhysicsCharacterController` do Havok:
 * movimento relativo à câmera, step-up/rampas pelo solver de superfície, pulo e gravidade.
 * Posições públicas são sempre dos pés (mesma convenção do contrato de sync).
 */
export class ChibiCharacterController {
  private readonly controller: PhysicsCharacterController;
  private planar: PlanarVelocity = { x: 0, z: 0 };
  private yawRad = 0;

  constructor(
    scene: Scene,
    private readonly spawnFeet: Vector3,
  ) {
    this.controller = new PhysicsCharacterController(
      spawnFeet.add(HALF_HEIGHT_OFFSET),
      { capsuleHeight: CHIBI_MOVEMENT.HEIGHT_M, capsuleRadius: CHIBI_MOVEMENT.CAPSULE_RADIUS_M },
      scene,
    );
  }

  get yaw(): number {
    return this.yawRad;
  }

  feetPosition(): Vector3 {
    return this.controller.getPosition().subtract(HALF_HEIGHT_OFFSET);
  }

  teleportFeet(feet: Vector3): void {
    this.controller.setPosition(feet.add(HALF_HEIGHT_OFFSET));
    this.controller.setVelocity(Vector3.Zero());
    this.planar = { x: 0, z: 0 };
  }

  update(dtSec: number, input: ChibiInputState, cameraHeading: number): LocalAvatarFrame {
    const support = this.controller.checkSupport(dtSec, DOWN);
    const grounded = support.supportedState === CharacterSupportedState.SUPPORTED;
    const velocity = this.computeVelocity(dtSec, input, cameraHeading, support);
    this.controller.setVelocity(velocity);
    this.controller.integrate(dtSec, support, GRAVITY);

    if (this.controller.getPosition().y < KILL_PLANE_Y) this.teleportFeet(this.spawnFeet);
    this.yawRad = dampAngle(
      this.yawRad,
      yawFromPlanarVelocity(this.planar, this.yawRad),
      CHIBI_MOVEMENT.TURN_RATE_PER_SEC,
      dtSec,
    );

    const feet = this.feetPosition();
    return {
      position: { x: feet.x, y: feet.y, z: feet.z },
      velocity: { x: velocity.x, y: velocity.y, z: velocity.z },
      yawRad: this.yawRad,
      locomotion: resolveLocomotion({
        grounded: grounded && !input.jump,
        verticalSpeed: velocity.y,
        planarSpeed: Math.hypot(this.planar.x, this.planar.z),
      }),
    };
  }

  dispose(): void {
    this.controller.dispose();
  }

  private computeVelocity(
    dtSec: number,
    input: ChibiInputState,
    heading: number,
    surface: CharacterSurfaceInfo,
  ): Vector3 {
    const grounded = surface.supportedState === CharacterSupportedState.SUPPORTED;
    const current = this.controller.getVelocity();
    const desired = computeDesiredPlanarVelocity(input, heading);
    this.planar = approachPlanarVelocity(this.planar, desired, dtSec, grounded);
    if (!grounded) {
      return new Vector3(this.planar.x, current.y + GRAVITY.y * dtSec, this.planar.z);
    }
    if (input.jump) {
      return new Vector3(this.planar.x, CHIBI_MOVEMENT.JUMP_SPEED_MPS, this.planar.z);
    }
    const forward = new Vector3(Math.sin(this.yawRad), 0, Math.cos(this.yawRad));
    return this.controller.calculateMovement(
      dtSec,
      forward,
      surface.averageSurfaceNormal,
      current,
      surface.averageSurfaceVelocity,
      new Vector3(this.planar.x, 0, this.planar.z),
      UP,
    );
  }
}
