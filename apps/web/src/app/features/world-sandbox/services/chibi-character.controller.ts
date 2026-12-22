import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import {
  type CharacterSurfaceInfo,
  CharacterSupportedState,
  PhysicsCharacterController,
} from '@babylonjs/core/Physics/v2/characterController';
import type { Scene } from '@babylonjs/core/scene';
import type { AvatarLocomotion, WorldVector3 } from '@covenant/shared';
import type { LocalAvatarFrame } from '../../../core/engine-ports/world-sandbox.port';
import {
  CHIBI_MOVEMENT,
  type ChibiInputState,
  GROUNDED_JUMP_WINDOW,
  type JumpWindow,
  type PlanarVelocity,
  advanceJumpWindow,
  airborneVerticalSpeed,
  approachPlanarVelocity,
  computeDesiredPlanarVelocity,
  dampAngle,
  dashPlanarVelocity,
  resolveLocomotion,
  yawFromPlanarVelocity,
} from './chibi-locomotion.model';

const UP = new Vector3(0, 1, 0);
const DOWN = new Vector3(0, -1, 0);
const NO_EXTERNAL_GRAVITY = Vector3.Zero();
const HALF_HEIGHT_OFFSET = new Vector3(0, CHIBI_MOVEMENT.HEIGHT_M / 2, 0);
const KILL_PLANE_Y = -20;
const SOLVER_FULL_RESPONSE = 1;
const SOLVER_MAX_ACCELERATION_MPS2 = 10_000;
const FLIGHT_FLOOR_Y = KILL_PLANE_Y + CHIBI_MOVEMENT.HEIGHT_M;
const FLIGHT_MOVING_MPS = 0.5;

type GroundContact = 'grounded' | 'leaving' | 'airborne';

export class ChibiCharacterController {
  private readonly controller: PhysicsCharacterController;
  private planar: PlanarVelocity = { x: 0, z: 0 };
  private yawRad = 0;
  private jumpWindow: JumpWindow = GROUNDED_JUMP_WINDOW;
  private dashSec = 0;
  private dashCooldownSec = 0;
  private dashStarted = false;
  private readonly scratchFeet = Vector3.Zero();
  private readonly scratchCmdVel = Vector3.Zero();
  private readonly scratchForward = Vector3.Zero();
  private readonly scratchDesiredPlanar = Vector3.Zero();
  private readonly scratchFrame: {
    readonly position: { x: number; y: number; z: number };
    readonly velocity: { x: number; y: number; z: number };
    yawRad: number;
    locomotion: AvatarLocomotion;
  } = {
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    yawRad: 0,
    locomotion: 'idle',
  };

  constructor(
    scene: Scene,
    private readonly spawnFeet: Vector3,
  ) {
    this.controller = new PhysicsCharacterController(
      spawnFeet.add(HALF_HEIGHT_OFFSET),
      { capsuleHeight: CHIBI_MOVEMENT.HEIGHT_M, capsuleRadius: CHIBI_MOVEMENT.CAPSULE_RADIUS_M },
      scene,
    );
    this.controller.acceleration = SOLVER_FULL_RESPONSE;
    this.controller.maxAcceleration = SOLVER_MAX_ACCELERATION_MPS2;
    this.controller.maxStepHeight = CHIBI_MOVEMENT.MAX_STEP_HEIGHT_M;
  }

  get yaw(): number {
    return this.yawRad;
  }

  feetPosition(): Vector3 {
    return this.controller.getPosition().subtractToRef(HALF_HEIGHT_OFFSET, this.scratchFeet);
  }

  teleportFeet(feet: Vector3): void {
    this.controller.setPosition(feet.add(HALF_HEIGHT_OFFSET));
    this.controller.setVelocity(Vector3.Zero());
    this.planar = { x: 0, z: 0 };
    this.jumpWindow = GROUNDED_JUMP_WINDOW;
    this.dashSec = 0;
  }

  consumeDashStarted(): boolean {
    const started = this.dashStarted;
    this.dashStarted = false;
    return started;
  }

  update(dtSec: number, input: ChibiInputState, cameraHeading: number): LocalAvatarFrame {
    const support = this.controller.checkSupport(dtSec, DOWN);
    const step = advanceJumpWindow(this.jumpWindow, {
      supported: support.supportedState === CharacterSupportedState.SUPPORTED,
      jumpPressed: input.jump,
      verticalSpeed: this.controller.getVelocity().y,
      dtSec,
    });
    this.jumpWindow = step.next;
    const contact = this.groundContact(support);
    this.steerPlanar(dtSec, input, cameraHeading, contact);
    this.controller.setVelocity(this.commandVelocity(dtSec, contact, step.launch, support));
    this.controller.integrate(dtSec, support, NO_EXTERNAL_GRAVITY);

    if (this.controller.getPosition().y < KILL_PLANE_Y) this.teleportFeet(this.spawnFeet);
    this.yawRad = dampAngle(
      this.yawRad,
      yawFromPlanarVelocity(this.planar, this.yawRad),
      CHIBI_MOVEMENT.TURN_RATE_PER_SEC,
      dtSec,
    );

    const feet = this.feetPosition();
    const velocity = this.controller.getVelocity();
    return this.writeFrame(
      feet,
      velocity,
      resolveLocomotion({
        grounded: !step.launch && contact !== 'airborne',
        verticalSpeed: velocity.y,
        planarSpeed: Math.hypot(velocity.x, velocity.z),
      }),
    );
  }

  /**
   * MEL-34: voo livre sem gravidade. Sem noclip o solver ainda colide com o relevo;
   * com noclip a cápsula anda direto e só para acima do plano de morte.
   */
  fly(dtSec: number, velocity: WorldVector3, noclip: boolean): LocalAvatarFrame {
    this.scratchCmdVel.set(velocity.x, velocity.y, velocity.z);
    if (noclip) {
      this.scratchCmdVel.scaleInPlace(dtSec).addInPlace(this.controller.getPosition());
      this.scratchCmdVel.y = Math.max(this.scratchCmdVel.y, FLIGHT_FLOOR_Y);
      this.controller.setPosition(this.scratchCmdVel);
      this.controller.setVelocity(NO_EXTERNAL_GRAVITY);
    } else {
      const support = this.controller.checkSupport(dtSec, DOWN);
      this.controller.setVelocity(this.scratchCmdVel);
      this.controller.integrate(dtSec, support, NO_EXTERNAL_GRAVITY);
    }
    this.planar = { x: 0, z: 0 };
    this.jumpWindow = GROUNDED_JUMP_WINDOW;
    this.dashSec = 0;
    const planarSpeed = Math.hypot(velocity.x, velocity.z);
    this.yawRad = dampAngle(
      this.yawRad,
      yawFromPlanarVelocity(velocity, this.yawRad),
      CHIBI_MOVEMENT.TURN_RATE_PER_SEC,
      dtSec,
    );
    const locomotion: AvatarLocomotion = planarSpeed > FLIGHT_MOVING_MPS ? 'run' : 'idle';
    return this.writeFrame(this.feetPosition(), velocity, locomotion);
  }

  private writeFrame(
    feet: WorldVector3,
    velocity: WorldVector3,
    locomotion: AvatarLocomotion,
  ): LocalAvatarFrame {
    const pos = this.scratchFrame.position;
    pos.x = feet.x;
    pos.y = feet.y;
    pos.z = feet.z;
    const vel = this.scratchFrame.velocity;
    vel.x = velocity.x;
    vel.y = velocity.y;
    vel.z = velocity.z;
    this.scratchFrame.yawRad = this.yawRad;
    this.scratchFrame.locomotion = locomotion;
    return this.scratchFrame;
  }

  dispose(): void {
    this.controller.dispose();
  }

  private steerPlanar(
    dtSec: number,
    input: ChibiInputState,
    cameraHeading: number,
    contact: GroundContact,
  ): void {
    this.dashCooldownSec = Math.max(0, this.dashCooldownSec - dtSec);
    if (input.dash && this.dashCooldownSec <= 0 && contact === 'grounded') {
      this.planar = dashPlanarVelocity(input.dash, cameraHeading, this.yawRad);
      this.dashSec = CHIBI_MOVEMENT.DASH_DURATION_SEC;
      this.dashCooldownSec = CHIBI_MOVEMENT.DASH_COOLDOWN_SEC;
      this.dashStarted = true;
      return;
    }
    if (this.dashSec > 0) {
      this.dashSec = Math.max(0, this.dashSec - dtSec);
      return;
    }
    this.planar = approachPlanarVelocity(
      this.planar,
      computeDesiredPlanarVelocity(input, cameraHeading),
      dtSec,
      contact !== 'airborne',
    );
  }

  private groundContact(support: CharacterSurfaceInfo): GroundContact {
    if (this.jumpWindow.ascending) return 'airborne';
    if (support.supportedState === CharacterSupportedState.SUPPORTED) return 'grounded';
    return this.jumpWindow.coyoteSec > 0 ? 'leaving' : 'airborne';
  }

  private commandVelocity(
    dtSec: number,
    contact: GroundContact,
    launch: boolean,
    surface: CharacterSurfaceInfo,
  ): Vector3 {
    if (launch) {
      return this.scratchCmdVel.set(this.planar.x, CHIBI_MOVEMENT.JUMP_SPEED_MPS, this.planar.z);
    }
    if (contact === 'leaving') {
      return this.scratchCmdVel.set(
        this.planar.x,
        -CHIBI_MOVEMENT.GROUND_STICK_SPEED_MPS,
        this.planar.z,
      );
    }
    if (contact === 'airborne') {
      const verticalSpeed = airborneVerticalSpeed(this.controller.getVelocity().y, dtSec);
      return this.scratchCmdVel.set(this.planar.x, verticalSpeed, this.planar.z);
    }
    this.scratchForward.set(Math.sin(this.yawRad), 0, Math.cos(this.yawRad));
    this.scratchDesiredPlanar.set(this.planar.x, 0, this.planar.z);
    return this.controller.calculateMovement(
      dtSec,
      this.scratchForward,
      surface.averageSurfaceNormal,
      this.controller.getVelocity(),
      surface.averageSurfaceVelocity,
      this.scratchDesiredPlanar,
      UP,
    );
  }
}
