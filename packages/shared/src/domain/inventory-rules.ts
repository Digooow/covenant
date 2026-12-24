import type { CharacterOriginKey } from './character-presets';
import { getCharacterOriginByKey } from './character-rules';
import { type ItemDef, getItemDef, isStackableItem } from './item-catalog';
import { clampQuality, mergeStackQuality, qualityBandIndex } from './item-rarity';

/** Regras do inventário. Fonte: docs/design-de-jogo/itens-e-inventario.md. */
export const INVENTORY_RULES = {
  BACKPACK_SLOTS: 40,
  PLAZA_CHEST_SLOTS: 100,
  NO_SPRINT_LOAD_RATIO: 1.5,
  SPEED_PENALTY_PER_OVERLOAD: 2,
  MIN_SPEED_FACTOR: 0.5,
  REPAIR_MAX_DURABILITY_FACTOR: 0.95,
  DEATH_DURABILITY_LOSS: 0.1,
  STARTER_QUALITY: 25,
} as const;

export interface InventoryEntry {
  readonly itemKey: string;
  readonly quantity: number;
  readonly quality: number;
  /** `null` para itens empilháveis, que não têm durabilidade. */
  readonly durability: number | null;
  readonly slotIndex: number;
  /** Personagem que criou o item único (assinatura do artesão). */
  readonly creatorCharacterId?: string | null;
}

export interface InventoryGrant {
  readonly itemKey: string;
  readonly quantity: number;
  readonly quality: number;
  readonly creatorCharacterId?: string | null;
}

export type InventoryAddResult =
  | { readonly status: 'unknown_item'; readonly itemKey: string }
  | {
      readonly status: 'ok';
      readonly entries: readonly InventoryEntry[];
      readonly added: number;
      readonly overflow: number;
    };

function freeSlots(entries: readonly InventoryEntry[], slotCount: number): number[] {
  const used = new Set(entries.map((entry) => entry.slotIndex));
  return Array.from({ length: slotCount }, (_, index) => index).filter((slot) => !used.has(slot));
}

function mergeIntoStacks(
  entries: InventoryEntry[],
  item: ItemDef,
  grant: InventoryGrant,
  quality: number,
): number {
  let remaining = grant.quantity;
  const band = qualityBandIndex(quality);
  entries.forEach((entry, index) => {
    if (remaining <= 0 || entry.itemKey !== item.key) return;
    if (qualityBandIndex(entry.quality) !== band) return;
    const room = item.maxStack - entry.quantity;
    if (room <= 0) return;
    const moved = Math.min(room, remaining);
    entries[index] = {
      ...entry,
      quantity: entry.quantity + moved,
      quality: mergeStackQuality(entry, { quality, quantity: moved }),
    };
    remaining -= moved;
  });
  return remaining;
}

/**
 * Coloca itens no inventário: empilháveis juntam por item e faixa de qualidade;
 * itens únicos ocupam um espaço cada. O que não couber volta em `overflow`.
 */
export function addItemToInventory(
  current: readonly InventoryEntry[],
  grant: InventoryGrant,
  slotCount: number = INVENTORY_RULES.BACKPACK_SLOTS,
): InventoryAddResult {
  const item = getItemDef(grant.itemKey);
  if (!item) return { status: 'unknown_item', itemKey: grant.itemKey };
  const quantity = Math.max(0, Math.floor(grant.quantity));
  const quality = clampQuality(grant.quality);
  const entries = [...current];
  const stackable = isStackableItem(item);
  let remaining = stackable
    ? mergeIntoStacks(entries, item, { ...grant, quantity }, quality)
    : quantity;
  for (const slotIndex of freeSlots(entries, slotCount)) {
    if (remaining <= 0) break;
    const amount = stackable ? Math.min(item.maxStack, remaining) : 1;
    entries.push({
      itemKey: item.key,
      quantity: amount,
      quality,
      durability: stackable ? null : item.durabilityMax,
      slotIndex,
      creatorCharacterId: stackable ? null : (grant.creatorCharacterId ?? null),
    });
    remaining -= amount;
  }
  return { status: 'ok', entries, added: quantity - remaining, overflow: remaining };
}

export function computeCarryLoadKg(entries: readonly InventoryEntry[]): number {
  const total = entries.reduce((sum, entry) => {
    const item = getItemDef(entry.itemKey);
    return sum + (item ? item.weightKg * entry.quantity : 0);
  }, 0);
  return Number(total.toFixed(2));
}

/** Fator de velocidade pelo peso: 1 até a capacidade, cai até 0,5. */
export function loadSpeedFactor(loadKg: number, capacityKg: number): number {
  if (capacityKg <= 0) return INVENTORY_RULES.MIN_SPEED_FACTOR;
  const overload = loadKg / capacityKg - 1;
  const factor = 1 - INVENTORY_RULES.SPEED_PENALTY_PER_OVERLOAD * Math.max(0, overload);
  return Math.min(1, Math.max(INVENTORY_RULES.MIN_SPEED_FACTOR, factor));
}

/** Acima de 150% da capacidade o personagem não corre, não esquiva e não coleta. */
export function isOverloaded(loadKg: number, capacityKg: number): boolean {
  return loadKg > capacityKg * INVENTORY_RULES.NO_SPRINT_LOAD_RATIO;
}

export function durabilityMaxAfterRepairs(durabilityMax: number, repairs: number): number {
  const count = Math.max(0, Math.floor(repairs));
  return Math.round(durabilityMax * INVENTORY_RULES.REPAIR_MAX_DURABILITY_FACTOR ** count);
}

/** Itens do kit inicial da origem, na forma de entrada no inventário real. */
export function starterInventoryGrants(originKey: CharacterOriginKey): readonly InventoryGrant[] {
  return getCharacterOriginByKey(originKey)
    .starterKit.filter((item) => getItemDef(item.key) !== undefined)
    .map((item) => ({
      itemKey: item.key,
      quantity: item.quantity,
      quality: INVENTORY_RULES.STARTER_QUALITY,
    }));
}

/** Monta o inventário inicial inteiro a partir de um inventário vazio. */
export function buildStarterInventory(originKey: CharacterOriginKey): readonly InventoryEntry[] {
  return starterInventoryGrants(originKey).reduce<readonly InventoryEntry[]>((entries, grant) => {
    const result = addItemToInventory(entries, grant);
    return result.status === 'ok' ? result.entries : entries;
  }, []);
}
