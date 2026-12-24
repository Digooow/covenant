import type { PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, wrappedPlanarDelta } from './world-map-layout';
import { worldSpawnSite } from './world-terrain-field';
import { getSkillAncestorChain, xpRequiredForSkillRank } from './character-progression';
import { SKILL_CASCADE_RATIOS } from './character-skill-catalog';
import {
  CRAFT_RULES,
  CRAFT_STATIONS,
  type CraftStation,
  type RecipeDef,
  craftQuality,
  craftedRarity,
  lifeskillActionXp,
  masterworkChance,
  recipeInputAccepts,
  weightedInputQuality,
} from './crafting-rules';
import { RARITY_TIERS, clampQuality } from './item-rarity';
import { getItemDef } from './item-catalog';
import type { InventoryEntry } from './inventory-rules';

/** Execução da criação no servidor. Fonte: docs/design-de-jogo/criacao-e-receitas.md. */
export const CRAFT_EXECUTION = {
  PLAZA_STATION_RING_M: 10,
  MAX_SKILL_RANK: 100,
} as const;

const TAU = Math.PI * 2;
/** Mesma razão de cascata do cliente para ancestrais além do catálogo. */
const CASCADE_FALLBACK_RATIO = 0.1;

/** Estações que o jogador monta onde estiver (sem posição fixa na praça). */
export const PORTABLE_CRAFT_STATIONS: ReadonlySet<CraftStation> = new Set<CraftStation>([
  'fogueira',
  'bancadaSimples',
]);

const PLAZA_STATIONS: readonly CraftStation[] = CRAFT_STATIONS.filter(
  (station) => !PORTABLE_CRAFT_STATIONS.has(station),
);

/** Posição de uma estação pública num anel em volta da praça; `null` para as portáteis. */
export function plazaStationPosition(
  layout: WorldMapLayout,
  station: CraftStation,
): PlanarPoint | null {
  const index = PLAZA_STATIONS.indexOf(station);
  if (index === -1) return null;
  const center = worldSpawnSite(layout).center;
  const angle = (index / PLAZA_STATIONS.length) * TAU;
  return {
    x: center.x + Math.cos(angle) * CRAFT_EXECUTION.PLAZA_STATION_RING_M,
    z: center.z + Math.sin(angle) * CRAFT_EXECUTION.PLAZA_STATION_RING_M,
  };
}

export function isWithinStationReach(
  layout: WorldMapLayout,
  station: CraftStation,
  player: PlanarPoint,
): boolean {
  const stationPoint = plazaStationPosition(layout, station);
  if (!stationPoint) return true;
  const delta = wrappedPlanarDelta(layout, stationPoint, player);
  return Math.hypot(delta.x, delta.z) <= CRAFT_RULES.STATION_REACH_M;
}

export interface ConsumedPart {
  readonly itemKey: string;
  readonly quantity: number;
  readonly quality: number;
  readonly weightKg: number;
}

export type RecipeConsumptionPlan =
  | { readonly status: 'missing'; readonly match: string }
  | {
      readonly status: 'ok';
      readonly remaining: readonly InventoryEntry[];
      readonly consumed: readonly ConsumedPart[];
      readonly primaryItemKey: string;
    };

function takeForInput(
  entries: InventoryEntry[],
  recipe: RecipeDef,
  inputIndex: number,
  times: number,
): ConsumedPart[] | null {
  const input = recipe.inputs[inputIndex];
  if (!input) return [];
  let needed = input.quantity * times;
  const candidates = entries
    .map((entry, index) => ({ entry, index, item: getItemDef(entry.itemKey) }))
    .filter((c) => c.item !== undefined && recipeInputAccepts(input, c.item))
    .sort((a, b) => b.entry.quality - a.entry.quality);
  const taken: ConsumedPart[] = [];
  for (const candidate of candidates) {
    if (needed <= 0) break;
    const amount = Math.min(needed, candidate.entry.quantity);
    entries[candidate.index] = {
      ...candidate.entry,
      quantity: candidate.entry.quantity - amount,
    };
    taken.push({
      itemKey: candidate.entry.itemKey,
      quantity: amount,
      quality: candidate.entry.quality,
      weightKg: candidate.item?.weightKg ?? 0,
    });
    needed -= amount;
  }
  return needed > 0 ? null : taken;
}

/** Tira do inventário as entradas da receita, sempre as de maior qualidade primeiro. */
export function planRecipeConsumption(
  current: readonly InventoryEntry[],
  recipe: RecipeDef,
  times: number,
): RecipeConsumptionPlan {
  const entries = [...current];
  const consumed: ConsumedPart[] = [];
  for (let index = 0; index < recipe.inputs.length; index += 1) {
    const taken = takeForInput(entries, recipe, index, times);
    if (!taken) return { status: 'missing', match: recipe.inputs[index]?.match ?? '' };
    consumed.push(...taken);
  }
  return {
    status: 'ok',
    remaining: entries.filter((entry) => entry.quantity > 0),
    consumed,
    primaryItemKey: consumed[0]?.itemKey ?? recipe.outputKey,
  };
}

export interface SkillProgressValue {
  readonly rank: number;
  readonly xp: number;
}

export interface SkillXpResult extends SkillProgressValue {
  readonly ranksGained: number;
}

/** Soma XP a uma skill e sobe postos enquanto houver XP, até o posto máximo. */
export function applySkillXp(current: SkillProgressValue, gained: number): SkillXpResult {
  let rank = Math.max(0, Math.floor(current.rank));
  let xp = Math.max(0, Math.floor(current.xp)) + Math.max(0, Math.floor(gained));
  let ranksGained = 0;
  while (rank < CRAFT_EXECUTION.MAX_SKILL_RANK && xp >= xpRequiredForSkillRank(rank)) {
    xp -= xpRequiredForSkillRank(rank);
    rank += 1;
    ranksGained += 1;
  }
  return { rank, xp, ranksGained };
}

export interface SkillXpShare {
  readonly skillId: string;
  readonly xp: number;
}

/** Reparte o XP da skill usada com as skills pai, pelas razões de cascata do catálogo. */
export function cascadeSkillXp(skillId: string, xp: number): readonly SkillXpShare[] {
  if (xp <= 0) return [];
  return getSkillAncestorChain(skillId).map((node, index) => ({
    skillId: node.id,
    xp: Math.max(1, Math.round(xp * (SKILL_CASCADE_RATIOS[index] ?? CASCADE_FALLBACK_RATIO))),
  }));
}

export interface CraftedOutput {
  readonly itemKey: string;
  readonly quantity: number;
  readonly quality: number;
  readonly masterwork: boolean;
}

export interface CraftRollInput {
  readonly recipe: RecipeDef;
  readonly times: number;
  readonly consumed: readonly ConsumedPart[];
  readonly skillRank: number;
  /** Bônus da estação (0 nas estações públicas da praça). */
  readonly stationBonus: number;
  /** Sorteio uniforme em [0, 1), feito no servidor. */
  readonly random: () => number;
}

/** Sorteia cada criação da fila: sorte de −5 a +5 e chance de obra-prima. */
export function rollCraftOutputs(input: CraftRollInput): readonly CraftedOutput[] {
  const inputQuality = weightedInputQuality(input.consumed);
  const chance = masterworkChance(input.skillRank, input.recipe.recommendedRank);
  return Array.from({ length: input.times }, () => {
    const luck = Math.round(input.random() * 2 * CRAFT_RULES.LUCK_RANGE - CRAFT_RULES.LUCK_RANGE);
    const base = craftQuality({
      inputQuality,
      skillRank: input.skillRank,
      stationBonus: input.stationBonus,
      luck,
    });
    const masterwork = input.random() < chance;
    return {
      itemKey: input.recipe.outputKey,
      quantity: input.recipe.outputQuantity,
      quality: masterwork ? clampQuality(base + CRAFT_RULES.MASTERWORK_QUALITY_BONUS) : base,
      masterwork,
    };
  });
}

/** XP total da fila na skill da receita, pela raridade do que foi criado. */
export function craftSkillXp(
  recipe: RecipeDef,
  times: number,
  primaryItemKey: string,
  skillRank: number,
): number {
  const rarityRank = RARITY_TIERS.indexOf(craftedRarity(recipe.outputKey, primaryItemKey));
  return lifeskillActionXp(rarityRank, skillRank, recipe.recommendedRank) * times;
}

/** Duração total da fila, em milissegundos. */
export function craftQueueDurationMs(baseSecondsPerCraft: number, times: number): number {
  return Math.round(baseSecondsPerCraft * times * 1000);
}
