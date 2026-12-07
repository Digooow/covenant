import type { CharacterSheet, CharacterVitalsState } from '@covenant/shared';
import type { WorldSyncStatus } from './services/world-sync.store';
import type {
  HudInventoryItem,
  HudJournalEntry,
  HudVitalsSnapshot,
} from '../../shared/sandbox-hud/sandbox-hud.models';

export const SYNC_STATUS_LABELS: Record<WorldSyncStatus, string> = {
  idle: 'Sincronização inativa',
  connecting: 'Conectando ao mundo…',
  online: 'Sincronizado',
  offline: 'Offline · modo solo',
  unauthenticated: 'Sessão expirada · modo solo',
};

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

export function activeCharacterJournalEntry(active: CharacterSheet): HudJournalEntry {
  return {
    id: 'active-char',
    title: `${active.name} · ${active.originLabel}`,
    summary: `Região inicial: ${active.startingRegionName}. Capacidade de carga: ${active.vitals.carryCapacityKg} kg.`,
    recordedAt: 'Ficha ativa',
  };
}

export function hotbarJournalEntry(
  slotIndex: number,
  slotItem: HudInventoryItem | undefined,
): HudJournalEntry {
  return {
    id: `slot-${slotIndex}`,
    title: `Atalho ${slotIndex + 1}`,
    summary: slotItem ? `Item selecionado: ${slotItem.name}.` : 'Slot da hotbar vazio.',
    recordedAt: 'Ação local',
  };
}
