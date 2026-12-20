/**
 * Raridade e qualidade de materiais e itens.
 * Fonte: docs/design-de-jogo/raridade-e-qualidade.md (aprovado em 2026-12-19).
 */

export const RARITY_TIERS = ['comum', 'incomum', 'raro', 'ultraRaro', 'lendario', 'unico'] as const;
export type RarityTier = (typeof RARITY_TIERS)[number];

/** Níveis sorteáveis no mundo; `unico` é um marco fixo do gerador, nunca sorteado. */
export const ROLLABLE_RARITY_TIERS = [
  'comum',
  'incomum',
  'raro',
  'ultraRaro',
  'lendario',
] as const satisfies readonly RarityTier[];
export type RollableRarityTier = (typeof ROLLABLE_RARITY_TIERS)[number];

export interface RarityTierSpec {
  readonly tier: RarityTier;
  readonly label: string;
  readonly rank: number;
  readonly baseChance: number;
  readonly qualityMin: number;
  readonly qualityMax: number;
  readonly atlasColor: string;
}

const RARITY_RAW: readonly string[] = [
  'comum|Comum|0|0.7|1|30|pedra',
  'incomum|Incomum|1|0.22|20|50|folha',
  'raro|Raro|2|0.065|40|70|safira',
  'ultraRaro|Ultra raro|3|0.014|60|85|arcano',
  'lendario|Lendário|4|0.001|80|100|ambar',
  'unico|Único|5|0|100|100|rubi',
];

function parseRarity(raw: string): RarityTierSpec {
  const [tier, label, rank, chance, qMin, qMax, color] = raw.split('|') as [
    RarityTier,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  return {
    tier,
    label,
    rank: Number(rank),
    baseChance: Number(chance),
    qualityMin: Number(qMin),
    qualityMax: Number(qMax),
    atlasColor: color,
  };
}

export const RARITY_TIER_SPECS: Readonly<Record<RarityTier, RarityTierSpec>> = Object.fromEntries(
  RARITY_RAW.map((raw) => {
    const spec = parseRarity(raw);
    return [spec.tier, spec];
  }),
) as Record<RarityTier, RarityTierSpec>;

export const QUALITY_BANDS = [
  'bruto',
  'bom',
  'fino',
  'excelente',
  'primoroso',
  'perfeito',
] as const;
export type QualityBand = (typeof QUALITY_BANDS)[number];

export const QUALITY_LIMITS = { MIN: 1, MAX: 100 } as const;

/** Limite superior (inclusivo) de cada faixa de qualidade, na ordem de `QUALITY_BANDS`. */
const QUALITY_BAND_CEILINGS = [20, 40, 60, 80, 99, 100] as const;

export const QUALITY_BAND_LABELS: Readonly<Record<QualityBand, string>> = {
  bruto: 'Bruto',
  bom: 'Bom',
  fino: 'Fino',
  excelente: 'Excelente',
  primoroso: 'Primoroso',
  perfeito: 'Perfeito',
};

export const RARITY_ROLL = {
  DANGER_WEIGHT_PER_RANK: 0.25,
  OLD_GROWTH_WEIGHT_PER_RANK: 0.5,
  MAX_DANGER_LEVEL: 6,
} as const;

export const MATERIAL_QUALITY = {
  SKILL_WEIGHT_PER_RANK: 0.15,
  MAX_TOOL_BONUS: 15,
  MAX_SKILL_RANK: 100,
} as const;

export function clampQuality(value: number): number {
  if (!Number.isFinite(value)) return QUALITY_LIMITS.MIN;
  return Math.min(QUALITY_LIMITS.MAX, Math.max(QUALITY_LIMITS.MIN, Math.round(value)));
}

export function qualityBandIndex(quality: number): number {
  const q = clampQuality(quality);
  const index = QUALITY_BAND_CEILINGS.findIndex((ceiling) => q <= ceiling);
  return index === -1 ? QUALITY_BANDS.length - 1 : index;
}

export function qualityBandOf(quality: number): QualityBand {
  return QUALITY_BANDS[qualityBandIndex(quality)] ?? 'bruto';
}

/** Qualidade média ponderada ao juntar duas pilhas da mesma faixa. */
export function mergeStackQuality(
  current: { readonly quality: number; readonly quantity: number },
  incoming: { readonly quality: number; readonly quantity: number },
): number {
  const total = current.quantity + incoming.quantity;
  if (total <= 0) return clampQuality(incoming.quality);
  return clampQuality(
    (current.quality * current.quantity + incoming.quality * incoming.quantity) / total,
  );
}

export interface RarityRollContext {
  /** Nível de perigo da região: 0 na praça, sobe com a distância. */
  readonly danger: number;
  /** Idade da mata ou profundidade normalizada (0 a 1). */
  readonly oldGrowth: number;
  /** Afinidade da espécie com o bioma (0,5 a 1,5). */
  readonly affinity: number;
}

/** Chance final de cada nível sorteável no local (soma 1). */
export function rarityChances(
  context: RarityRollContext,
): Readonly<Record<RollableRarityTier, number>> {
  const danger = Math.min(RARITY_ROLL.MAX_DANGER_LEVEL, Math.max(0, context.danger));
  const oldGrowth = Math.min(1, Math.max(0, context.oldGrowth));
  const affinity = Math.max(0, context.affinity);
  const weights = ROLLABLE_RARITY_TIERS.map((tier) => {
    const spec = RARITY_TIER_SPECS[tier];
    const r = spec.rank;
    return (
      spec.baseChance *
      (1 + RARITY_ROLL.DANGER_WEIGHT_PER_RANK * danger * r) *
      (1 + RARITY_ROLL.OLD_GROWTH_WEIGHT_PER_RANK * oldGrowth * r) *
      affinity ** r
    );
  });
  const sum = weights.reduce((acc, value) => acc + value, 0);
  return Object.fromEntries(
    ROLLABLE_RARITY_TIERS.map((tier, index) => [tier, sum > 0 ? (weights[index] ?? 0) / sum : 0]),
  ) as Record<RollableRarityTier, number>;
}

/** Escolhe o nível a partir de um número de 0 a 1 sorteado pelo servidor. */
export function pickRarityTier(
  chances: Readonly<Record<RollableRarityTier, number>>,
  roll: number,
): RollableRarityTier {
  let ceiling = 0;
  for (const tier of ROLLABLE_RARITY_TIERS) {
    ceiling += chances[tier];
    if (roll < ceiling) return tier;
  }
  return 'comum';
}

export interface MaterialQualityInput {
  readonly tier: RarityTier;
  /** Número de 0 a 1 sorteado no servidor. */
  readonly roll: number;
  readonly skillRank: number;
  readonly toolBonus: number;
}

/** Qualidade do material colhido: faixa do nível + habilidade + ferramenta. */
export function materialQuality(input: MaterialQualityInput): number {
  const spec = RARITY_TIER_SPECS[input.tier];
  const roll = Math.min(1, Math.max(0, input.roll));
  const rank = Math.min(MATERIAL_QUALITY.MAX_SKILL_RANK, Math.max(0, input.skillRank));
  const tool = Math.min(MATERIAL_QUALITY.MAX_TOOL_BONUS, Math.max(0, input.toolBonus));
  return clampQuality(
    spec.qualityMin +
      roll * (spec.qualityMax - spec.qualityMin) +
      MATERIAL_QUALITY.SKILL_WEIGHT_PER_RANK * rank +
      tool,
  );
}
