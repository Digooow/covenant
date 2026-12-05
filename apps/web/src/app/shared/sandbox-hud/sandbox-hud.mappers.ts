import {
  HUD_HOTBAR_SLOT_COUNT,
  HUD_SURVIVAL_WARNING_THRESHOLD,
  type HudHotbarSlot,
  type HudInventoryItem,
  type HudSurvivalTone,
  type HudSurvivalWarning,
  type HudVitalBar,
  type HudVitalTone,
  type HudVitalsSnapshot,
} from './sandbox-hud.models';

const FULL_SURVIVAL_METER = 100;

export function toVitalPercent(current: number, max: number): number {
  if (max <= 0) return 0;
  return Math.round((Math.min(Math.max(current, 0), max) / max) * 100);
}

export function buildVitalBars(vitals: HudVitalsSnapshot): readonly HudVitalBar[] {
  const specs: ReadonlyArray<readonly [HudVitalTone, string, number, number]> = [
    ['hp', 'Vida', vitals.hpCurrent, vitals.hpMax],
    ['stamina', 'Fôlego', vitals.staminaCurrent, vitals.staminaMax],
    ['mana', 'Mana', vitals.manaCurrent, vitals.manaMax],
  ];
  return specs.map(([tone, label, current, max]) => ({
    tone,
    label,
    current,
    max,
    percent: toVitalPercent(current, max),
  }));
}

/** Sobrevivência só aparece quando exige atenção: menos ruído visual no mundo. */
export function buildSurvivalWarnings(vitals: HudVitalsSnapshot): readonly HudSurvivalWarning[] {
  const restedness = FULL_SURVIVAL_METER - vitals.fatigueCurrent;
  const meters: ReadonlyArray<readonly [HudSurvivalTone, string, number]> = [
    ['hunger', 'Fome', vitals.hungerCurrent],
    ['thirst', 'Sede', vitals.thirstCurrent],
    ['fatigue', 'Cansaço', restedness],
  ];
  return meters
    .filter(([, , reserve]) => reserve <= HUD_SURVIVAL_WARNING_THRESHOLD)
    .map(([tone, label]) => ({ tone, label }));
}

export function buildHotbarSlots(items: readonly HudInventoryItem[]): readonly HudHotbarSlot[] {
  return Array.from({ length: HUD_HOTBAR_SLOT_COUNT }, (_, index) => ({
    index,
    hotkey: String(index + 1),
    item: items[index] ?? null,
  }));
}

/** `weightKg` já representa a pilha inteira (mesma regra de `computeStarterKitWeightKg`). */
export function totalCarriedWeightKg(items: readonly HudInventoryItem[]): number {
  const grams = items.reduce((acc, item) => acc + Math.round(item.weightKg * 1000), 0);
  return grams / 1000;
}

export function itemMonogram(name: string): string {
  return name.trim().charAt(0).toLocaleUpperCase('pt-BR') || '?';
}
