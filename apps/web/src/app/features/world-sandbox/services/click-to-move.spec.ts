import { IDLE_CHIBI_INPUT, computeDesiredPlanarVelocity } from './chibi-locomotion.model';
import {
  CLICK_TO_MOVE,
  type ClickToMove,
  rayTerrainHit,
  steerTowardsDestination,
  withClickToMove,
} from './click-to-move';

const FLAT_GROUND = () => 0;

describe('Click to move', () => {
  it('finds where a downward camera ray meets the terrain', () => {
    const ray = { origin: { x: 0, y: 10, z: 0 }, direction: { x: 0.6, y: -0.8, z: 0 } };
    const hit = rayTerrainHit(ray, FLAT_GROUND);
    expect(hit?.x).toBeCloseTo(7.5, 1);
    expect(hit?.y).toBe(0);

    const hill = rayTerrainHit(ray, (x) => (x > 3 ? 5 : 0));
    expect(hill?.x).toBeGreaterThan(3);
    expect(hill?.x).toBeLessThan(4);
    expect(hill?.y).toBe(5);
  });

  it('ignores rays that never reach the ground', () => {
    const skyward = { origin: { x: 0, y: 2, z: 0 }, direction: { x: 0, y: 1, z: 0 } };
    expect(rayTerrainHit(skyward, FLAT_GROUND)).toBeNull();
  });

  it('samples the terrain once per march step and refinement, ending on the ground', () => {
    const ray = { origin: { x: 0, y: 10, z: 0 }, direction: { x: 0.6, y: -0.8, z: 0 } };
    const samples: number[] = [];
    const hit = rayTerrainHit(ray, (x) => {
      samples.push(x);
      return 0;
    });
    const marchSteps = Math.ceil(12.5 / CLICK_TO_MOVE.PICK_STEP_M);
    expect(samples).toHaveLength(marchSteps + CLICK_TO_MOVE.REFINE_ITERATIONS + 1);
    expect(samples.at(-1)).toBe(hit?.x);
  });

  it('steers toward the destination relative to the camera and stops on arrival', () => {
    const feet = { x: 0, y: 0, z: 0 };
    const heading = Math.PI / 3;
    const input = steerTowardsDestination(feet, { x: 4, y: 0, z: 0 }, heading);
    expect(input?.run).toBe(false);
    const velocity = computeDesiredPlanarVelocity(input ?? IDLE_CHIBI_INPUT, heading);
    expect(velocity.x).toBeGreaterThan(0);
    expect(velocity.z).toBeCloseTo(0);

    const near = steerTowardsDestination(feet, { x: 0.4, y: 0, z: 0 }, 0);
    expect(Math.hypot(near?.forward ?? 0, near?.right ?? 0)).toBeLessThan(1);
    const arrived = { x: CLICK_TO_MOVE.ARRIVE_RADIUS_M / 2, y: 0, z: 0 };
    expect(steerTowardsDestination(feet, arrived, 0)).toBeNull();
  });

  it('lets the keyboard override and cancel mouse movement', () => {
    const steered = { ...IDLE_CHIBI_INPUT, forward: 1 };
    const clickToMove: ClickToMove = {
      steer: vi.fn(() => steered),
      superSprint: vi.fn(() => false),
      cancel: vi.fn(),
      dispose: vi.fn(),
    };
    const feet = { x: 0, y: 0, z: 0 };
    const keyboard = { ...IDLE_CHIBI_INPUT, right: 1 };
    expect(withClickToMove(keyboard, clickToMove, feet, 0)).toBe(keyboard);
    expect(clickToMove.cancel).toHaveBeenCalledTimes(1);

    const sprintJump = { ...IDLE_CHIBI_INPUT, run: true, jump: true };
    expect(withClickToMove(sprintJump, clickToMove, feet, 0)).toEqual({
      ...steered,
      run: true,
      jump: true,
    });
  });
});
