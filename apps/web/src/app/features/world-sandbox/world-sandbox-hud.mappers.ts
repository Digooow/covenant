import type { CharacterVitalsState } from '@covenant/shared';
import type { HudVitalsSnapshot } from '../../shared/sandbox-hud/sandbox-hud.models';

export const DEFAULT_SANDBOX_VITALS: HudVitalsSnapshot = {
  hpCurrent: 160,
  hpMax: 160,
  staminaCurrent: 120,
  staminaMax: 120,
  manaCurrent: 90,
  manaMax: 90,
  hungerCurrent: 100,
  thirstCurrent: 100,
  fatigueCurrent: 0,
  carryCapacityKg: 45,
};

export function toHudVitals(vitals: CharacterVitalsState | undefined): HudVitalsSnapshot {
  if (!vitals) {
    return DEFAULT_SANDBOX_VITALS;
  }
  return {
    hpCurrent: vitals.hpCurrent,
    hpMax: vitals.hpMax,
    staminaCurrent: vitals.staminaCurrent,
    staminaMax: vitals.staminaMax,
    manaCurrent: vitals.manaCurrent,
    manaMax: vitals.manaMax,
    hungerCurrent: vitals.hungerCurrent,
    thirstCurrent: vitals.thirstCurrent,
    fatigueCurrent: vitals.fatigueCurrent,
    carryCapacityKg: vitals.carryCapacityKg,
  };
}
