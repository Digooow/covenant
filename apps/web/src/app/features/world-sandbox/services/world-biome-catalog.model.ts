import type { WorldBiome } from '@covenant/shared';
import type { TerrainBlendLayer } from './world-terrain-layers';
import biomeEcologyData from './world-biome-catalog.data.json';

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

export const BIOME_ECOLOGY = biomeEcologyData as unknown as Readonly<
  Record<WorldBiome, BiomeEcology>
>;
