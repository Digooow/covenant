import {
  type BiomeWeights,
  type PlanarPoint,
  type WorldBiome,
  type WorldMapLayout,
  WORLD_BIOMES,
  periodicValueNoise,
} from '@covenant/shared';
import { BIOME_ECOLOGY, type BiomeCarpet, type SceneryKind } from './world-biome-catalog.model';
import ecologyRulesData from './world-biome-ecology.data.json';
import type { TerrainBlendLayer, TerrainSplatWeights } from './world-terrain-layers';

export const ECOLOGY_RULES = ecologyRulesData.rules;

type Substrate = 'soil' | 'bare' | 'any';

const KIND_SUBSTRATE = ecologyRulesData.kindSubstrate as Readonly<Record<SceneryKind, Substrate>>;

const GROVE_KINDS: ReadonlySet<SceneryKind> = new Set(['tree', 'pine', 'bush']);
const EDGE_KINDS: ReadonlySet<SceneryKind> = new Set(['tree', 'pine', 'boulder']);

const BARE_LAYERS = ecologyRulesData.bareLayers as readonly TerrainBlendLayer[];

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const RAISED_SCRATCH = new Float64Array(WORLD_BIOMES.length);
const BIOME_CARPET_FLOWER_TABLE = new Float64Array(
  WORLD_BIOMES.map((biome) => BIOME_ECOLOGY[biome].carpet[2] ?? 0),
);

/** Preenche `out` com os pesos elevados e normalizados sem alocar objeto. */
export function sharpenBiomeWeightsInto(weights: BiomeWeights, out: Float64Array): void {
  const { SHARPEN_POWER, SHARPEN_CUTOFF } = ECOLOGY_RULES;
  let total = 0;
  for (let i = 0; i < WORLD_BIOMES.length; i += 1) {
    const value = weights[WORLD_BIOMES[i] as WorldBiome] ** SHARPEN_POWER;
    const kept = value < SHARPEN_CUTOFF ? 0 : value;
    out[i] = kept;
    total += kept;
  }
  const divisor = total || 1;
  for (let i = 0; i < WORLD_BIOMES.length; i += 1) {
    out[i] = (out[i] ?? 0) / divisor;
  }
}

export function carpetFlowerShareIndexed(sharpened: Float64Array): number {
  let sum = 0;
  for (let i = 0; i < WORLD_BIOMES.length; i += 1) {
    sum += (sharpened[i] ?? 0) * (BIOME_CARPET_FLOWER_TABLE[i] ?? 0);
  }
  return sum;
}

/** Laço simples, sem listas temporárias: roda milhões de vezes ao gerar o mundo. */
export function sharpenBiomeWeights(weights: BiomeWeights): BiomeWeights {
  sharpenBiomeWeightsInto(weights, RAISED_SCRATCH);
  const sharpened = {} as Record<WorldBiome, number>;
  for (let i = 0; i < WORLD_BIOMES.length; i += 1) {
    sharpened[WORLD_BIOMES[i] as WorldBiome] = RAISED_SCRATCH[i] ?? 0;
  }
  return sharpened;
}

export function territoryBiome(
  layout: WorldMapLayout,
  point: PlanarPoint,
  weights: BiomeWeights,
): WorldBiome {
  const { TERRITORY_CELL_M, TERRITORY_JITTER, TERRITORY_SALT } = ECOLOGY_RULES;
  let owner: WorldBiome = 'campo';
  let best = -1;
  WORLD_BIOMES.forEach((biome, index) => {
    const weight = weights[biome];
    if (weight <= 0) return;
    const wobble = periodicValueNoise(layout, point, TERRITORY_CELL_M, TERRITORY_SALT + index);
    const score = weight * (1 + (wobble - 0.5) * TERRITORY_JITTER);
    if (score > best) {
      best = score;
      owner = biome;
    }
  });
  return owner;
}

export function groveMaskAt(layout: WorldMapLayout, point: PlanarPoint, groves: number): number {
  if (groves <= 0) return 0;
  const rules = ECOLOGY_RULES;
  const broad = periodicValueNoise(layout, point, rules.GROVE_CELL_M, rules.GROVE_SALT);
  const detail = periodicValueNoise(layout, point, rules.GROVE_DETAIL_CELL_M, rules.GROVE_SALT + 1);
  const value = broad * (1 - rules.GROVE_DETAIL_SHARE) + detail * rules.GROVE_DETAIL_SHARE;
  const median = rules.GROVE_NOISE_MEDIAN;
  const threshold = median + (median - groves) * rules.GROVE_QUANTILE_SPREAD;
  return smoothstep(threshold - rules.GROVE_FADE, threshold + rules.GROVE_FADE, value);
}

export function bareShare(weights: TerrainSplatWeights): number {
  return Math.min(
    1,
    BARE_LAYERS.reduce((sum, layer) => sum + weights[layer], 0),
  );
}

export function carpetSoil(weights: TerrainSplatWeights): number {
  const rules = ECOLOGY_RULES;
  return (
    1 - smoothstep(1 - rules.CARPET_SOIL_FULL, 1 - rules.CARPET_SOIL_START, bareShare(weights))
  );
}

export function blendCarpet(weights: BiomeWeights): BiomeCarpet {
  const sum = [0, 0, 0, 0];
  for (const biome of WORLD_BIOMES) {
    const weight = weights[biome];
    if (weight <= 0) continue;
    BIOME_ECOLOGY[biome].carpet.forEach((value, index) => {
      sum[index] = (sum[index] ?? 0) + value * weight;
    });
  }
  return [sum[0] ?? 0, sum[1] ?? 0, sum[2] ?? 0, sum[3] ?? 0];
}

export interface PlacementSite {
  readonly kind: SceneryKind;
  readonly ownerWeight: number;
  readonly grove: number;
}

export function standFitness(site: PlacementSite): number {
  const rules = ECOLOGY_RULES;
  const grove = GROVE_KINDS.has(site.kind) ? site.grove : 1;
  const edge = EDGE_KINDS.has(site.kind)
    ? smoothstep(rules.EDGE_START, rules.EDGE_FULL, site.ownerWeight)
    : 1;
  return grove * edge;
}

export function fitsSubstrate(kind: SceneryKind, readBare: () => number): boolean {
  const substrate = KIND_SUBSTRATE[kind];
  if (substrate === 'any') return true;
  const bare = readBare();
  if (substrate === 'soil') return 1 - bare >= ECOLOGY_RULES.SOIL_MIN_FOR_PLANTS;
  return bare >= ECOLOGY_RULES.BARE_MIN_FOR_STONES;
}

/**
 * Com esse piso de chão nu, todo tipo já está decidido: planta não cabe e pedra
 * cabe. Serve para pular a conta da inclinação, que só aumentaria o chão nu.
 */
export function bareFloorDecides(floor: number): boolean {
  return (
    floor > 1 - ECOLOGY_RULES.SOIL_MIN_FOR_PLANTS && floor >= ECOLOGY_RULES.BARE_MIN_FOR_STONES
  );
}
