import type { WorldBiome } from './world-biome-field';
import { type ClimateSample, latitudeTemperatureC } from './world-climate-field';

/**
 * Leis de coerência dos biomas (docs/design-de-jogo/coerencia-bioma-relevo-clima.md §4 e §9).
 * Cada bioma tem faixa de temperatura e umidade, limites de inclinação, altitude e distância do
 * mar e, quando é o caso, uma exigência (campo vulcânico, baixada alagável). O seletor escolhe
 * só entre os biomas que cumprem as regras; o validador diz qual regra um ponto quebra.
 */
export const PLANNED_BIOMES = [
  'selva',
  'mataSeca',
  'araucaria',
  'taiga',
  'tundra',
  'campoAltitude',
  'geleira',
  'praia',
  'restinga',
  'mangue',
] as const;
export type PlannedBiome = (typeof PLANNED_BIOMES)[number];
export type RuleBiome = WorldBiome | PlannedBiome;

export type BiomeRequirement = 'volcanic' | 'lowWetland' | 'highland';
type Range = readonly [min: number, max: number];

export interface BiomeRule {
  readonly temperatureC: Range;
  readonly moisture: Range;
  readonly slopeDeg: Range;
  readonly seaDistanceM?: Range;
  readonly maxHeightM?: number;
  readonly requires?: BiomeRequirement;
  /** Bioma atual que desenha este até o cliente ganhar as peças próprias (fase 4). */
  readonly standIn: WorldBiome;
}

const ANY_TEMPERATURE: Range = [-60, 60];
const ANY_MOISTURE: Range = [0, 1];
const ANY_SLOPE: Range = [0, 90];

export const BIOME_RULES: Readonly<Record<RuleBiome, BiomeRule>> = {
  floresta: { temperatureC: [4, 20], moisture: [0.6, 1], slopeDeg: [0, 50], standIn: 'floresta' },
  bosque: { temperatureC: [4, 22], moisture: [0.55, 0.8], slopeDeg: [0, 45], standIn: 'bosque' },
  campo: { temperatureC: [2, 24], moisture: [0.25, 0.45], slopeDeg: [0, 40], standIn: 'campo' },
  campoFlorido: {
    temperatureC: [10, 24],
    moisture: [0.45, 0.6],
    slopeDeg: [0, 35],
    standIn: 'campoFlorido',
  },
  planicie: {
    temperatureC: [-2, 22],
    moisture: [0.15, 0.4],
    slopeDeg: [0, 40],
    standIn: 'planicie',
  },
  capimAlto: {
    temperatureC: [18, 30],
    moisture: [0.3, 0.6],
    slopeDeg: [0, 40],
    standIn: 'capimAlto',
  },
  pantano: {
    temperatureC: [-2, 30],
    moisture: [0.75, 1],
    slopeDeg: [0, 3],
    requires: 'lowWetland',
    standIn: 'pantano',
  },
  pedreira: {
    temperatureC: [-6, 60],
    moisture: ANY_MOISTURE,
    slopeDeg: [40, 90],
    standIn: 'pedreira',
  },
  deserto: { temperatureC: [8, 32], moisture: [0, 0.18], slopeDeg: [0, 42], standIn: 'deserto' },
  vulcanico: {
    temperatureC: ANY_TEMPERATURE,
    moisture: ANY_MOISTURE,
    slopeDeg: ANY_SLOPE,
    requires: 'volcanic',
    standIn: 'vulcanico',
  },
  selva: { temperatureC: [21, 30], moisture: [0.72, 1], slopeDeg: [0, 50], standIn: 'floresta' },
  mataSeca: {
    temperatureC: [20, 32],
    moisture: [0.2, 0.4],
    slopeDeg: [0, 40],
    standIn: 'capimAlto',
  },
  araucaria: {
    temperatureC: [11, 18],
    moisture: [0.6, 1],
    slopeDeg: [0, 45],
    standIn: 'floresta',
  },
  taiga: { temperatureC: [-6, 4], moisture: [0.35, 1], slopeDeg: [0, 45], standIn: 'floresta' },
  tundra: { temperatureC: [-14, -2], moisture: [0, 1], slopeDeg: [0, 42], standIn: 'planicie' },
  campoAltitude: {
    temperatureC: [-2, 10],
    moisture: [0.35, 1],
    slopeDeg: [0, 42],
    requires: 'highland',
    standIn: 'campo',
  },
  geleira: {
    temperatureC: [-60, -10],
    moisture: ANY_MOISTURE,
    slopeDeg: ANY_SLOPE,
    standIn: 'pedreira',
  },
  praia: {
    temperatureC: [-2, 60],
    moisture: ANY_MOISTURE,
    slopeDeg: [0, 8],
    seaDistanceM: [0, 30],
    maxHeightM: 2,
    standIn: 'deserto',
  },
  restinga: {
    temperatureC: [14, 30],
    moisture: [0.3, 1],
    slopeDeg: [0, 12],
    seaDistanceM: [30, 120],
    maxHeightM: 8,
    standIn: 'planicie',
  },
  mangue: {
    temperatureC: [20, 30],
    moisture: [0.5, 1],
    slopeDeg: [0, 5],
    seaDistanceM: [0, 40],
    maxHeightM: 1.5,
    standIn: 'pantano',
  },
};

/** Vizinhos que a Terra não permite a menos de 120 m (§9). */
export const FORBIDDEN_NEIGHBORS: readonly (readonly [RuleBiome, RuleBiome])[] = [
  ['deserto', 'pantano'],
  ['deserto', 'selva'],
  ['deserto', 'floresta'],
  ['deserto', 'mangue'],
  ['geleira', 'floresta'],
  ['geleira', 'bosque'],
  ['geleira', 'selva'],
  ['geleira', 'araucaria'],
  ['geleira', 'taiga'],
  ['geleira', 'mataSeca'],
  ['geleira', 'mangue'],
  ['selva', 'taiga'],
  ['selva', 'tundra'],
  ['capimAlto', 'taiga'],
  ['capimAlto', 'tundra'],
];

/** Faixa de transição aceita em volta de cada limite (a borda macia dos pesos). */
export const BIOME_RULE_TOLERANCE = {
  TEMPERATURE_C: 2,
  MOISTURE: 0.06,
  SLOPE_DEG: 3,
  SEA_M: 12,
  HEIGHT_M: 1,
} as const;

/** Resfriamento mínimo pela altitude para valer como terra alta (campo de altitude). */
export const HIGHLAND_COOLING_C = 6;

export interface BiomeSiteContext {
  readonly slopeDeg: number;
  readonly volcanic: boolean;
  readonly lowWetland: boolean;
}

export type BiomeRuleViolation =
  'temperatura' | 'umidade' | 'inclinacao' | 'mar' | 'altitude' | 'exigencia';

function outside(value: number, [min, max]: Range, tolerance = 0): boolean {
  return value < min - tolerance || value > max + tolerance;
}

function meetsRequirement(
  rule: BiomeRule,
  climate: ClimateSample,
  site: BiomeSiteContext,
): boolean {
  if (rule.requires === 'volcanic') return site.volcanic;
  if (rule.requires === 'lowWetland') return site.lowWetland;
  if (rule.requires === 'highland') {
    return latitudeTemperatureC(climate.latDeg) - climate.temperatureC >= HIGHLAND_COOLING_C;
  }
  return true;
}

/** Regras que o bioma quebra no ponto; lista vazia = coerente. */
export function biomeRuleViolations(
  biome: RuleBiome,
  climate: ClimateSample,
  site: BiomeSiteContext,
): BiomeRuleViolation[] {
  const rule = BIOME_RULES[biome];
  const tolerance = BIOME_RULE_TOLERANCE;
  const checks: readonly (readonly [BiomeRuleViolation, boolean])[] = [
    ['temperatura', outside(climate.temperatureC, rule.temperatureC, tolerance.TEMPERATURE_C)],
    ['umidade', outside(climate.moisture, rule.moisture, tolerance.MOISTURE)],
    ['inclinacao', outside(site.slopeDeg, rule.slopeDeg, tolerance.SLOPE_DEG)],
    [
      'mar',
      rule.seaDistanceM ? outside(climate.seaDistanceM, rule.seaDistanceM, tolerance.SEA_M) : false,
    ],
    [
      'altitude',
      rule.maxHeightM === undefined
        ? false
        : climate.heightM > rule.maxHeightM + tolerance.HEIGHT_M,
    ],
    ['exigencia', !meetsRequirement(rule, climate, site)],
  ];
  return checks.filter(([, broken]) => broken).map(([name]) => name);
}

export function areForbiddenNeighbors(a: RuleBiome, b: RuleBiome): boolean {
  return FORBIDDEN_NEIGHBORS.some(
    ([left, right]) => (left === a && right === b) || (left === b && right === a),
  );
}

/** Ordem de precedência do §10: exigências e costa antes do clima geral. */
export const PRIORITY_BIOMES: readonly RuleBiome[] = [
  'vulcanico',
  'geleira',
  'mangue',
  'praia',
  'restinga',
  'pedreira',
  'pantano',
];

/** Distância normalizada do clima do ponto até o centro da faixa do bioma (0 = no centro). */
export function climateCenterDistance(rule: BiomeRule, climate: ClimateSample): number {
  const [tMin, tMax] = rule.temperatureC;
  const [mMin, mMax] = rule.moisture;
  const dt = (climate.temperatureC - (tMin + tMax) / 2) / Math.max(1, (tMax - tMin) / 2);
  const dm = (climate.moisture - (mMin + mMax) / 2) / Math.max(0.05, (mMax - mMin) / 2);
  return dt * dt + dm * dm;
}

/**
 * Bioma coerente para o ponto (§10). `candidates` limita a escolha (por exemplo, só os biomas
 * que o cliente já desenha). Sem candidato que cumpra as regras, devolve o mais perto do centro.
 */
export function pickCoherentBiome(
  climate: ClimateSample,
  site: BiomeSiteContext,
  candidates: readonly RuleBiome[] = [
    ...PRIORITY_BIOMES,
    ...Object.keys(BIOME_RULES),
  ] as RuleBiome[],
): RuleBiome {
  const allowed = new Set(candidates);
  const fits = (biome: RuleBiome): boolean =>
    allowed.has(biome) && biomeRuleViolations(biome, climate, site).length === 0;
  const priority = PRIORITY_BIOMES.find((biome) => fits(biome));
  if (priority) return priority;
  const priorityBiomes = new Set<RuleBiome>(PRIORITY_BIOMES);
  const general = candidates.filter((biome) => !priorityBiomes.has(biome));
  const ranked = [...general].sort(
    (a, b) =>
      climateCenterDistance(BIOME_RULES[a], climate) -
      climateCenterDistance(BIOME_RULES[b], climate),
  );
  return ranked.find((biome) => fits(biome)) ?? ranked[0] ?? 'campo';
}
