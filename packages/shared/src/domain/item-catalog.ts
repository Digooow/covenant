import type { RarityTier } from './item-rarity';
import itemCatalogData from './data/item-catalog.data.json';

/**
 * Catálogo estático de itens. Fonte: docs/design-de-jogo/itens-e-inventario.md
 * e criacao-e-receitas.md (aprovados em 2026-12-19/20).
 */

export const ITEM_CATEGORIES = [
  'materialBruto',
  'materialRefinado',
  'ferramenta',
  'arma',
  'vestimenta',
  'consumivel',
  'semente',
  'especial',
] as const;
export type ItemCategory = (typeof ITEM_CATEGORIES)[number];

export const EQUIP_SLOTS = [
  'cabeca',
  'tronco',
  'pernas',
  'pes',
  'maos',
  'maoPrincipal',
  'maoSecundaria',
  'costas',
] as const;
export type EquipSlot = (typeof EQUIP_SLOTS)[number];

export const TOOL_KINDS = [
  'machado',
  'picareta',
  'pa',
  'facaColeta',
  'varaPesca',
  'facaEsfola',
  'baldeSeiva',
  'multiuso',
] as const;
export type ToolKind = (typeof TOOL_KINDS)[number];

/** Nível da ferramenta; o índice é o maior nível de raridade que ela libera na coleta. */
export const TOOL_TIERS = ['pedra', 'bronze', 'ferro', 'aco', 'obraPrima'] as const;
export type ToolTier = (typeof TOOL_TIERS)[number];

export interface ItemDef {
  readonly key: string;
  readonly name: string;
  readonly category: ItemCategory;
  readonly weightKg: number;
  readonly maxStack: number;
  readonly baseRarity: RarityTier;
  /** 0 quando o item não tem durabilidade (materiais e consumíveis empilháveis). */
  readonly durabilityMax: number;
  readonly equipSlot: EquipSlot | null;
  readonly toolKind: ToolKind | null;
  readonly toolTier: ToolTier | null;
  readonly tags: readonly string[];
}

const MATERIAL_STACK = 100;

/** `chave|nome|categoria|peso|pilha|raridade|durabilidade|slot|ferramenta|nível|tags` */
const ITEM_RAW: readonly string[] = itemCatalogData.entries;

function parseItem(raw: string): ItemDef {
  const [key, name, category, weight, stack, rarity, durability, slot, tool, tier, tags] =
    raw.split('|') as [
      string,
      string,
      ItemCategory,
      string,
      string,
      RarityTier,
      string,
      string,
      string,
      string,
      string,
    ];
  return {
    key,
    name,
    category,
    weightKg: Number(weight),
    maxStack: stack === 'M' ? MATERIAL_STACK : Number(stack),
    baseRarity: rarity,
    durabilityMax: Number(durability),
    equipSlot: (slot || null) as EquipSlot | null,
    toolKind: (tool || null) as ToolKind | null,
    toolTier: (tier || null) as ToolTier | null,
    tags: tags ? tags.split(',') : [],
  };
}

export const ITEM_DEFS: readonly ItemDef[] = ITEM_RAW.map((raw) => parseItem(raw));

const ITEM_BY_KEY = new Map<string, ItemDef>(ITEM_DEFS.map((item) => [item.key, item]));

export function getItemDef(key: string): ItemDef | undefined {
  return ITEM_BY_KEY.get(key);
}

export function isStackableItem(item: ItemDef): boolean {
  return item.maxStack > 1;
}

export function itemHasTag(item: ItemDef, tag: string): boolean {
  return item.tags.includes(tag);
}

/** Índice do nível da ferramenta (0 = pedra); -1 quando o item não é ferramenta. */
export function toolTierRank(item: ItemDef): number {
  return item.toolTier ? TOOL_TIERS.indexOf(item.toolTier) : -1;
}
