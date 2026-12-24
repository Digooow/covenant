import type { CharacterStarterItem, CharacterVitalsState, ItemCategory } from '@covenant/shared';

export const HUD_HOTBAR_SLOT_COUNT = 8;
export const HUD_SURVIVAL_WARNING_THRESHOLD = 30;

export type HudLedgerTab = 'inventory' | 'journal';
export type HudVitalTone = 'hp' | 'stamina' | 'mana';
export type HudSurvivalTone = 'hunger' | 'thirst' | 'fatigue';
/** Categorias do kit da ficha (modo solo) e do inventário salvo no servidor. */
export type HudItemCategory = CharacterStarterItem['category'] | ItemCategory;

export interface HudInventoryItem {
  readonly key: string;
  readonly name: string;
  readonly category: HudItemCategory;
  readonly quantity: number;
  readonly weightKg: number;
}

export interface HudJournalEntry {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly recordedAt: string;
}

export interface HudVitalBar {
  readonly tone: HudVitalTone;
  readonly label: string;
  readonly current: number;
  readonly max: number;
  readonly percent: number;
}

export interface HudSurvivalWarning {
  readonly tone: HudSurvivalTone;
  readonly label: string;
}

export interface HudHotbarSlot {
  readonly index: number;
  readonly hotkey: string;
  readonly item: HudInventoryItem | null;
}

export type HudVitalsSnapshot = Pick<
  CharacterVitalsState,
  | 'hpCurrent'
  | 'hpMax'
  | 'staminaCurrent'
  | 'staminaMax'
  | 'manaCurrent'
  | 'manaMax'
  | 'hungerCurrent'
  | 'thirstCurrent'
  | 'fatigueCurrent'
  | 'carryCapacityKg'
>;
