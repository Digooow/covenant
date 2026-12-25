import { type WorldBiome, WORLD_BIOMES } from '@covenant/shared';
import ecologyData from './world-biome-catalog.data.json';
import { isStringIn, toNum4, toUnionKeyed } from './world-data-tuple.util';
import { type TerrainBlendLayer, toTerrainBlendLayer } from './world-terrain-layers';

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
  'cactus',
  'litter',
  'pebbles',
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

function toPropOdds(entries: readonly (readonly (string | number)[])[]): PropOdds {
  const odds: (readonly [SceneryKind, number])[] = [];
  for (const [rawKind, rawChance] of entries) {
    if (
      typeof rawKind === 'string' &&
      isStringIn(SCENERY_KINDS, rawKind) &&
      typeof rawChance === 'number'
    ) {
      odds.push([rawKind, rawChance]);
    }
  }
  return odds;
}

interface RawBiomeEcology {
  readonly carpet: readonly number[];
  readonly props: readonly (readonly (string | number)[])[];
  readonly cover: readonly (readonly (string | number)[])[];
  readonly coverRolls: number;
  readonly groves: number;
  readonly bareGround: string | null;
  readonly propRolls: number;
}

const RAW_ECOLOGY: Readonly<Record<WorldBiome, RawBiomeEcology>> = ecologyData;

export const BIOME_ECOLOGY: Readonly<Record<WorldBiome, BiomeEcology>> = toUnionKeyed(
  WORLD_BIOMES,
  (biome) => {
    const entry = RAW_ECOLOGY[biome];
    return {
      carpet: toNum4(entry.carpet),
      props: toPropOdds(entry.props),
      cover: toPropOdds(entry.cover),
      coverRolls: entry.coverRolls,
      groves: entry.groves,
      bareGround: entry.bareGround === null ? null : toTerrainBlendLayer(entry.bareGround),
      propRolls: entry.propRolls,
    };
  },
);
