import type { RarityTier } from './item-rarity';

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
const ITEM_RAW: readonly string[] = [
  'settler_garb|Túnica de Linho Rústica|vestimenta|1.2|1|comum|60|tronco|||kit-inicial',
  'harbor_garb|Casaco de Lona Costeira|vestimenta|1.2|1|comum|60|tronco|||kit-inicial',
  'highlands_garb|Manto de Lã Serrana|vestimenta|1.2|1|comum|60|tronco|||kit-inicial',
  'leather_canteen|Cantil de Couro|especial|0.8|1|comum|40||||kit-inicial,agua',
  'travel_ration|Ração de Viagem|consumivel|0.3|20|comum|0||||kit-inicial,comida',
  'rustic_multitool|Ferramenta Multifuncional Rústica|ferramenta|1.3|1|comum|50|maoPrincipal|multiuso|pedra|kit-inicial',
  'tora_carvalho|Tora de Carvalho|materialBruto|6|M|comum|0||||tora,madeira-dura',
  'tora_pinheiro|Tora de Pinheiro|materialBruto|4.5|M|comum|0||||tora,madeira-leve,resinosa',
  'tora_betula|Tora de Bétula|materialBruto|4|M|comum|0||||tora,madeira-leve',
  'tora_salgueiro|Tora de Salgueiro|materialBruto|4|M|comum|0||||tora,madeira-flexivel',
  'tora_ipe|Tora de Ipê|materialBruto|7|M|incomum|0||||tora,madeira-dura',
  'galho|Galho|materialBruto|0.4|M|comum|0||||galho,combustivel',
  'casca_betula|Casca de Bétula|materialBruto|0.2|M|comum|0||||casca,combustivel',
  'pedra|Pedra|materialBruto|1.5|M|comum|0||||pedra',
  'minerio_cobre|Minério de Cobre|materialBruto|2.5|M|comum|0||||minerio,cobre',
  'minerio_estanho|Minério de Estanho|materialBruto|2.5|M|comum|0||||minerio,estanho',
  'minerio_ferro|Minério de Ferro|materialBruto|3|M|incomum|0||||minerio,ferro',
  'minerio_prata|Minério de Prata|materialBruto|3|M|raro|0||||minerio,prata',
  'argila|Argila|materialBruto|1.2|M|comum|0||||argila',
  'erva_medicinal|Erva Medicinal|materialBruto|0.05|M|incomum|0||||erva',
  'flor_campo|Flor do Campo|materialBruto|0.02|M|comum|0||||flor,tintura',
  'cogumelo_pardo|Cogumelo Pardo|materialBruto|0.05|M|comum|0||||cogumelo,comida',
  'orelha_de_pau|Orelha-de-pau|materialBruto|0.1|M|incomum|0||||cogumelo,reagente',
  'musgo|Musgo|materialBruto|0.05|M|comum|0||||musgo,fibra',
  'fibra_capim|Fibra de Capim|materialBruto|0.05|M|comum|0||||fibra',
  'junco|Junco|materialBruto|0.1|M|comum|0||||fibra',
  'resina_pinheiro|Resina de Pinheiro|materialBruto|0.2|M|comum|0||||resina,reagente',
  'seiva_bordo|Seiva de Bordo|materialBruto|0.3|M|incomum|0||||seiva,reagente',
  'couro_cru|Couro Cru|materialBruto|2|M|comum|0||||couro',
  'carne_crua|Carne Crua|materialBruto|0.5|20|comum|0||||carne,crua',
  'peixe_cru|Peixe Cru|materialBruto|0.4|20|comum|0||||peixe,crua',
  'tabua|Tábua|materialRefinado|1.5|M|comum|0||||tabua',
  'carvao|Carvão|materialRefinado|0.5|M|comum|0||||carvao,combustivel',
  'lingote_bronze|Lingote de Bronze|materialRefinado|2|M|comum|0||||lingote,bronze',
  'lingote_ferro|Lingote de Ferro|materialRefinado|2|M|incomum|0||||lingote,ferro',
  'lingote_aco|Lingote de Aço|materialRefinado|2|M|raro|0||||lingote,aco',
  'couro_curtido|Couro Curtido|materialRefinado|1.5|M|comum|0||||couro-curtido',
  'corda|Corda|materialRefinado|0.3|M|comum|0||||corda',
  'tecido|Tecido|materialRefinado|0.4|M|comum|0||||tecido',
  'reagente_herbal|Reagente Herbal|materialRefinado|0.1|M|comum|0||||reagente',
  'carne_assada|Carne Assada|consumivel|0.4|20|comum|0||||comida',
  'peixe_assado|Peixe Assado|consumivel|0.3|20|comum|0||||comida',
  'ensopado_cogumelo|Ensopado de Cogumelo|consumivel|0.6|10|incomum|0||||comida',
  'pocao_vida|Poção de Vida|consumivel|0.3|10|incomum|0||||pocao',
  'pocao_folego|Poção de Fôlego|consumivel|0.3|10|incomum|0||||pocao',
  'machado_pedra|Machado de Pedra|ferramenta|2|1|comum|60|maoPrincipal|machado|pedra|',
  'machado_bronze|Machado de Bronze|ferramenta|2.2|1|comum|120|maoPrincipal|machado|bronze|',
  'machado_ferro|Machado de Ferro|ferramenta|2.5|1|incomum|200|maoPrincipal|machado|ferro|',
  'machado_aco|Machado de Aço|ferramenta|2.5|1|raro|320|maoPrincipal|machado|aco|',
  'picareta_pedra|Picareta de Pedra|ferramenta|2.5|1|comum|60|maoPrincipal|picareta|pedra|',
  'picareta_bronze|Picareta de Bronze|ferramenta|2.8|1|comum|120|maoPrincipal|picareta|bronze|',
  'picareta_ferro|Picareta de Ferro|ferramenta|3|1|incomum|200|maoPrincipal|picareta|ferro|',
  'picareta_aco|Picareta de Aço|ferramenta|3|1|raro|320|maoPrincipal|picareta|aco|',
  'faca_coleta_pedra|Faca de Coleta de Pedra|ferramenta|0.4|1|comum|60|maoPrincipal|facaColeta|pedra|',
  'faca_coleta_ferro|Faca de Coleta de Ferro|ferramenta|0.5|1|incomum|200|maoPrincipal|facaColeta|ferro|',
  'vara_pesca|Vara de Pesca|ferramenta|1|1|comum|80|maoPrincipal|varaPesca|pedra|',
  'faca_esfola|Faca de Esfola|ferramenta|0.5|1|comum|120|maoPrincipal|facaEsfola|bronze|',
  'balde_seiva|Balde de Seiva|ferramenta|1.5|1|comum|100|maoSecundaria|baldeSeiva|pedra|',
  'espada_bronze|Espada de Bronze|arma|3|1|comum|150|maoPrincipal|||espada',
  'espada_ferro|Espada de Ferro|arma|3.2|1|incomum|250|maoPrincipal|||espada',
  'arco_salgueiro|Arco de Salgueiro|arma|1.2|1|comum|150|maoPrincipal|||arco',
  'adaga_ferro|Adaga de Ferro|arma|0.8|1|incomum|200|maoPrincipal|||adaga',
  'elmo_couro|Elmo de Couro|vestimenta|1|1|comum|120|cabeca|||armadura-leve',
  'peitoral_couro|Peitoral de Couro|vestimenta|3|1|comum|160|tronco|||armadura-leve',
  'botas_couro|Botas de Couro|vestimenta|1|1|comum|120|pes|||armadura-leve',
  'luvas_couro|Luvas de Couro|vestimenta|0.5|1|comum|100|maos|||armadura-leve',
  'semente_erva|Semente de Erva|semente|0.01|M|comum|0||||semente',
];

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
