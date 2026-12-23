import type { WorldBiome } from './world-biome-field';
import {
  BIOME_RULES,
  BIOME_RULE_TOLERANCE,
  type BiomeRule,
  HIGHLAND_COOLING_C,
  PRIORITY_BIOMES,
  type RuleBiome,
  climateCenterDistance,
  pickCoherentBiome,
} from './world-biome-rules';
import { latitudeTemperatureC } from './world-climate-field';
import type { ClimateSite } from './world-climate-grid';

/**
 * Pesos suaves dos biomas pelas leis de coerência (docs/design-de-jogo/coerencia-bioma-relevo-clima.md
 * §4 e §10). Cada regra vira uma pertinência de 0 a 1 com bordas macias, multiplicada pela
 * proximidade do centro da faixa de clima. Os biomas planejados entram pelo `standIn`, o bioma
 * atual que os desenha até o cliente ganhar as peças próprias.
 */
export const BIOME_WEIGHT_SHAPE = {
  SOFT_TEMPERATURE_C: BIOME_RULE_TOLERANCE.TEMPERATURE_C,
  SOFT_MOISTURE: BIOME_RULE_TOLERANCE.MOISTURE,
  SOFT_SLOPE_DEG: BIOME_RULE_TOLERANCE.SLOPE_DEG,
  SOFT_SEA_M: BIOME_RULE_TOLERANCE.SEA_M,
  SOFT_HEIGHT_M: BIOME_RULE_TOLERANCE.HEIGHT_M,
  WETLAND_MAX_HEIGHT_M: 1.5,
  WETLAND_FADE_M: 1.5,
  HIGHLAND_FADE_C: 2,
  CENTER_FALLOFF: 0.5,
  PRIORITY_BOOST: 40,
} as const;

export interface BiomeWeightInputs {
  readonly site: ClimateSite;
  /** Intensidade do campo vulcânico no ponto, de 0 a 1. */
  readonly volcanic: number;
}

type Range = readonly [min: number, max: number];

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function band(value: number, [min, max]: Range, soft: number): number {
  return smoothstep(min - soft, min, value) * (1 - smoothstep(max, max + soft, value));
}

function requirementShare(rule: BiomeRule, inputs: BiomeWeightInputs): number {
  const shape = BIOME_WEIGHT_SHAPE;
  const { site } = inputs;
  if (rule.requires === 'volcanic') return inputs.volcanic;
  if (rule.requires === 'lowWetland') {
    const top = shape.WETLAND_MAX_HEIGHT_M;
    return 1 - smoothstep(top, top + shape.WETLAND_FADE_M, site.heightM);
  }
  if (rule.requires === 'highland') {
    const cooling = latitudeTemperatureC(site.latDeg) - site.temperatureC;
    return smoothstep(HIGHLAND_COOLING_C - shape.HIGHLAND_FADE_C, HIGHLAND_COOLING_C, cooling);
  }
  return 1;
}

function centerAffinity(rule: BiomeRule, site: ClimateSite): number {
  return Math.exp(-BIOME_WEIGHT_SHAPE.CENTER_FALLOFF * climateCenterDistance(rule, site));
}

/** Pertinência de 0 a 1 de um bioma das regras no ponto. */
export function ruleBiomeShare(biome: RuleBiome, inputs: BiomeWeightInputs): number {
  const shape = BIOME_WEIGHT_SHAPE;
  const rule = BIOME_RULES[biome];
  const { site } = inputs;
  const sea = rule.seaDistanceM ? band(site.seaDistanceM, rule.seaDistanceM, shape.SOFT_SEA_M) : 1;
  const height =
    rule.maxHeightM === undefined
      ? 1
      : 1 - smoothstep(rule.maxHeightM, rule.maxHeightM + shape.SOFT_HEIGHT_M, site.heightM);
  return (
    band(site.temperatureC, rule.temperatureC, shape.SOFT_TEMPERATURE_C) *
    band(site.moisture, rule.moisture, shape.SOFT_MOISTURE) *
    band(site.slopeDeg, rule.slopeDeg, shape.SOFT_SLOPE_DEG) *
    sea *
    height *
    requirementShare(rule, inputs)
  );
}

const RULE_BIOMES = Object.keys(BIOME_RULES) as RuleBiome[];

/** Pesos por bioma das regras (antes do `standIn`), normalizados para somar 1. */
export function coherentRuleWeights(inputs: BiomeWeightInputs): Map<RuleBiome, number> {
  const shares = new Map<RuleBiome, number>();
  let priority = 0;
  for (const biome of RULE_BIOMES) {
    const share = ruleBiomeShare(biome, inputs);
    if (share <= 0) continue;
    shares.set(biome, share);
    if (PRIORITY_BIOMES.includes(biome)) priority = Math.max(priority, share);
  }
  const yieldShare = (1 - priority) ** 2;
  const weights = new Map<RuleBiome, number>();
  let total = 0;
  for (const [biome, share] of shares) {
    const isPriority = PRIORITY_BIOMES.includes(biome);
    const boost = isPriority ? BIOME_WEIGHT_SHAPE.PRIORITY_BOOST : yieldShare;
    const value = share * boost * centerAffinity(BIOME_RULES[biome], inputs.site);
    if (value <= 0) continue;
    weights.set(biome, value);
    total += value;
  }
  if (total <= 0) {
    const site = {
      slopeDeg: inputs.site.slopeDeg,
      volcanic: inputs.volcanic > 0.5,
      lowWetland: false,
    };
    return new Map([[pickCoherentBiome(inputs.site, site), 1]]);
  }
  for (const [biome, value] of weights) weights.set(biome, value / total);
  return weights;
}

/** Pesos nos biomas que o cliente já desenha (cada bioma das regras somado no seu `standIn`). */
export function coherentWorldWeights(inputs: BiomeWeightInputs): Record<WorldBiome, number> {
  const weights: Record<WorldBiome, number> = {
    campo: 0,
    campoFlorido: 0,
    floresta: 0,
    bosque: 0,
    planicie: 0,
    capimAlto: 0,
    pantano: 0,
    pedreira: 0,
    deserto: 0,
    vulcanico: 0,
  };
  for (const [biome, value] of coherentRuleWeights(inputs)) {
    weights[BIOME_RULES[biome].standIn] += value;
  }
  return weights;
}
