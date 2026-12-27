import { type BiomeWeights, type WorldBiome, WORLD_BIOMES, blendBiomes } from '@covenant/shared';
import { BIOME_ECOLOGY } from './world-biome-catalog.model';
import groundData from './world-biome-ground.data.json';
import { toUnionKeyed } from './world-data-tuple.util';
import {
  TERRAIN_BLEND_LAYER_NAMES,
  type TerrainBlendLayer,
  toTerrainBlendLayer,
} from './world-terrain-layers';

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

const BLEND_LAYER_INDEX: ReadonlyMap<TerrainBlendLayer, number> = new Map(
  TERRAIN_BLEND_LAYER_NAMES.map((layer, index) => [layer, index]),
);

const BIOME_FLOOR_INDEXED: readonly (readonly (readonly [layerIndex: number, share: number])[])[] =
  WORLD_BIOMES.map((biome) =>
    BIOME_FLOOR[biome].map(([layer, share]) => [BLEND_LAYER_INDEX.get(layer) ?? 0, share] as const),
  );

const BIOME_BARE_INDEX = new Int8Array(
  WORLD_BIOMES.map((biome) => {
    const layer = BIOME_ECOLOGY[biome].bareGround;
    return layer ? (BLEND_LAYER_INDEX.get(layer) ?? -1) : -1;
  }),
);

export function accumulateBiomeFloorIndexed(sharpened: Float64Array, out: Float64Array): void {
  out.fill(0);
  for (let b = 0; b < WORLD_BIOMES.length; b += 1) {
    const weight = sharpened[b] ?? 0;
    if (weight <= 0) continue;
    const entries = BIOME_FLOOR_INDEXED[b];
    if (!entries) continue;
    for (let e = 0; e < entries.length; e += 1) {
      const entry = entries[e];
      if (!entry) continue;
      const idx = entry[0];
      out[idx] = (out[idx] ?? 0) + weight * entry[1];
    }
  }
}

export function accumulateBareGroundIndexed(sharpened: Float64Array, out: Float64Array): void {
  out.fill(0);
  for (let b = 0; b < WORLD_BIOMES.length; b += 1) {
    const weight = sharpened[b] ?? 0;
    if (weight <= 0) continue;
    const bareIdx = BIOME_BARE_INDEX[b] ?? -1;
    if (bareIdx < 0) continue;
    out[bareIdx] = (out[bareIdx] ?? 0) + weight;
  }
}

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

const BIOME_ROCK_LINE_TABLE = new Float64Array(
  WORLD_BIOMES.map((biome) => BIOME_ROCK_LINE_M[biome]),
);

export function rockLineFromIndexed(sharpened: Float64Array): number {
  let sum = 0;
  for (let b = 0; b < WORLD_BIOMES.length; b += 1) {
    sum += (sharpened[b] ?? 0) * (BIOME_ROCK_LINE_TABLE[b] ?? 0);
  }
  return sum;
}

export function rockLineAt(weights: BiomeWeights): number {
  return blendBiomes(weights, BIOME_ROCK_LINE_M);
}
