import { type BiomeWeights, type WorldBiome, WORLD_BIOMES, blendBiomes } from '@covenant/shared';
import { BIOME_ECOLOGY } from './world-biome-ecology.model';
import type { TerrainBlendLayer } from './world-terrain-layers';

export type BiomeFloor = readonly (readonly [TerrainBlendLayer, number])[];

export const BIOME_FLOOR: Readonly<Record<WorldBiome, BiomeFloor>> = {
  campo: [],
  campoFlorido: [['grama-flores', 0.85]],
  floresta: [
    ['folhas', 0.7],
    ['musgo', 0.3],
  ],
  bosque: [
    ['folhas', 0.35],
    ['grama-flores', 0.15],
  ],
  planicie: [['grama-seca', 0.25]],
  capimAlto: [['grama-seca', 0.8]],
  pantano: [
    ['lama', 0.65],
    ['musgo', 0.45],
  ],
  pedreira: [
    ['cascalho', 0.45],
    ['rocha', 0.35],
    ['chao-pedras', 0.3],
  ],
  deserto: [
    ['areia', 0.7],
    ['terra-rachada', 0.6],
  ],
  vulcanico: [
    ['rocha', 0.7],
    ['chao-pedras', 0.5],
    ['cascalho', 0.15],
  ],
};

export function blendBiomeFloor(weights: BiomeWeights): BiomeFloor {
  const shares = new Map<TerrainBlendLayer, number>();
  for (const biome of WORLD_BIOMES) {
    const weight = weights[biome];
    if (weight <= 0) continue;
    for (const [layer, share] of BIOME_FLOOR[biome]) {
      shares.set(layer, (shares.get(layer) ?? 0) + weight * share);
    }
  }
  return [...shares];
}

/** Chão nu que fecha o resto do piso dos biomas de pedra e areia: nada de grama por baixo. */
export function blendBareGround(weights: BiomeWeights): BiomeFloor {
  const shares = new Map<TerrainBlendLayer, number>();
  for (const biome of WORLD_BIOMES) {
    const layer = BIOME_ECOLOGY[biome].bareGround;
    if (!layer || weights[biome] <= 0) continue;
    shares.set(layer, (shares.get(layer) ?? 0) + weights[biome]);
  }
  return [...shares];
}

const GREEN_ROCK_LINE_M = 26;
const STONY_ROCK_LINE_M = 9;

/** Altura a partir da qual o topo vira rocha: cedo na pedreira, quase nunca no verde. */
export const BIOME_ROCK_LINE_M: BiomeWeights = {
  campo: GREEN_ROCK_LINE_M,
  campoFlorido: GREEN_ROCK_LINE_M,
  floresta: GREEN_ROCK_LINE_M,
  bosque: GREEN_ROCK_LINE_M,
  planicie: GREEN_ROCK_LINE_M,
  capimAlto: GREEN_ROCK_LINE_M,
  pantano: GREEN_ROCK_LINE_M,
  pedreira: STONY_ROCK_LINE_M,
  deserto: STONY_ROCK_LINE_M,
  vulcanico: STONY_ROCK_LINE_M,
};

export function rockLineAt(weights: BiomeWeights): number {
  return blendBiomes(weights, BIOME_ROCK_LINE_M);
}
