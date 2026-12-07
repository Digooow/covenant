import { type BiomeWeights, type WorldBiome, WORLD_BIOMES, blendBiomes } from '@covenant/shared';

export type GrassTint = readonly [red: number, green: number, blue: number];

export interface BiomeGround {
  readonly dirt: number;
  readonly rock: number;
  readonly sand: number;
  readonly tint: GrassTint;
}

export const BIOME_GROUND: Readonly<Record<WorldBiome, BiomeGround>> = {
  campo: { dirt: 0, rock: 0, sand: 0, tint: [1, 1, 1] },
  floresta: { dirt: 0.5, rock: 0, sand: 0, tint: [0.7, 0.84, 0.64] },
  planicie: { dirt: 0, rock: 0, sand: 0, tint: [1.1, 1.06, 0.8] },
  capimAlto: { dirt: 0.05, rock: 0, sand: 0, tint: [1.22, 1.02, 0.6] },
  pedreira: { dirt: 0.3, rock: 0.6, sand: 0, tint: [0.92, 0.92, 0.8] },
  deserto: { dirt: 0, rock: 0, sand: 0.9, tint: [1.2, 1.04, 0.7] },
};

const GROUND_COLUMNS = {
  dirt: biomeColumn((ground) => ground.dirt),
  rock: biomeColumn((ground) => ground.rock),
  sand: biomeColumn((ground) => ground.sand),
  tintRed: biomeColumn((ground) => ground.tint[0]),
  tintGreen: biomeColumn((ground) => ground.tint[1]),
  tintBlue: biomeColumn((ground) => ground.tint[2]),
} as const;

function biomeColumn(read: (ground: BiomeGround) => number): BiomeWeights {
  return Object.fromEntries(
    WORLD_BIOMES.map((biome) => [biome, read(BIOME_GROUND[biome])]),
  ) as BiomeWeights;
}

export function blendBiomeGround(weights: BiomeWeights): BiomeGround {
  const columns = GROUND_COLUMNS;
  return {
    dirt: blendBiomes(weights, columns.dirt),
    rock: blendBiomes(weights, columns.rock),
    sand: blendBiomes(weights, columns.sand),
    tint: [
      blendBiomes(weights, columns.tintRed),
      blendBiomes(weights, columns.tintGreen),
      blendBiomes(weights, columns.tintBlue),
    ],
  };
}
