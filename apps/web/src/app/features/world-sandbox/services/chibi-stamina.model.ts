import type { ChibiInputState } from './chibi-locomotion.model';

export const CHIBI_STAMINA = {
  SPRINT_DRAIN_PER_SEC: 20,
  DASH_COST: 12,
  REGEN_PER_SEC: 15,
  REGEN_DELAY_SEC: 0.8,
  RESUME_FRACTION: 0.2,
} as const;

export interface StaminaState {
  readonly current: number;
  readonly max: number;
  readonly regenDelaySec: number;
  readonly exhausted: boolean;
}

export interface StaminaSpend {
  readonly sprinting: boolean;
  readonly dashed: boolean;
  readonly dtSec: number;
}

export function createStamina(max: number): StaminaState {
  return { current: max, max, regenDelaySec: 0, exhausted: false };
}

export function withStaminaMax(state: StaminaState, max: number): StaminaState {
  const current = state.current >= state.max ? max : Math.min(state.current, max);
  return { ...state, max, current };
}

export function gateStaminaInput(state: StaminaState, input: ChibiInputState): ChibiInputState {
  const canSprint = !state.exhausted && state.current > 0;
  const canDash = state.current >= CHIBI_STAMINA.DASH_COST;
  const nextSprint = input.superSprint && canSprint;
  const nextDash = canDash ? input.dash : null;
  if (nextSprint === input.superSprint && nextDash === input.dash) return input;
  return { ...input, superSprint: nextSprint, dash: nextDash };
}

export function advanceStamina(state: StaminaState, spend: StaminaSpend): StaminaState {
  const dtSec = Math.max(0, spend.dtSec);
  const cost =
    (spend.sprinting ? CHIBI_STAMINA.SPRINT_DRAIN_PER_SEC * dtSec : 0) +
    (spend.dashed ? CHIBI_STAMINA.DASH_COST : 0);
  if (cost > 0) {
    const current = Math.max(0, state.current - cost);
    return {
      ...state,
      current,
      regenDelaySec: CHIBI_STAMINA.REGEN_DELAY_SEC,
      exhausted: state.exhausted || current <= 0,
    };
  }
  const regenDelaySec = Math.max(0, state.regenDelaySec - dtSec);
  const current =
    regenDelaySec > 0
      ? state.current
      : Math.min(state.max, state.current + CHIBI_STAMINA.REGEN_PER_SEC * dtSec);
  const exhausted = state.exhausted && current < state.max * CHIBI_STAMINA.RESUME_FRACTION;
  if (
    current === state.current &&
    regenDelaySec === state.regenDelaySec &&
    exhausted === state.exhausted
  ) {
    return state;
  }
  return { ...state, current, regenDelaySec, exhausted };
}

export interface StaminaGauge {
  readonly gate: (input: ChibiInputState) => ChibiInputState;
  readonly settle: (spend: StaminaSpend) => void;
  readonly setMax: (max: number) => void;
}

export function createStaminaGauge(
  max: number,
  onChange: (current: number, max: number) => void,
): StaminaGauge {
  let state = createStamina(max);
  let shown = -1;
  const publish = () => {
    const rounded = Math.round(state.current);
    if (rounded === shown) return;
    shown = rounded;
    onChange(rounded, state.max);
  };
  publish();
  return {
    gate: (input) => gateStaminaInput(state, input),
    settle: (spend) => {
      state = advanceStamina(state, spend);
      publish();
    },
    setMax: (nextMax) => {
      state = withStaminaMax(state, nextMax);
      shown = -1;
      publish();
    },
  };
}
