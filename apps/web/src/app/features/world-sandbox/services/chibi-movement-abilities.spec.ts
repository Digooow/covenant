import { WORLD_SYNC_LIMITS, computeAllowedTravel } from '@covenant/shared';
import { alphaBehindYaw } from './chibi-follow-camera';
import {
  DOUBLE_TAP_WINDOW_MS,
  createTapTracker,
  isDoubleTap,
  readChibiInput,
} from './chibi-keyboard-input';
import {
  CHIBI_MOVEMENT,
  IDLE_CHIBI_INPUT,
  computeDesiredPlanarVelocity,
  dashPlanarVelocity,
} from './chibi-locomotion.model';
import {
  CHIBI_STAMINA,
  advanceStamina,
  createStamina,
  createStaminaGauge,
  gateStaminaInput,
  withStaminaMax,
} from './chibi-stamina.model';
import { CLICK_TO_MOVE, createDoubleClickDetector, withClickToMove } from './click-to-move';
import { DEFAULT_SANDBOX_VITALS, withLiveStamina } from '../world-sandbox-hud.mappers';

const SPRINT_INPUT = { ...IDLE_CHIBI_INPUT, forward: 1, superSprint: true };

describe('Super sprint, dash and stamina', () => {
  it('super sprints faster than the run and stays inside the server budget', () => {
    const sprint = computeDesiredPlanarVelocity(SPRINT_INPUT, 0);
    expect(sprint.z).toBeCloseTo(CHIBI_MOVEMENT.SPRINT_SPEED_MPS);
    const perSend = 1000 / WORLD_SYNC_LIMITS.CLIENT_SEND_RATE_HZ;
    const dashStep = (CHIBI_MOVEMENT.DASH_SPEED_MPS * perSend) / 1000;
    expect(dashStep).toBeLessThan(computeAllowedTravel(perSend).horizontal);
  });

  it('dashes along the tapped direction relative to the camera, or forward when unknown', () => {
    const left = dashPlanarVelocity({ forward: 0, right: -1 }, 0, 0);
    expect(left.x).toBeCloseTo(-CHIBI_MOVEMENT.DASH_SPEED_MPS);
    expect(left.z).toBeCloseTo(0);
    const facing = dashPlanarVelocity({ forward: 0, right: 0 }, 0, Math.PI / 2);
    expect(facing.x).toBeCloseTo(CHIBI_MOVEMENT.DASH_SPEED_MPS);
  });

  it('drains Fôlego while super sprinting, charges dashes and refills after a pause', () => {
    const full = createStamina(120);
    const tired = advanceStamina(full, { sprinting: true, dashed: false, dtSec: 1 });
    expect(tired.current).toBeCloseTo(120 - CHIBI_STAMINA.SPRINT_DRAIN_PER_SEC);
    const dashed = advanceStamina(full, { sprinting: false, dashed: true, dtSec: 0 });
    expect(dashed.current).toBe(120 - CHIBI_STAMINA.DASH_COST);

    const waiting = advanceStamina(tired, { sprinting: false, dashed: false, dtSec: 0.1 });
    expect(waiting.current).toBe(tired.current);
    const later = advanceStamina(waiting, {
      sprinting: false,
      dashed: false,
      dtSec: CHIBI_STAMINA.REGEN_DELAY_SEC + 1,
    });
    expect(later.current).toBeGreaterThan(tired.current);
  });

  it('blocks the super sprint once exhausted until Fôlego recovers, and dashes without enough', () => {
    const empty = advanceStamina(createStamina(10), { sprinting: true, dashed: false, dtSec: 2 });
    expect(empty.exhausted).toBe(true);
    const gated = gateStaminaInput(empty, { ...SPRINT_INPUT, dash: { forward: 1, right: 0 } });
    expect(gated.superSprint).toBe(false);
    expect(gated.dash).toBeNull();
    const rested = advanceStamina(empty, { sprinting: false, dashed: false, dtSec: 10 });
    expect(rested.exhausted).toBe(false);
    expect(gateStaminaInput(rested, SPRINT_INPUT).superSprint).toBe(true);
  });

  it('follows the character sheet maximum and only reports whole-number changes', () => {
    expect(withStaminaMax(createStamina(120), 150).current).toBe(150);
    const changes: number[] = [];
    const gauge = createStaminaGauge(120, (current) => changes.push(current));
    gauge.settle({ sprinting: true, dashed: false, dtSec: 0.01 });
    gauge.settle({ sprinting: true, dashed: false, dtSec: 0.01 });
    expect(changes).toEqual([120]);
    gauge.settle({ sprinting: true, dashed: false, dtSec: 0.1 });
    expect(changes).toEqual([120, 118]);
  });

  it('shows the live Fôlego in the HUD vitals', () => {
    const vitals = withLiveStamina(DEFAULT_SANDBOX_VITALS, { current: 30, max: 120 });
    expect(vitals.staminaCurrent).toBe(30);
    expect(withLiveStamina(DEFAULT_SANDBOX_VITALS, null)).toBe(DEFAULT_SANDBOX_VITALS);
  });
});

describe('Double taps and double clicks', () => {
  it('turns two quick Shift taps into a super sprint held until Shift is released', () => {
    expect(isDoubleTap(undefined, 10)).toBe(false);
    expect(isDoubleTap(0, DOUBLE_TAP_WINDOW_MS + 1)).toBe(false);
    const taps = createTapTracker();
    taps.press('ShiftLeft', 0);
    expect(taps.consume().superSprint).toBe(false);
    taps.press('ShiftLeft', 150);
    expect(taps.consume().superSprint).toBe(true);
    taps.release(new Set());
    expect(taps.consume().superSprint).toBe(false);
  });

  it('reads axes and run from the held keys, cancelling opposite directions', () => {
    expect(readChibiInput(new Set(), false)).toMatchObject({ forward: 0, right: 0, run: false });
    const held = readChibiInput(new Set(['KeyW', 'ArrowLeft', 'ShiftRight']), true);
    expect(held).toMatchObject({ forward: 1, right: -1, run: true, jump: true });
    const opposite = readChibiInput(new Set(['KeyW', 'ArrowDown', 'KeyA', 'KeyD']), false);
    expect(opposite).toMatchObject({ forward: 0, right: 0, run: false });
  });

  it('dashes once per double tap of a movement key', () => {
    const taps = createTapTracker();
    taps.press('KeyA', 0);
    taps.press('KeyA', 120);
    expect(taps.consume().dash).toEqual({ forward: 0, right: -1 });
    expect(taps.consume().dash).toBeNull();
    taps.press('KeyA', 200);
    expect(taps.consume().dash).toBeNull();
    taps.press('KeyW', 1000);
    taps.press('KeyD', 1100);
    expect(taps.consume().dash).toBeNull();
  });

  it('super sprints to a double-clicked destination', () => {
    const doubleClicked = createDoubleClickDetector();
    expect(doubleClicked(0)).toBe(false);
    expect(doubleClicked(CLICK_TO_MOVE.DOUBLE_CLICK_WINDOW_MS - 1)).toBe(true);
    expect(doubleClicked(CLICK_TO_MOVE.DOUBLE_CLICK_WINDOW_MS + 10)).toBe(false);

    const steered = { ...IDLE_CHIBI_INPUT, forward: 1 };
    const clickToMove = {
      steer: vi.fn(() => steered),
      superSprint: vi.fn(() => true),
      cancel: vi.fn(),
      dispose: vi.fn(),
    };
    const merged = withClickToMove(IDLE_CHIBI_INPUT, clickToMove, { x: 0, y: 0, z: 0 }, 0);
    expect(merged.superSprint).toBe(true);
  });
});

describe('Camera recenter', () => {
  it('turns the camera behind the character through the shortest arc only', () => {
    const behindNorth = alphaBehindYaw(0, 0);
    expect(Math.cos(behindNorth)).toBeCloseTo(0);
    expect(Math.sin(behindNorth)).toBeCloseTo(-1);
    const spun = alphaBehindYaw(Math.PI * 4, 0);
    expect(Math.abs(spun - Math.PI * 4)).toBeLessThanOrEqual(Math.PI);
  });
});
