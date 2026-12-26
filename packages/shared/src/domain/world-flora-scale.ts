import { WORLD_COLLISION, trunkColliderRadiusM } from './world-collision-rules';
import { latticeValue } from './world-periodic-noise';

export type FloraStage = 'muda' | 'jovem' | 'adulta' | 'velha';
export type FloraLayer = 'arbusto' | 'sub-bosque' | 'dossel' | 'emergente';

export const WORLD_FLORA_SCALE = {
  GLOBAL_HEIGHT_MULTIPLIER: 1,
  GLOBAL_HEIGHT_MULTIPLIER_MIN: 0.7,
  GLOBAL_HEIGHT_MULTIPLIER_MAX: 1.1,
  STAGE_MULTIPLIERS: {
    muda: 0.08,
    jovem: 0.35,
    adulta: 1,
    velha: 1.12,
  },
  MIN_COLLISION_HEIGHT_M: WORLD_COLLISION.MIN_TREE_COLLIDE_HEIGHT_M,
  MIN_TRUNK_RADIUS_M: WORLD_COLLISION.MIN_TRUNK_RADIUS_M,
  SLOPE_SINK_M: 0.3,
  CANOPY_TREES_PER_HA_TARGET: 250,
  CANOPY_TREES_PER_HA_RANGE: { min: 150, max: 350 },
} as const;

const STAGE_THRESHOLDS = {
  MUDA_MAX: 0.12,
  JOVEM_MAX: 0.35,
  ADULTA_MAX: 0.85,
} as const;

const FLORA_HASH = {
  COORD_QUANTIZATION: 1000,
  FNV_OFFSET: 2_166_136_261,
  FNV_PRIME: 16_777_619,
  SEED_MIX: 0x9e3779b1,
  STAGE_SALT: 0x51a7e11d,
  HEIGHT_SALT: 0x71b3c905,
} as const;

const FLORA_SPECIES_TUPLES = [
  ['carvalho', 20, 30, 0.045, 'dossel'],
  ['raizes', 22, 32, 0.048, 'dossel'],
  ['bordo-misto', 18, 28, 0.04, 'dossel'],
  ['betula', 10, 18, 0.025, 'sub-bosque'],
  ['pinheiro', 18, 30, 0.03, 'dossel'],
  ['salgueiro', 8, 15, 0.032, 'sub-bosque'],
  ['ipe-amarelo', 12, 22, 0.035, 'dossel'],
  ['ipe-roxo', 12, 22, 0.035, 'dossel'],
  ['cerejeira', 6, 12, 0.028, 'sub-bosque'],
  ['acacia', 6, 14, 0.032, 'sub-bosque'],
  ['retorcido', 3, 8, 0.038, 'sub-bosque'],
  ['jovem-fino', 4, 10, 0.022, 'sub-bosque'],
  ['muda', 0.5, 3, 0.02, 'arbusto'],
  ['gigante', 32, 45, 0.045, 'emergente'],
  ['araucaria', 20, 35, 0.035, 'emergente'],
  ['deadTree', 6, 20, 0.035, 'dossel'],
] as const;

export type FloraSpeciesKey = (typeof FLORA_SPECIES_TUPLES)[number][0];

export interface FloraSpeciesScaleSpec {
  readonly species: FloraSpeciesKey;
  readonly minHeightM: number;
  readonly maxHeightM: number;
  readonly kDap: number;
  readonly layer: FloraLayer;
}

export interface FloraSpecimen {
  readonly species: FloraSpeciesKey;
  readonly stage: FloraStage;
  readonly heightM: number;
  readonly dapM: number;
  readonly trunkRadiusM: number;
  readonly unitRoll: number;
}

export const WORLD_FLORA_SPECIES_KEYS: readonly FloraSpeciesKey[] = FLORA_SPECIES_TUPLES.map(
  ([species]) => species,
);

export const WORLD_FLORA_SPECIES_CATALOG: Readonly<Record<FloraSpeciesKey, FloraSpeciesScaleSpec>> =
  Object.fromEntries(
    FLORA_SPECIES_TUPLES.map(([species, minHeightM, maxHeightM, kDap, layer]) => [
      species,
      { species, minHeightM, maxHeightM, kDap, layer },
    ]),
  ) as Readonly<Record<FloraSpeciesKey, FloraSpeciesScaleSpec>>;

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function clampGlobalMultiplier(multiplier: number): number {
  if (!Number.isFinite(multiplier)) return WORLD_FLORA_SCALE.GLOBAL_HEIGHT_MULTIPLIER;
  return Math.min(
    WORLD_FLORA_SCALE.GLOBAL_HEIGHT_MULTIPLIER_MAX,
    Math.max(WORLD_FLORA_SCALE.GLOBAL_HEIGHT_MULTIPLIER_MIN, multiplier),
  );
}

function quantizeCoordinate(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.trunc(value * FLORA_HASH.COORD_QUANTIZATION);
}

function hashSeedAndSpecies(seed: number, species: FloraSpeciesKey): number {
  let hash = FLORA_HASH.FNV_OFFSET;
  const safeSeed = Number.isFinite(seed) ? Math.trunc(seed) : 0;
  hash = Math.imul(hash ^ Math.imul(safeSeed, FLORA_HASH.SEED_MIX), FLORA_HASH.FNV_PRIME) >>> 0;
  for (let i = 0; i < species.length; i += 1) {
    hash = Math.imul(hash ^ (species.codePointAt(i) ?? 0), FLORA_HASH.FNV_PRIME) >>> 0;
  }
  return hash;
}

export function resolveFloraStageFromRoll(roll: number): FloraStage {
  const safeRoll = clampUnit(roll);
  if (safeRoll < STAGE_THRESHOLDS.MUDA_MAX) return 'muda';
  if (safeRoll < STAGE_THRESHOLDS.JOVEM_MAX) return 'jovem';
  if (safeRoll < STAGE_THRESHOLDS.ADULTA_MAX) return 'adulta';
  return 'velha';
}

export function computeFloraHeightM(
  species: FloraSpeciesKey,
  stage: FloraStage,
  unitRoll: number,
  globalMultiplier: number = WORLD_FLORA_SCALE.GLOBAL_HEIGHT_MULTIPLIER,
): number {
  const spec = WORLD_FLORA_SPECIES_CATALOG[species];
  const clampedRoll = clampUnit(unitRoll);
  const clampedMultiplier = clampGlobalMultiplier(globalMultiplier);
  const baseHeightM = spec.minHeightM + clampedRoll * (spec.maxHeightM - spec.minHeightM);
  return baseHeightM * WORLD_FLORA_SCALE.STAGE_MULTIPLIERS[stage] * clampedMultiplier;
}

export function computeFloraDapM(species: FloraSpeciesKey, heightM: number): number {
  const spec = WORLD_FLORA_SPECIES_CATALOG[species];
  const safeHeight = Number.isFinite(heightM) && heightM > 0 ? heightM : 0;
  return spec.kDap * safeHeight;
}

export function computeFloraTrunkRadiusM(species: FloraSpeciesKey, heightM: number): number {
  return trunkColliderRadiusM(computeFloraDapM(species, heightM), heightM);
}

export function sampleDeterministicFloraSpecimen(
  seed: number,
  x: number,
  z: number,
  species: FloraSpeciesKey,
  globalMultiplier: number = WORLD_FLORA_SCALE.GLOBAL_HEIGHT_MULTIPLIER,
): FloraSpecimen {
  const baseHash = hashSeedAndSpecies(seed, species);
  const ix = quantizeCoordinate(x);
  const iz = quantizeCoordinate(z);
  const stageRoll = latticeValue(ix, iz, (baseHash ^ FLORA_HASH.STAGE_SALT) >>> 0);
  const unitRoll = latticeValue(ix, iz, (baseHash ^ FLORA_HASH.HEIGHT_SALT) >>> 0);
  const stage = resolveFloraStageFromRoll(stageRoll);
  const heightM = computeFloraHeightM(species, stage, unitRoll, globalMultiplier);
  const dapM = computeFloraDapM(species, heightM);
  const trunkRadiusM = trunkColliderRadiusM(dapM, heightM);
  return { species, stage, heightM, dapM, trunkRadiusM, unitRoll };
}
