import {
  type BiomeWeights,
  type PlanarPoint,
  type WorldBiome,
  type WorldMapLayout,
  hexCenter,
  hexTerrainHeight,
  isInsidePlaza,
  sampleBiomeWeights,
  sampleSurfaceHeight,
  sampleTrailWeight,
  wrapIndex,
} from '@covenant/shared';
import {
  bareShare,
  groveMaskAt,
  fitsSubstrate,
  sharpenBiomeWeights,
  standFitness,
  territoryBiome,
} from './world-biome-ecology.model';
import {
  BIOME_ECOLOGY,
  type BiomeEcology,
  type PropOdds,
  type SceneryKind,
} from './world-biome-catalog.model';
import { type ChunkKey, chunkHexes, tileHash } from './world-hex-chunk.model';
import { splatWeightsAt, surfaceGradientAt } from './world-terrain-surface.model';

export { SCENERY_KINDS, type SceneryKind } from './world-biome-catalog.model';

export interface SceneryPlacement {
  readonly kind: SceneryKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly yawRad: number;
  readonly variant: number;
}

export const WORLD_SCENERY_RULES = {
  TREE_MIN_HEIGHT_M: 0.75,
  JITTER_M: 0.8,
  COVER_SPREAD_M: 2.2,
  TRAIL_CLEARANCE: 0.2,
  VARIANT_COUNT: 24,
} as const;

const SCALE_RANGES: Readonly<Record<SceneryKind, readonly [number, number]>> = {
  tree: [0.88, 1.32],
  pine: [0.9, 1.35],
  rock: [0.55, 1.35],
  boulder: [1.6, 2.8],
  bush: [0.85, 1.45],
  fern: [0.9, 1.45],
  grass: [0.9, 1.6],
  tallGrass: [1.8, 2.8],
  reed: [1.6, 2.6],
  deadTree: [0.7, 1.1],
  flowers: [1, 1.65],
};

const TALL_KINDS: ReadonlySet<SceneryKind> = new Set(['tree', 'pine']);

const SCENERY_SALTS = {
  FITNESS: 5,
  PICK: 11,
  JITTER_X: 23,
  JITTER_Z: 37,
  SCALE: 41,
  YAW: 53,
  VARIANT: 67,
  COVER_STRIDE: 101,
  PROP_STRIDE: 211,
} as const;
const TAU = Math.PI * 2;

type HexRandom = (salt: number) => number;

function lerp(range: readonly [number, number], t: number): number {
  return range[0] + (range[1] - range[0]) * t;
}

function rollKind(odds: PropOdds, roll: number): SceneryKind | null {
  let ceiling = 0;
  for (const [kind, chance] of odds) {
    ceiling += chance;
    if (roll < ceiling) return kind;
  }
  return null;
}

function fitsHeight(kind: SceneryKind, height: number, layout: WorldMapLayout): boolean {
  const minimum = TALL_KINDS.has(kind) ? WORLD_SCENERY_RULES.TREE_MIN_HEIGHT_M : layout.waterLevelM;
  return height > minimum;
}

interface HexContext {
  readonly layout: WorldMapLayout;
  readonly center: PlanarPoint;
  readonly height: number;
  readonly random: HexRandom;
  readonly biomes: BiomeWeights;
}

interface Ownership {
  readonly biome: WorldBiome;
  readonly weight: number;
}

interface PropRoll {
  readonly kind: SceneryKind;
  readonly salt: number;
  readonly spreadM: number;
}

function scatter(hex: HexContext, salt: number, spreadM: number): PlanarPoint {
  return {
    x: hex.center.x + (hex.random(SCENERY_SALTS.JITTER_X + salt) - 0.5) * spreadM * 2,
    z: hex.center.z + (hex.random(SCENERY_SALTS.JITTER_Z + salt) - 0.5) * spreadM * 2,
  };
}

function survivesEcology(
  hex: HexContext,
  roll: PropRoll,
  point: PlanarPoint,
  surfaceY: number,
  owner: Ownership,
): boolean {
  const { layout, biomes } = hex;
  const stand = standFitness({
    kind: roll.kind,
    ownerWeight: owner.weight,
    grove: groveMaskAt(layout, point, BIOME_ECOLOGY[owner.biome].groves),
  });
  if (hex.random(SCENERY_SALTS.FITNESS + roll.salt) >= stand) return false;
  return fitsSubstrate(roll.kind, () =>
    bareShare(splatWeightsAt(layout, point, surfaceY, surfaceGradientAt(layout, point), biomes)),
  );
}

function placementAt(hex: HexContext, roll: PropRoll, owner: Ownership): SceneryPlacement | null {
  const { layout, random } = hex;
  const point = scatter(hex, roll.salt, roll.spreadM);
  if (isInsidePlaza(layout, point)) return null;
  if (sampleTrailWeight(layout, point, hex.biomes) > WORLD_SCENERY_RULES.TRAIL_CLEARANCE) {
    return null;
  }
  const y = sampleSurfaceHeight(layout, point);
  if (!survivesEcology(hex, roll, point, y, owner)) return null;
  const { kind, salt } = roll;
  return {
    kind,
    x: point.x,
    y,
    z: point.z,
    scale: lerp(SCALE_RANGES[kind], random(SCENERY_SALTS.SCALE + salt)),
    yawRad: random(SCENERY_SALTS.YAW + salt) * TAU,
    variant: Math.floor(random(SCENERY_SALTS.VARIANT + salt) * WORLD_SCENERY_RULES.VARIANT_COUNT),
  };
}

function hexRolls(hex: HexContext, ecology: BiomeEcology) {
  const { props: odds, cover: coverOdds, coverRolls, propRolls } = ecology;
  const rolls: (readonly [SceneryKind | null, number, number])[] = [
    [rollKind(odds, hex.random(SCENERY_SALTS.PICK)), 0, WORLD_SCENERY_RULES.JITTER_M],
    ...Array.from({ length: propRolls - 1 }, (_, index) => {
      const salt = SCENERY_SALTS.PROP_STRIDE * (index + 1);
      const kind = rollKind(odds, hex.random(SCENERY_SALTS.PICK + salt));
      return [kind, salt, WORLD_SCENERY_RULES.COVER_SPREAD_M] as const;
    }),
    ...Array.from({ length: coverRolls }, (_, index) => {
      const salt = SCENERY_SALTS.COVER_STRIDE * (index + 1);
      const kind = rollKind(coverOdds, hex.random(SCENERY_SALTS.PICK + salt));
      return [kind, salt, WORLD_SCENERY_RULES.COVER_SPREAD_M] as const;
    }),
  ];
  return rolls.flatMap(([kind, salt, spreadM]): PropRoll[] =>
    kind && fitsHeight(kind, hex.height, hex.layout) ? [{ kind, salt, spreadM }] : [],
  );
}

function hexPlacements(hex: HexContext): SceneryPlacement[] {
  const ecology = sharpenBiomeWeights(hex.biomes);
  const biome = territoryBiome(hex.layout, hex.center, ecology);
  const owner: Ownership = { biome, weight: ecology[biome] };
  return hexRolls(hex, BIOME_ECOLOGY[biome]).flatMap((roll) => {
    const placement = placementAt(hex, roll, owner);
    return placement ? [placement] : [];
  });
}

export function generateChunkScenery(
  layout: WorldMapLayout,
  key: ChunkKey,
): readonly SceneryPlacement[] {
  const seedSalt = Math.round(layout.terrainSeed * 1000);
  return chunkHexes(layout, key).flatMap((index) => {
    const col = wrapIndex(index.col, layout.columns);
    const row = wrapIndex(index.row, layout.rows);
    const random: HexRandom = (salt) => tileHash(col, row, salt + seedSalt);
    const height = hexTerrainHeight(layout, index.col, index.row);
    if (height <= layout.waterLevelM) return [];
    const center = hexCenter(layout.hexRadiusM, index.col, index.row);
    const biomes = sampleBiomeWeights(layout, center);
    return hexPlacements({ layout, center, height, random, biomes });
  });
}
