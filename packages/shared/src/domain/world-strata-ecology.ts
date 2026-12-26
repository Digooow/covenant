import { type WorldBiome, dominantBiome, sampleBiomeWeights } from './world-biome-field';
import type { SolidCircleObstacle } from './world-collision-rules';
import {
  type FloraSpeciesKey,
  type FloraSpecimen,
  sampleDeterministicFloraSpecimen,
} from './world-flora-scale';
import { type HydrologyGrid, sampleLakeAt, sampleRiverAt } from './world-hydrology';
import type { WorldMapLayout } from './world-map-layout';
import {
  type CanopyShadeSource,
  type ChunkShadeGrid,
  WORLD_POISSON_LAYERS,
  type WorldPoissonLayer,
  buildChunkShadeGrid,
  isExcludedByTrunks,
  sampleChunkLightAt,
  samplePoissonChunkPoints,
} from './world-poisson-tile';

export const WORLD_STRATA_LAYER_ORDER: readonly WorldPoissonLayer[] = [
  'emergente',
  'dossel',
  'subBosque',
  'arbusto',
];

export interface FloraStrataInstance {
  readonly x: number;
  readonly z: number;
  readonly layer: WorldPoissonLayer;
  readonly biome: WorldBiome;
  readonly specimen: FloraSpecimen;
  readonly light: number;
  readonly canopyRadiusM: number;
  readonly shadeStrength: number;
}

export interface FloraStrataRejections {
  readonly shade: number;
  readonly trunk: number;
  readonly water: number;
  readonly biome: number;
}

export interface ChunkFloraStrataInput {
  readonly seed: number;
  readonly originX: number;
  readonly originZ: number;
  readonly sizeM: number;
  readonly layout?: WorldMapLayout;
  readonly biome?: WorldBiome;
  readonly hydrology?: HydrologyGrid;
  readonly isWaterAt?: (x: number, z: number) => boolean;
  readonly globalHeightMultiplier?: number;
  readonly shadeCellM?: number;
  readonly trunkMarginM?: number;
}

export interface ChunkFloraStrataResult {
  readonly instances: readonly FloraStrataInstance[];
  readonly byLayer: Readonly<Record<WorldPoissonLayer, readonly FloraStrataInstance[]>>;
  readonly shadeGrid: ChunkShadeGrid;
  readonly rejected: FloraStrataRejections;
}

interface LayerEcologySpec {
  readonly minLight: number;
  readonly canopyRatio: number;
  readonly shadeStrength: number;
  readonly salt: number;
}

const LAYER_ECOLOGY: Readonly<Record<WorldPoissonLayer, LayerEcologySpec>> = {
  emergente: { minLight: 0.7, canopyRatio: 0.34, shadeStrength: 0.45, salt: 0x11a3_4b71 },
  dossel: { minLight: 0.45, canopyRatio: 0.32, shadeStrength: 0.38, salt: 0x22b4_5c83 },
  subBosque: { minLight: 0.12, canopyRatio: 0.28, shadeStrength: 0.22, salt: 0x33c5_6d95 },
  arbusto: { minLight: 0.05, canopyRatio: 0.2, shadeStrength: 0.1, salt: 0x44d6_7ea7 },
};

const SPECIES_MIN_LIGHT: Readonly<Partial<Record<FloraSpeciesKey, number>>> = {
  gigante: 0.75,
  araucaria: 0.7,
  pinheiro: 0.55,
  'ipe-amarelo': 0.55,
  'ipe-roxo': 0.55,
  acacia: 0.6,
  carvalho: 0.45,
  'bordo-misto': 0.4,
  raizes: 0.35,
  betula: 0.3,
  cerejeira: 0.25,
  salgueiro: 0.2,
  retorcido: 0.15,
  'jovem-fino': 0.12,
  muda: 0.05,
  deadTree: 0.2,
};

type BiomeStrataTuple = readonly [
  biome: WorldBiome,
  densities: readonly [number, number, number, number],
  emergente: readonly FloraSpeciesKey[],
  dossel: readonly FloraSpeciesKey[],
  subBosque: readonly FloraSpeciesKey[],
];

const ARBUSTO_DEFAULT: readonly FloraSpeciesKey[] = ['muda'];

const BIOME_STRATA_TUPLES: readonly BiomeStrataTuple[] = [
  [
    'floresta',
    [0.65, 0.9, 0.85, 0.8],
    ['gigante', 'araucaria'],
    ['carvalho', 'raizes', 'bordo-misto', 'pinheiro'],
    ['betula', 'jovem-fino', 'cerejeira'],
  ],
  [
    'bosque',
    [0.2, 0.65, 0.75, 0.75],
    ['araucaria'],
    ['carvalho', 'bordo-misto', 'ipe-amarelo', 'ipe-roxo'],
    ['betula', 'cerejeira', 'jovem-fino'],
  ],
  ['campo', [0, 0.15, 0.25, 0.4], [], ['ipe-amarelo', 'carvalho'], ['jovem-fino', 'acacia']],
  ['campoFlorido', [0, 0.2, 0.35, 0.6], [], ['ipe-roxo', 'ipe-amarelo'], ['cerejeira', 'betula']],
  ['planicie', [0, 0.1, 0.2, 0.35], [], ['carvalho', 'pinheiro'], ['acacia', 'jovem-fino']],
  ['capimAlto', [0, 0.12, 0.22, 0.55], [], ['ipe-amarelo', 'deadTree'], ['acacia', 'retorcido']],
  [
    'pantano',
    [0.25, 0.55, 0.7, 0.7],
    ['gigante'],
    ['raizes', 'deadTree'],
    ['salgueiro', 'retorcido'],
  ],
  ['pedreira', [0, 0.18, 0.28, 0.3], [], ['pinheiro', 'deadTree'], ['retorcido', 'jovem-fino']],
  ['deserto', [0, 0.05, 0.12, 0.15], [], ['deadTree'], ['acacia', 'retorcido']],
  ['vulcanico', [0, 0.04, 0.08, 0.08], [], ['deadTree'], ['retorcido']],
];

interface BiomeLayerProfile {
  readonly density: number;
  readonly species: readonly FloraSpeciesKey[];
}

const BIOME_STRATA_CATALOG: Readonly<
  Record<WorldBiome, Readonly<Record<WorldPoissonLayer, BiomeLayerProfile>>>
> = Object.fromEntries(
  BIOME_STRATA_TUPLES.map(([biome, densities, emergente, dossel, subBosque]) => [
    biome,
    {
      emergente: { density: densities[0], species: emergente },
      dossel: { density: densities[1], species: dossel },
      subBosque: { density: densities[2], species: subBosque },
      arbusto: { density: densities[3], species: ARBUSTO_DEFAULT },
    },
  ]),
) as Readonly<Record<WorldBiome, Readonly<Record<WorldPoissonLayer, BiomeLayerProfile>>>>;

const UINT32_RANGE = 4_294_967_296;
const MIN_CANOPY_RADIUS_M = 0.6;
const COORD_SCALE = 100;

function pickUnitRoll(seed: number, x: number, z: number, salt: number): number {
  let h =
    (Math.imul(Math.trunc(seed), 374_761_393) ^ Math.imul(Math.trunc(salt), 668_265_263)) >>> 0;
  h = (h ^ Math.imul(Math.trunc(x * COORD_SCALE), 2_147_483_647)) >>> 0;
  h = (h ^ Math.imul(Math.trunc(z * COORD_SCALE), 1_274_126_177)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1_274_126_177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / UINT32_RANGE;
}

function isWaterPoint(input: ChunkFloraStrataInput, x: number, z: number): boolean {
  if (input.hydrology) {
    if (sampleLakeAt(input.hydrology, x, z) !== null) return true;
    if (sampleRiverAt(input.hydrology, x, z) !== null) return true;
  }
  return input.isWaterAt?.(x, z) ?? false;
}

function resolveBiomeAt(input: ChunkFloraStrataInput, x: number, z: number): WorldBiome {
  if (input.layout) return dominantBiome(sampleBiomeWeights(input.layout, { x, z }));
  return input.biome ?? 'floresta';
}

interface LayerContext {
  readonly input: ChunkFloraStrataInput;
  readonly layer: WorldPoissonLayer;
  readonly shadeGrid: ChunkShadeGrid;
  readonly trunks: SolidCircleObstacle[];
  readonly canopies: CanopyShadeSource[];
  readonly rejected: { shade: number; trunk: number; water: number; biome: number };
  readonly marginM: number;
}

function evaluateCandidate(
  ctx: LayerContext,
  point: { readonly x: number; readonly z: number; readonly roll: number },
): FloraStrataInstance | null {
  if (isWaterPoint(ctx.input, point.x, point.z)) {
    ctx.rejected.water += 1;
    return null;
  }
  const biome = resolveBiomeAt(ctx.input, point.x, point.z);
  const profile = BIOME_STRATA_CATALOG[biome][ctx.layer];
  if (profile.species.length === 0 || point.roll >= profile.density) {
    ctx.rejected.biome += 1;
    return null;
  }
  const layerSpec = LAYER_ECOLOGY[ctx.layer];
  const speciesRoll = pickUnitRoll(ctx.input.seed, point.x, point.z, layerSpec.salt);
  const species =
    profile.species[
      Math.min(profile.species.length - 1, Math.floor(speciesRoll * profile.species.length))
    ];
  if (!species) {
    ctx.rejected.biome += 1;
    return null;
  }
  const light = sampleChunkLightAt(ctx.shadeGrid, point.x, point.z);
  const minLight = SPECIES_MIN_LIGHT[species] ?? layerSpec.minLight;
  if (light < minLight) {
    ctx.rejected.shade += 1;
    return null;
  }
  const specimen = sampleDeterministicFloraSpecimen(
    ctx.input.seed,
    point.x,
    point.z,
    species,
    ctx.input.globalHeightMultiplier,
  );
  if (isExcludedByTrunks(point, ctx.trunks, ctx.marginM + specimen.trunkRadiusM)) {
    ctx.rejected.trunk += 1;
    return null;
  }
  const canopyRadiusM = Math.max(MIN_CANOPY_RADIUS_M, specimen.heightM * layerSpec.canopyRatio);
  ctx.trunks.push({ x: point.x, z: point.z, radiusM: specimen.trunkRadiusM });
  ctx.canopies.push({
    x: point.x,
    z: point.z,
    canopyRadiusM,
    shadeStrength: layerSpec.shadeStrength,
  });
  return {
    x: point.x,
    z: point.z,
    layer: ctx.layer,
    biome,
    specimen,
    light,
    canopyRadiusM,
    shadeStrength: layerSpec.shadeStrength,
  };
}

export function generateChunkFloraStrata(input: ChunkFloraStrataInput): ChunkFloraStrataResult {
  const shadeCellM = input.shadeCellM ?? WORLD_POISSON_LAYERS.SHADE_CELL_M;
  const marginM = input.trunkMarginM ?? WORLD_POISSON_LAYERS.TRUNK_EXCLUSION_MARGIN_M;
  const trunks: SolidCircleObstacle[] = [];
  const canopies: CanopyShadeSource[] = [];
  const rejected = { shade: 0, trunk: 0, water: 0, biome: 0 };
  const byLayer: Record<WorldPoissonLayer, FloraStrataInstance[]> = {
    emergente: [],
    dossel: [],
    subBosque: [],
    arbusto: [],
  };
  const instances: FloraStrataInstance[] = [];
  let shadeGrid = buildChunkShadeGrid(input.originX, input.originZ, input.sizeM, [], shadeCellM);

  for (const layer of WORLD_STRATA_LAYER_ORDER) {
    const candidates = samplePoissonChunkPoints({
      seed: input.seed,
      layer,
      originX: input.originX,
      originZ: input.originZ,
      sizeM: input.sizeM,
    });
    const ctx: LayerContext = { input, layer, shadeGrid, trunks, canopies, rejected, marginM };
    for (const point of candidates) {
      const created = evaluateCandidate(ctx, point);
      if (!created) continue;
      byLayer[layer].push(created);
      instances.push(created);
    }
    shadeGrid = buildChunkShadeGrid(
      input.originX,
      input.originZ,
      input.sizeM,
      canopies,
      shadeCellM,
    );
  }
  return { instances, byLayer, shadeGrid, rejected };
}
