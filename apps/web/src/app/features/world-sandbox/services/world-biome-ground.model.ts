import { type BiomeWeights, type WorldBiome, WORLD_BIOMES, blendBiomes } from '@covenant/shared';
import { BIOME_ECOLOGY } from './world-biome-catalog.model';
import groundData from './world-biome-ground.data.json';
import { toUnionKeyed } from './world-data-tuple.util';
import { type TerrainBlendLayer, toTerrainBlendLayer } from './world-terrain-layers';

export type BiomeFloor = readonly (readonly [TerrainBlendLayer, number])[];

const RAW_FLOOR: Readonly<Record<WorldBiome, readonly (readonly (string | number)[])[]>> =
  groundData.floor;

export const BIOME_FLOOR: Readonly<Record<WorldBiome, BiomeFloor>> = toUnionKeyed(
  WORLD_BIOMES,
  (biome) => {
    const shares: (readonly [TerrainBlendLayer, number])[] = [];
    for (const [layer, share] of RAW_FLOOR[biome]) {
      if (typeof layer === 'string' && typeof share === 'number') {
        shares.push([toTerrainBlendLayer(layer), share]);
      }
    }
    return shares;
  },
);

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

export function blendBareGround(weights: BiomeWeights): BiomeFloor {
  const shares = new Map<TerrainBlendLayer, number>();
  for (const biome of WORLD_BIOMES) {
    const layer = BIOME_ECOLOGY[biome].bareGround;
    if (!layer || weights[biome] <= 0) continue;
    shares.set(layer, (shares.get(layer) ?? 0) + weights[biome]);
  }
  return [...shares];
}

const BIOME_ROCK_LINE_M: BiomeWeights = groundData.rockLineM;

export function rockLineAt(weights: BiomeWeights): number {
  return blendBiomes(weights, BIOME_ROCK_LINE_M);
}
