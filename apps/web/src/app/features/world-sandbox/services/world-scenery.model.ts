import {
  type BiomeWeights,
  type HexIndex,
  type PlanarPoint,
  type WorldBiome,
  type WorldMapLayout,
  hexCenter,
  hexTerrainHeight,
  isInsidePlaza,
  sampleBiomeWeights,
  sampleSurfaceHeight,
  sampleTrailWeight,
  worldSpawnPosition,
  wrapIndex,
} from '@covenant/shared';
import {
  bareFloorDecides,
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
  SCENERY_KINDS,
  type SceneryKind,
} from './world-biome-catalog.model';
import { toNum2, toUnionKeyed } from './world-data-tuple.util';
import { type ChunkKey, chunkHexes, tileHash } from './world-hex-chunk.model';
import { ROOTED_KINDS, rootedHeight } from './world-scenery-rooting.model';
import { CANOPY_KINDS } from './world-tree-canopy.model';
import { chunkCanopy } from './world-tree-canopy-chunk.model';
import { standTreeAt } from './world-tree-species.model';
import {
  bareFloorFromHeight,
  splatWeightsAt,
  surfaceGradientAt,
} from './world-terrain-surface.model';
import rulesData from './world-scenery-rules.data.json';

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
  /** Vagas do sorteio de modelo; 1.200 deixa uma árvore gigante ser rara (doc 36 §6). */
  VARIANT_COUNT: 1200,
} as const;

const RAW_SCALE_RANGES: Readonly<Record<string, readonly number[]>> = rulesData.scaleRanges;
const SCALE_RANGES: Readonly<Record<SceneryKind, readonly [number, number]>> = toUnionKeyed(
  SCENERY_KINDS,
  (kind) => toNum2(RAW_SCALE_RANGES[kind] ?? [1, 1]),
);

const TALL_KINDS: ReadonlySet<SceneryKind> = new Set(['tree', 'pine']);
const ALL_KINDS: ReadonlySet<SceneryKind> = new Set(SCENERY_KINDS);

/** Pedras soltas do chão: vão na trilha e no chão nu de qualquer bioma, como modelos 3D. */
const GROUND_STONES = rulesData.groundStones;

const SCENERY_SALTS = rulesData.salts;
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

/**
 * O chão do ponto aceita esse tipo (fora da praça, longe da trilha, solo certo)?
 * O cartaz do horizonte usa a mesma regra da planta de verdade, para não pôr
 * árvore na rocha de longe que some quando o herói chega perto.
 */
export function groundFitsKind(
  layout: WorldMapLayout,
  point: PlanarPoint,
  kind: SceneryKind,
  biomes: BiomeWeights,
): boolean {
  if (isInsidePlaza(layout, point)) return false;
  const y = sampleSurfaceHeight(layout, point);
  const floor = bareFloorFromHeight(y, biomes);
  const decided = bareFloorDecides(floor);
  if (decided && !fitsSubstrate(kind, () => floor)) return false;
  const trail = sampleTrailWeight(layout, point, biomes);
  if (trail > WORLD_SCENERY_RULES.TRAIL_CLEARANCE) return false;
  if (decided) return true;
  return fitsSubstrate(kind, () =>
    bareShare(splatWeightsAt(layout, point, y, surfaceGradientAt(layout, point), biomes, trail)),
  );
}

/** A trilha afasta plantas e pedras grandes; as pedrinhas soltas ficam nela e no chão nu. */
function clearsTrail(hex: HexContext, roll: PropRoll, point: PlanarPoint, owner: Ownership) {
  const trail = sampleTrailWeight(hex.layout, point, hex.biomes);
  if (roll.kind !== 'pebbles') return trail <= WORLD_SCENERY_RULES.TRAIL_CLEARANCE;
  if (trail >= GROUND_STONES.trailMin) return true;
  const firstRoll = roll.salt === GROUND_STONES.salt;
  const bareBiome = BIOME_ECOLOGY[owner.biome].bareGround !== null;
  return firstRoll && bareBiome && hex.random(roll.salt + 1) < GROUND_STONES.bareChance;
}

function insideSpawnVista(layout: WorldMapLayout, point: PlanarPoint): boolean {
  const spawn = worldSpawnPosition(layout);
  const dx = point.x - spawn.x;
  const dz = point.z - spawn.z;
  return dz > 0 && dz < 42 && Math.abs(dx) < 12;
}

function placementAt(hex: HexContext, roll: PropRoll, owner: Ownership): SceneryPlacement | null {
  const { layout, random } = hex;
  const point = scatter(hex, roll.salt, roll.spreadM);
  if (isInsidePlaza(layout, point)) return null;
  if (TALL_KINDS.has(roll.kind) && insideSpawnVista(layout, point)) return null;
  if (!clearsTrail(hex, roll, point, owner)) return null;
  const groundY = sampleSurfaceHeight(layout, point);
  if (!survivesEcology(hex, roll, point, groundY, owner)) return null;
  const look = TALL_KINDS.has(roll.kind)
    ? standTreeLook(hex, roll, point, owner)
    : plainLook(hex, roll);
  if (!look) return null;
  const rooted = ROOTED_KINDS.has(look.kind);
  return {
    ...look,
    x: point.x,
    y: rooted ? rootedHeight(layout, point, groundY, look.scale) : groundY,
    z: point.z,
    yawRad: random(SCENERY_SALTS.YAW + roll.salt) * TAU,
  };
}

interface PlacementLook {
  readonly kind: SceneryKind;
  readonly scale: number;
  readonly variant: number;
}

function plainLook(hex: HexContext, roll: PropRoll): PlacementLook {
  const { kind, salt } = roll;
  return {
    kind,
    scale: lerp(SCALE_RANGES[kind], hex.random(SCENERY_SALTS.SCALE + salt)),
    variant: Math.floor(
      hex.random(SCENERY_SALTS.VARIANT + salt) * WORLD_SCENERY_RULES.VARIANT_COUNT,
    ),
  };
}

/** Árvore e pinheiro saem do grupo de espécies do lugar (`world-tree-species.model.ts`). */
function standTreeLook(hex: HexContext, roll: PropRoll, point: PlanarPoint, owner: Ownership) {
  const rolls = [SCENERY_SALTS.SPECIES, SCENERY_SALTS.SCALE, SCENERY_SALTS.VARIANT].map((salt) =>
    hex.random(salt + roll.salt),
  );
  return standTreeAt(hex.layout, point, owner.biome, rolls, WORLD_SCENERY_RULES.VARIANT_COUNT);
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
    ...Array.from({ length: GROUND_STONES.rolls }, (_, index) => {
      const salt = GROUND_STONES.salt * (index + 1);
      return ['pebbles' as const, salt, WORLD_SCENERY_RULES.COVER_SPREAD_M] as const;
    }),
  ];
  return rolls.flatMap(([kind, salt, spreadM]): PropRoll[] =>
    kind && fitsHeight(kind, hex.height, hex.layout) ? [{ kind, salt, spreadM }] : [],
  );
}

function hexPlacements(hex: HexContext, kinds: ReadonlySet<SceneryKind>): SceneryPlacement[] {
  const ecology = sharpenBiomeWeights(hex.biomes);
  const biome = territoryBiome(hex.layout, hex.center, ecology);
  const owner: Ownership = { biome, weight: ecology[biome] };
  return hexRolls(hex, BIOME_ECOLOGY[biome]).flatMap((roll) => {
    if (!kinds.has(roll.kind)) return [];
    const placement = placementAt(hex, roll, owner);
    return placement ? [placement] : [];
  });
}

function hexScenery(
  layout: WorldMapLayout,
  index: HexIndex,
  kinds: ReadonlySet<SceneryKind>,
): SceneryPlacement[] {
  const col = wrapIndex(index.col, layout.columns);
  const row = wrapIndex(index.row, layout.rows);
  const seedSalt = Math.round(layout.terrainSeed * 1000);
  const random: HexRandom = (salt) => tileHash(col, row, salt + seedSalt);
  const height = hexTerrainHeight(layout, index.col, index.row);
  if (height <= layout.waterLevelM) return [];
  const center = hexCenter(layout.hexRadiusM, index.col, index.row);
  const biomes = sampleBiomeWeights(layout, center);
  return hexPlacements({ layout, center, height, random, biomes }, kinds);
}

/**
 * Plantas e pedras do pedaço. Com `kinds`, só esses tipos, nos mesmos lugares
 * (o cartaz do horizonte usa isso para ficar onde a árvore de verdade vai estar).
 */
export function generateChunkScenery(
  layout: WorldMapLayout,
  key: ChunkKey,
  kinds?: ReadonlySet<SceneryKind>,
): readonly SceneryPlacement[] {
  const wanted = kinds ?? ALL_KINDS;
  const ground = new Set([...wanted].filter((kind) => !CANOPY_KINDS.has(kind)));
  const placements =
    ground.size > 0
      ? chunkHexes(layout, key).flatMap((index) => hexScenery(layout, index, ground))
      : [];
  if (![...wanted].some((kind) => CANOPY_KINDS.has(kind))) return placements;
  for (const tree of chunkCanopy(layout, key, hexScenery)) {
    if (wanted.has(tree.kind)) placements.push(tree);
  }
  return placements;
}
