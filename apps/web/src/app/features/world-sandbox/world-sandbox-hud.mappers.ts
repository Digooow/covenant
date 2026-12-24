import {
  type CharacterInventoryResponse,
  type CharacterKitLook,
  type CharacterSheet,
  type CharacterVitalsState,
  characterKitLookKey,
} from '@covenant/shared';
import type { WorldSandboxSceneController } from '../../core/engine-ports/world-sandbox.port';
import type { WorldPerfStore } from '../../core/stores/world-perf.store';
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

export interface LiveStamina {
  readonly current: number;
  readonly max: number;
}

export function toHudInventoryItems(
  starterKit: CharacterSheet['starterKit'] | undefined,
): readonly HudInventoryItem[] {
  return (starterKit ?? []).map((i) => ({
    key: i.key,
    name: i.name,
    category: i.category,
    quantity: i.quantity,
    weightKg: i.weightKg,
  }));
}

/**
 * Mochila salva no servidor no formato do HUD. O HUD soma o peso por linha,
 * então cada linha leva o peso da pilha inteira.
 */
export function toHudInventoryFromServer(
  inventory: CharacterInventoryResponse,
): readonly HudInventoryItem[] {
  return inventory.items.map((item) => ({
    key: item.id,
    name: item.name,
    category: item.category,
    quantity: item.quantity,
    weightKg: Number((item.weightKg * item.quantity).toFixed(3)),
  }));
}

export interface ActiveCharacterSync {
  readonly id: string;
  readonly lookKey: string;
}

export function toActiveCharacterSync(active: CharacterSheet | null): ActiveCharacterSync | null {
  return active ? { id: active.id, lookKey: characterKitLookKey(active.appearance) } : null;
}

export function applyPostMountState(
  controller: WorldSandboxSceneController,
  perf: Pick<WorldPerfStore, 'attachWorld'>,
  state: {
    readonly reducedMotion: boolean;
    readonly look: CharacterKitLook;
    readonly staminaMax: number;
    readonly suspended: boolean;
  },
): void {
  controller.setReducedMotion(state.reducedMotion);
  controller.setLook(state.look);
  controller.setStaminaMax(state.staminaMax);
  attachSandboxPerf(perf, controller);
  controller.setSuspended(state.suspended);
}

function attachSandboxPerf(
  perf: Pick<WorldPerfStore, 'attachWorld'>,
  controller: WorldSandboxSceneController,
): void {
  const read = controller.readPerfSnapshot;
  if (!read) return;
  perf.attachWorld({
    read,
    reset: () => controller.resetPerfSession?.(),
    setCapturing: (active) => controller.setPerfCapture?.(active),
    measureGpu: controller.measureGpuBreakdown,
  });
}

export function withLiveStamina(
  vitals: HudVitalsSnapshot,
  live: LiveStamina | null,
): HudVitalsSnapshot {
  if (!live) return vitals;
  return { ...vitals, staminaCurrent: live.current, staminaMax: live.max };
}

function activeCharacterJournalEntry(active: CharacterSheet): HudJournalEntry {
  return {
    id: 'active-char',
    title: `${active.name} · ${active.originLabel}`,
    summary: `Região inicial: ${active.startingRegionName}. Capacidade de carga: ${active.vitals.carryCapacityKg} kg.`,
    recordedAt: 'Ficha ativa',
  };
}

function hotbarJournalEntry(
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

export interface WorldJournalContext {
  readonly active: CharacterSheet | null | undefined;
  readonly mapName: string;
  readonly syncLabel: string;
  readonly restoredPosition: boolean;
  readonly slotIndex: number | null;
  readonly items: readonly HudInventoryItem[];
}

export function worldJournalEntries(context: WorldJournalContext): readonly HudJournalEntry[] {
  const arrival = context.restoredPosition
    ? 'Você voltou ao ponto onde parou.'
    : 'Você chegou pela praça central.';
  const entries: HudJournalEntry[] = [
    {
      id: 'world-map',
      title: `Mapa ativo: ${context.mapName}`,
      summary: `Estado da rede: ${context.syncLabel}. ${arrival} Use WASD ou o direcional de toque para explorar.`,
      recordedAt: 'Agora',
    },
  ];
  if (context.active) entries.unshift(activeCharacterJournalEntry(context.active));
  if (context.slotIndex !== null) {
    entries.unshift(hotbarJournalEntry(context.slotIndex, context.items[context.slotIndex]));
  }
  return entries;
}
