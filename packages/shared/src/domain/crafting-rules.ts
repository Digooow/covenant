import { type ItemDef, getItemDef } from './item-catalog';
import { RARITY_TIERS, type RarityTier, clampQuality } from './item-rarity';

/** Criação e receitas. Fonte: docs/design-de-jogo/criacao-e-receitas.md. */

export const CRAFT_STATIONS = [
  'fogueira',
  'bancadaSimples',
  'serraria',
  'fornalha',
  'forja',
  'curtume',
  'tear',
  'bancadaAlquimia',
  'cozinha',
  'bancadaObra',
] as const;
export type CraftStation = (typeof CRAFT_STATIONS)[number];

export const PORTABLE_CRAFT_STATIONS: readonly CraftStation[] = ['fogueira', 'bancadaSimples'];

export const CRAFT_RULES = {
  INPUT_QUALITY_WEIGHT: 0.65,
  SKILL_WEIGHT: 0.3,
  MAX_STATION_BONUS: 5,
  LUCK_RANGE: 5,
  MASTERWORK_BASE_CHANCE: 0.005,
  MASTERWORK_CHANCE_PER_RANK: 0.0005,
  MASTERWORK_MAX_CHANCE: 0.04,
  MASTERWORK_QUALITY_BONUS: 10,
  STATION_REACH_M: 4,
  MAX_QUEUE: 10,
} as const;

/** Mesma regra de tempo e XP da coleta (lifeskills-e-coleta.md). */
export const LIFESKILL_ACTION_RULES = {
  TIME_FACTOR_PER_RANK: 0.01,
  MIN_TIME_FACTOR: 0.5,
  MAX_TIME_FACTOR: 2,
  BASE_XP: 10,
  XP_GAP_DIVISOR: 50,
  MIN_XP_FACTOR: 0.2,
  MAX_XP_FACTOR: 1.5,
} as const;

export interface RecipeInput {
  /** Chave de item (`minerio_ferro`) ou etiqueta precedida de `#` (`#tora`). */
  readonly match: string;
  readonly quantity: number;
}

export interface RecipeDef {
  readonly id: string;
  readonly station: CraftStation;
  readonly skillId: string;
  readonly recommendedRank: number;
  readonly baseSeconds: number;
  /** A primeira entrada é o material principal: decide a raridade do resultado. */
  readonly inputs: readonly RecipeInput[];
  readonly outputKey: string;
  readonly outputQuantity: number;
}

/** `id|estação|skill|posto|segundos|entradas|saída:quantidade` */
const RECIPE_RAW: readonly string[] = [
  'tabua|serraria|refining|0|4|#tora:1|tabua:4',
  'carvao|fornalha|refining|0|6|#tora:1|carvao:3',
  'lingote_bronze|fornalha|refining|5|8|minerio_cobre:2,minerio_estanho:1,carvao:1|lingote_bronze:1',
  'lingote_ferro|fornalha|refining|15|10|minerio_ferro:2,carvao:2|lingote_ferro:1',
  'lingote_aco|fornalha|refining|40|14|lingote_ferro:1,carvao:3|lingote_aco:1',
  'couro_curtido|curtume|refining|5|8|couro_cru:1|couro_curtido:1',
  'corda|tear|refining|0|3|#fibra:3|corda:1',
  'tecido|tear|refining|10|6|#fibra:5|tecido:1',
  'reagente_herbal|bancadaAlquimia|alchemy|0|4|#erva:2|reagente_herbal:1',
  'machado_pedra|bancadaSimples|smithing|0|6|pedra:2,galho:2,corda:1|machado_pedra:1',
  'picareta_pedra|bancadaSimples|smithing|0|6|pedra:3,galho:2,corda:1|picareta_pedra:1',
  'faca_coleta_pedra|bancadaSimples|smithing|0|4|pedra:1,galho:1,corda:1|faca_coleta_pedra:1',
  'vara_pesca|bancadaSimples|refining|0|5|galho:2,corda:2|vara_pesca:1',
  'balde_seiva|bancadaSimples|refining|5|6|tabua:3,corda:1|balde_seiva:1',
  'arco_salgueiro|bancadaSimples|smithing|10|10|tora_salgueiro:1,corda:2|arco_salgueiro:1',
  'machado_bronze|forja|smithing|10|12|lingote_bronze:2,tabua:1|machado_bronze:1',
  'picareta_bronze|forja|smithing|10|12|lingote_bronze:3,tabua:1|picareta_bronze:1',
  'faca_esfola|forja|smithing|10|8|lingote_bronze:1,tabua:1|faca_esfola:1',
  'espada_bronze|forja|smithing|10|14|lingote_bronze:3,couro_curtido:1|espada_bronze:1',
  'machado_ferro|forja|smithing|25|14|lingote_ferro:3,tabua:1|machado_ferro:1',
  'picareta_ferro|forja|smithing|25|14|lingote_ferro:4,tabua:1|picareta_ferro:1',
  'faca_coleta_ferro|forja|smithing|20|8|lingote_ferro:1,tabua:1|faca_coleta_ferro:1',
  'adaga_ferro|forja|smithing|20|10|lingote_ferro:2,couro_curtido:1|adaga_ferro:1',
  'espada_ferro|forja|smithing|25|16|lingote_ferro:4,couro_curtido:1|espada_ferro:1',
  'machado_aco|forja|smithing|45|18|lingote_aco:3,#madeira-dura:1|machado_aco:1',
  'picareta_aco|forja|smithing|45|18|lingote_aco:4,#madeira-dura:1|picareta_aco:1',
  'elmo_couro|curtume|smithing|5|8|couro_curtido:2,corda:1|elmo_couro:1',
  'peitoral_couro|curtume|smithing|10|12|couro_curtido:4,corda:2|peitoral_couro:1',
  'botas_couro|curtume|smithing|5|8|couro_curtido:2,corda:1|botas_couro:1',
  'luvas_couro|curtume|smithing|5|6|couro_curtido:1,corda:1|luvas_couro:1',
  'carne_assada|fogueira|cooking|0|5|carne_crua:1|carne_assada:1',
  'peixe_assado|fogueira|cooking|0|4|peixe_cru:1|peixe_assado:1',
  'ensopado_cogumelo|cozinha|cooking|10|8|cogumelo_pardo:3,erva_medicinal:1|ensopado_cogumelo:1',
  'pocao_vida|bancadaAlquimia|alchemy|10|8|reagente_herbal:2,erva_medicinal:1|pocao_vida:1',
  'pocao_folego|bancadaAlquimia|alchemy|15|8|reagente_herbal:2,seiva_bordo:1|pocao_folego:1',
];

function parseAmount(raw: string): { readonly key: string; readonly quantity: number } {
  const [key, quantity] = raw.split(':') as [string, string];
  return { key, quantity: Number(quantity) };
}

function parseRecipe(raw: string): RecipeDef {
  const [id, station, skillId, rank, seconds, inputs, output] = raw.split('|') as [
    string,
    CraftStation,
    string,
    string,
    string,
    string,
    string,
  ];
  const out = parseAmount(output);
  return {
    id,
    station,
    skillId,
    recommendedRank: Number(rank),
    baseSeconds: Number(seconds),
    inputs: inputs.split(',').map((part) => {
      const parsed = parseAmount(part);
      return { match: parsed.key, quantity: parsed.quantity };
    }),
    outputKey: out.key,
    outputQuantity: out.quantity,
  };
}

export const RECIPE_DEFS: readonly RecipeDef[] = RECIPE_RAW.map((raw) => parseRecipe(raw));

const RECIPE_BY_ID = new Map<string, RecipeDef>(RECIPE_DEFS.map((recipe) => [recipe.id, recipe]));

export function getRecipe(id: string): RecipeDef | undefined {
  return RECIPE_BY_ID.get(id);
}

export function recipesForStation(station: CraftStation): readonly RecipeDef[] {
  return RECIPE_DEFS.filter((recipe) => recipe.station === station);
}

export function recipeInputAccepts(input: RecipeInput, item: ItemDef): boolean {
  if (input.match.startsWith('#')) return item.tags.includes(input.match.slice(1));
  return item.key === input.match;
}

export interface InputQualityPart {
  readonly quality: number;
  readonly quantity: number;
  readonly weightKg: number;
}

/** Qualidade média das entradas, ponderada pelo peso total de cada uma. */
export function weightedInputQuality(parts: readonly InputQualityPart[]): number {
  const totalWeight = parts.reduce((sum, part) => sum + part.weightKg * part.quantity, 0);
  if (totalWeight <= 0) return clampQuality(parts[0]?.quality ?? 1);
  const sum = parts.reduce((acc, part) => acc + part.quality * part.weightKg * part.quantity, 0);
  return clampQuality(sum / totalWeight);
}

export interface CraftQualityInput {
  readonly inputQuality: number;
  readonly skillRank: number;
  readonly stationBonus: number;
  /** Sorte de −5 a +5, sorteada no servidor. */
  readonly luck: number;
}

export function craftQuality(input: CraftQualityInput): number {
  const station = Math.min(CRAFT_RULES.MAX_STATION_BONUS, Math.max(0, input.stationBonus));
  const luck = Math.min(CRAFT_RULES.LUCK_RANGE, Math.max(-CRAFT_RULES.LUCK_RANGE, input.luck));
  return clampQuality(
    CRAFT_RULES.INPUT_QUALITY_WEIGHT * clampQuality(input.inputQuality) +
      CRAFT_RULES.SKILL_WEIGHT * Math.max(0, input.skillRank) +
      station +
      luck,
  );
}

export function masterworkChance(skillRank: number, recommendedRank: number): number {
  const above = Math.max(0, skillRank - recommendedRank);
  return Math.min(
    CRAFT_RULES.MASTERWORK_MAX_CHANCE,
    CRAFT_RULES.MASTERWORK_BASE_CHANCE + CRAFT_RULES.MASTERWORK_CHANCE_PER_RANK * above,
  );
}

/** Tempo de uma ação de lifeskill (coleta ou criação) pelo posto. */
export function lifeskillActionSeconds(
  baseSeconds: number,
  skillRank: number,
  recommendedRank: number,
): number {
  const factor = 1 - LIFESKILL_ACTION_RULES.TIME_FACTOR_PER_RANK * (skillRank - recommendedRank);
  const clamped = Math.min(
    LIFESKILL_ACTION_RULES.MAX_TIME_FACTOR,
    Math.max(LIFESKILL_ACTION_RULES.MIN_TIME_FACTOR, factor),
  );
  return Number((baseSeconds * clamped).toFixed(2));
}

/** XP de uma ação de lifeskill: mais por raridade, menos quando o posto passa do recomendado. */
export function lifeskillActionXp(
  rarityRank: number,
  skillRank: number,
  recommendedRank: number,
): number {
  const gap = 1 + (recommendedRank - skillRank) / LIFESKILL_ACTION_RULES.XP_GAP_DIVISOR;
  const factor = Math.min(
    LIFESKILL_ACTION_RULES.MAX_XP_FACTOR,
    Math.max(LIFESKILL_ACTION_RULES.MIN_XP_FACTOR, gap),
  );
  return Math.round(LIFESKILL_ACTION_RULES.BASE_XP * (1 + Math.max(0, rarityRank)) * factor);
}

/** Raridade do item criado: a maior entre a do próprio item e a do material principal. */
export function craftedRarity(outputKey: string, primaryInputKey: string): RarityTier {
  const ranks = [getItemDef(outputKey)?.baseRarity, getItemDef(primaryInputKey)?.baseRarity]
    .filter((tier): tier is RarityTier => tier !== undefined)
    .map((tier) => RARITY_TIERS.indexOf(tier));
  return RARITY_TIERS[Math.max(0, ...ranks)] ?? 'comum';
}
