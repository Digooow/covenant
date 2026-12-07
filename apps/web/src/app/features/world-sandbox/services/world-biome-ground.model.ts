import { type BiomeWeights, type WorldBiome, WORLD_BIOMES } from '@covenant/shared';
import type { TerrainBlendLayer } from './world-terrain-layers';

export type BiomeFloor = readonly (readonly [TerrainBlendLayer, number])[];

export const BIOME_FLOOR: Readonly<Record<WorldBiome, BiomeFloor>> = {
  campo: [['grama-flores', 0.08]],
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
    ['chao-pedras', 0.55],
    ['rocha', 0.45],
    ['cascalho', 0.4],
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
