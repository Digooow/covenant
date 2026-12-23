import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHIBI_MOVEMENT, IDLE_CHIBI_INPUT } from './chibi-locomotion.model';

const { controllerSpy } = vi.hoisted(() => ({
  controllerSpy: {
    position: { x: 0, y: 1, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    supportedState: 0,
    setPosition: vi.fn(),
    setVelocity: vi.fn(),
    checkSupport: vi.fn(),
    integrate: vi.fn(),
    calculateMovement: vi.fn(),
    dispose: vi.fn(),
  },
}));

vi.mock('@babylonjs/core/Physics/v2/characterController', () => ({
  CharacterSupportedState: { UNSUPPORTED: 0, SLIDING: 1, SUPPORTED: 2 },
  PhysicsCharacterController: class {
    acceleration = 0;
    maxAcceleration = 0;
    maxStepHeight = 0;
    constructor(initialPos: Vector3) {
      controllerSpy.position = { x: initialPos.x, y: initialPos.y, z: initialPos.z };
    }
    getPosition(): Vector3 {
      return new Vector3(
        controllerSpy.position.x,
        controllerSpy.position.y,
        controllerSpy.position.z,
      );
    }
    getVelocity(): Vector3 {
      return new Vector3(
        controllerSpy.velocity.x,
        controllerSpy.velocity.y,
        controllerSpy.velocity.z,
      );
    }
    setPosition(pos: Vector3): void {
      controllerSpy.position = { x: pos.x, y: pos.y, z: pos.z };
      controllerSpy.setPosition(pos);
    }
    setVelocity(vel: Vector3): void {
      controllerSpy.velocity = { x: vel.x, y: vel.y, z: vel.z };
      controllerSpy.setVelocity(vel);
    }
    checkSupport(dt: number, down: Vector3) {
      controllerSpy.checkSupport(dt, down);
      return {
        supportedState: controllerSpy.supportedState,
        averageSurfaceNormal: new Vector3(0, 1, 0),
        averageSurfaceVelocity: Vector3.Zero(),
      };
    }
    integrate(dt: number, support: unknown, gravity: Vector3): void {
      controllerSpy.integrate(dt, support, gravity);
    }
    calculateMovement(...args: unknown[]): Vector3 {
      controllerSpy.calculateMovement(...args);
      const desired = args[5] as Vector3;
      return desired.clone();
    }
    dispose(): void {
      controllerSpy.dispose();
    }
  },
}));

type ControllerModule = typeof import('./chibi-character.controller');
let ChibiCharacterController: ControllerModule['ChibiCharacterController'];

// Outra spec do mesmo processo pode ter carregado o controle com a física de verdade:
// recarrega o módulo para ele pegar o simulador acima.
beforeAll(async () => {
  vi.resetModules();
  ({ ChibiCharacterController } = await import('./chibi-character.controller'));
});

const IDLE = IDLE_CHIBI_INPUT;

describe('ChibiCharacterController', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    controllerSpy.position = { x: 0, y: 0, z: 0 };
    controllerSpy.velocity = { x: 0, y: 0, z: 0 };
    controllerSpy.supportedState = 2;
  });

  it('spawns centered at half height, dashes once with cooldown, and reports dash start', () => {
    const ctrl = new ChibiCharacterController({} as Scene, new Vector3(2, 3, 4));
    expect(ctrl.feetPosition().y).toBeCloseTo(3, 5);

    const dashed = ctrl.update(0.016, { ...IDLE, dash: { forward: 1, right: 0 } }, 0);
    expect(ctrl.consumeDashStarted()).toBe(true);
    expect(ctrl.consumeDashStarted()).toBe(false);
    expect(controllerSpy.calculateMovement).toHaveBeenCalledTimes(1);
    expect(Math.hypot(dashed.velocity.x, dashed.velocity.z)).toBeGreaterThan(0);

    ctrl.update(0.016, { ...IDLE, dash: { forward: 1, right: 0 } }, 0);
    expect(ctrl.consumeDashStarted()).toBe(false);
    ctrl.dispose();
    expect(controllerSpy.dispose).toHaveBeenCalledTimes(1);
  });

  it('launches jump on grounded input and respawns when falling below the kill plane', () => {
    const ctrl = new ChibiCharacterController({} as Scene, new Vector3(1, 5, -2));

    const jumped = ctrl.update(0.016, { ...IDLE, jump: true }, 0);
    expect(jumped.velocity.y).toBeCloseTo(CHIBI_MOVEMENT.JUMP_SPEED_MPS, 4);
    expect(jumped.locomotion).toBe('jump');

    controllerSpy.position = { x: 10, y: -25, z: 10 };
    controllerSpy.supportedState = 0;
    const respawned = ctrl.update(0.016, IDLE, 0);
    expect(respawned.position.x).toBeCloseTo(1, 4);
    expect(respawned.position.y).toBeCloseTo(5, 4);
    expect(respawned.position.z).toBeCloseTo(-2, 4);
  });

  it('draws the feet on the ground under a grounded hero and never lifts them', () => {
    const probe = vi.fn(() => -0.08);
    const ctrl = new ChibiCharacterController({} as Scene, new Vector3(0, 0, 0), probe);
    const grounded = ctrl.update(0.016, IDLE, 0);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(grounded.position.y).toBeCloseTo(-0.08, 5);
    expect(ctrl.feetPosition().y).toBeCloseTo(0, 5);

    probe.mockReturnValue(0.2);
    expect(ctrl.update(0.016, IDLE, 0).position.y).toBeCloseTo(0, 5);

    controllerSpy.supportedState = 0;
    probe.mockClear();
    ctrl.update(0.016, IDLE, 0);
    expect(probe).not.toHaveBeenCalled();
  });

  it('drops wall friction in the air so the hero slides off cliffs instead of sticking', () => {
    const ctrl = new ChibiCharacterController({} as Scene, new Vector3(0, 0, 0));
    const solver = ctrl as unknown as { controller: { dynamicFriction: number } };
    ctrl.update(0.016, IDLE, 0);
    expect(solver.controller.dynamicFriction).toBe(1);
    controllerSpy.supportedState = 0;
    for (let frame = 0; frame < 12; frame += 1) ctrl.update(0.016, IDLE, 0);
    expect(solver.controller.dynamicFriction).toBe(0);
  });

  it('settles on the ground below after loading and holds still without physics', () => {
    const probe = vi.fn((_feet: unknown, depth: number) => (depth > 100 ? 3.5 : null));
    const ctrl = new ChibiCharacterController({} as Scene, new Vector3(1, 10, 2), probe);
    expect(ctrl.settleOnGround(400)).toBe(true);
    expect(ctrl.feetPosition().y).toBeCloseTo(3.55, 5);
    expect(ctrl.settleOnGround(1)).toBe(false);

    const held = ctrl.holdFrame();
    expect(held.locomotion).toBe('idle');
    expect(held.velocity).toEqual({ x: 0, y: 0, z: 0 });
    expect(held.position.x).toBeCloseTo(1, 5);
    expect(controllerSpy.integrate).not.toHaveBeenCalled();
    expect(new ChibiCharacterController({} as Scene, Vector3.Zero()).settleOnGround(5)).toBe(false);
  });

  it('supports free flight with noclip floor clamp and non-noclip solver integration', () => {
    const ctrl = new ChibiCharacterController({} as Scene, new Vector3(0, 0, 0));

    const noclipFrame = ctrl.fly(1, { x: 3, y: -100, z: 4 }, true);
    expect(noclipFrame.locomotion).toBe('run');
    expect(noclipFrame.position.x).toBeCloseTo(3, 4);
    expect(noclipFrame.position.z).toBeCloseTo(4, 4);
    expect(noclipFrame.position.y).toBeGreaterThanOrEqual(-20);
    expect(controllerSpy.integrate).not.toHaveBeenCalled();

    const clipFrame = ctrl.fly(0.016, { x: 0, y: 2, z: 0 }, false);
    expect(clipFrame.locomotion).toBe('idle');
    expect(controllerSpy.integrate).toHaveBeenCalledTimes(1);

    ctrl.teleportFeet(new Vector3(7, 8, 9));
    expect(ctrl.feetPosition().x).toBeCloseTo(7, 4);
    expect(ctrl.feetPosition().y).toBeCloseTo(8, 4);
    expect(ctrl.feetPosition().z).toBeCloseTo(9, 4);
  });

  it('stops free flight at the atmosphere ceiling (MEL-70)', () => {
    const ctrl = new ChibiCharacterController({} as Scene, new Vector3(0, 11_990, 0));
    const frame = ctrl.fly(10, { x: 0, y: 500, z: 0 }, true);
    expect(frame.position.y).toBeLessThanOrEqual(12_000);
    expect(frame.velocity.y).toBe(500);
  });
});
