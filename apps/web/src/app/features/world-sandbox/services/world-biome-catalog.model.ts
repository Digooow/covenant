import type { WorldBiome } from '@covenant/shared';
import type { TerrainBlendLayer } from './world-terrain-layers';

export const SCENERY_KINDS = [
  'tree',
  'pine',
  'rock',
  'boulder',
  'bush',
  'fern',
  'grass',
  'tallGrass',
  'reed',
  'flowers',
  'deadTree',
] as const;
export type SceneryKind = (typeof SCENERY_KINDS)[number];

export type PropOdds = readonly (readonly [SceneryKind, number])[];

export type BiomeCarpet = readonly [grass: number, dryness: number, flowers: number, ferns: number];

export interface BiomeEcology {
  readonly carpet: BiomeCarpet;
  readonly props: PropOdds;
  readonly cover: PropOdds;
  readonly coverRolls: number;
  readonly groves: number;
  readonly bareGround: TerrainBlendLayer | null;
  readonly propRolls: number;
}

const ecology = (
  carpet: BiomeCarpet,
  props: PropOdds,
  [cover, coverRolls]: readonly [PropOdds, number],
  groves: number,
  bareGround: TerrainBlendLayer | null = null,
  propRolls = 1,
): BiomeEcology => ({ carpet, props, cover, coverRolls, groves, bareGround, propRolls });

const NO_COVER: readonly [PropOdds, number] = [[], 0];

export const BIOME_ECOLOGY: Readonly<Record<WorldBiome, BiomeEcology>> = {
  campo: ecology(
    [1, 0.08, 0, 0],
    [
      ['tree', 0.35],
      ['bush', 0.25],
    ],
    [
      [
        ['grass', 0.42],
        ['bush', 0.16],
      ],
      2,
    ],
    0.18,
  ),
  campoFlorido: ecology(
    [0.85, 0, 1, 0],
    [],
    [
      [
        ['flowers', 0.65],
        ['grass', 0.22],
      ],
      3,
    ],
    0,
  ),
  floresta: ecology(
    [0.75, 0.1, 0, 1],
    [
      ['tree', 0.5],
      ['pine', 0.28],
      ['bush', 0.16],
    ],
    [
      [
        ['fern', 0.48],
        ['bush', 0.22],
      ],
      4,
    ],
    0.9,
    null,
    2,
  ),
  bosque: ecology(
    [0.9, 0.05, 0.06, 0.35],
    [
      ['tree', 0.42],
      ['pine', 0.1],
      ['bush', 0.22],
    ],
    [
      [
        ['grass', 0.28],
        ['fern', 0.24],
        ['bush', 0.16],
      ],
      3,
    ],
    0.52,
    null,
    2,
  ),
  planicie: ecology([0.75, 0.35, 0, 0], [], [[['grass', 0.15]], 1], 0),
  capimAlto: ecology([0.5, 0.6, 0, 0], [], [[['tallGrass', 0.92]], 8], 0),
  pantano: ecology(
    [0.35, 0, 0, 0.25],
    [
      ['deadTree', 0.06],
      ['bush', 0.12],
    ],
    [[['reed', 0.6]], 3],
    0.3,
  ),
  pedreira: ecology(
    [0, 0, 0, 0],
    [
      ['boulder', 0.12],
      ['rock', 0.22],
    ],
    NO_COVER,
    0,
    'cascalho',
  ),
  deserto: ecology(
    [0, 0, 0, 0],
    [
      ['rock', 0.03],
      ['boulder', 0.012],
    ],
    NO_COVER,
    0,
    'areia',
  ),
  vulcanico: ecology(
    [0, 0, 0, 0],
    [
      ['boulder', 0.1],
      ['rock', 0.12],
      ['deadTree', 0.01],
    ],
    NO_COVER,
    0,
    'rocha',
  ),
};
