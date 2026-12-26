import {
  type PlanarPoint,
  type WorldBiome,
  type WorldMapLayout,
  worldPeriod,
} from '@covenant/shared';
import { tileHash } from './world-hex-chunk.model';
import natureData from './world-nature-kit.data.json';
import speciesData from './world-tree-species.data.json';

/**
 * Espécies de árvore (pedido do Rodrigo, 2026-12-26: "crie uma estrutura para definir as
 * árvores e onde elas pertencem... o tamanho e a densidade... para não ter uma arvorezinha de
 * 2 metros do lado de uma de 50"). Cada espécie diz o modelo, o clima, os biomas (com peso), a
 * raridade, o porte, a faixa de altura e a densidade. A floresta é feita de grupos (manchas de
 * ~120 m): cada grupo tem uma espécie dominante, uma companheira do mesmo clima e porte
 * parecido, e de vez em quando uma rara; a altura do grupo é parecida entre as árvores.
 */
export type TreeRarity = keyof typeof speciesData.rarityWeights;
export type TreeSize = keyof typeof speciesData.sizeClasses;
export type TreeDensity = keyof typeof speciesData.densityRoom;
type TreeModelKey = keyof typeof natureData.trees;

export interface TreeSpecies {
  readonly key: string;
  readonly name: string;
  readonly model: TreeModelKey;
  readonly kind: 'tree' | 'pine';
  readonly climate: string;
  readonly size: TreeSize;
  readonly heightM: readonly [number, number];
  readonly rarity: TreeRarity;
  readonly density: TreeDensity;
  readonly biomes: Readonly<Partial<Record<WorldBiome, number>>>;
}

const RARITY_ORDER: readonly TreeRarity[] = ['comum', 'incomum', 'raro', 'epico', 'lendario'];
const SIZE_ORDER: readonly TreeSize[] = ['pequena', 'media', 'grande', 'gigante'];
const STAND = speciesData.stand;

function isKeyOf<T extends object>(record: T, key: string): key is Extract<keyof T, string> {
  return Object.hasOwn(record, key);
}

function toSpecies(raw: (typeof speciesData.species)[number]): TreeSpecies {
  const { model, kind, size, rarity, density } = raw;
  if (!isKeyOf(natureData.trees, model)) throw new Error(`Modelo de árvore sem dados: ${model}`);
  if (!isKeyOf(speciesData.sizeClasses, size)) throw new Error(`Porte desconhecido: ${size}`);
  if (!isKeyOf(speciesData.rarityWeights, rarity)) throw new Error(`Raridade: ${rarity}`);
  if (!isKeyOf(speciesData.densityRoom, density)) throw new Error(`Densidade: ${density}`);
  return {
    ...raw,
    model,
    kind: kind === 'pine' ? 'pine' : 'tree',
    size,
    rarity,
    density,
    heightM: [raw.heightM[0] ?? 1, raw.heightM[1] ?? 1],
  };
}

export const TREE_SPECIES: readonly TreeSpecies[] = speciesData.species.map((raw) =>
  toSpecies(raw),
);

/** Modelos da lista `tree` do kit, na ordem do sorteio (`variant % tamanho`). */
export const TREE_MODEL_KEYS: readonly TreeModelKey[] = natureData.treeWeights.flatMap(
  ([key, weight]) => Array.from({ length: Number(weight) }, () => String(key) as TreeModelKey),
);

const SPECIES_BY_MODEL = new Map(TREE_SPECIES.map((species) => [species.model, species]));

export function modelHeightM(model: TreeModelKey): number {
  return Number(natureData.trees[model][1]);
}

/** Espécie de uma árvore já posta (pelo tipo e pelo modelo sorteado). */
export function speciesOfPlacement(kind: string, variant: number): TreeSpecies | undefined {
  if (kind === 'pine') return SPECIES_BY_MODEL.get('pinheiro');
  if (kind !== 'tree') return undefined;
  const model = TREE_MODEL_KEYS[variant % TREE_MODEL_KEYS.length];
  return model ? SPECIES_BY_MODEL.get(model) : undefined;
}

export function densityRoom(species: TreeSpecies | undefined): number {
  return species ? speciesData.densityRoom[species.density] : 1;
}

function rarityWeight(species: TreeSpecies): number {
  return speciesData.rarityWeights[species.rarity];
}

function weightedPick(pool: readonly TreeSpecies[], biome: WorldBiome, roll: number) {
  const weights = pool.map((species) => (species.biomes[biome] ?? 0) * rarityWeight(species));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) return null;
  let ceiling = 0;
  for (const [index, species] of pool.entries()) {
    ceiling += (weights[index] ?? 0) / total;
    if (roll < ceiling) return species;
  }
  return pool.at(-1) ?? null;
}

const isCommon = (species: TreeSpecies) => RARITY_ORDER.indexOf(species.rarity) <= 1;
const sizeIndex = (species: TreeSpecies) => SIZE_ORDER.indexOf(species.size);

export interface TreeStand {
  readonly dominant: TreeSpecies;
  readonly companion: TreeSpecies | null;
  readonly emergent: TreeSpecies | null;
  /** 0 a 1: idade do grupo (quanto da faixa de altura as árvores dele já cresceram). */
  readonly age: number;
}

interface StandCell {
  readonly cx: number;
  readonly cz: number;
}

interface StandGrid {
  readonly sizeX: number;
  readonly sizeZ: number;
  readonly countX: number;
  readonly countZ: number;
}

/** Grade das manchas com um número inteiro de células na volta do mundo (repete após a volta). */
function standGrid(layout: WorldMapLayout): StandGrid {
  const period = worldPeriod(layout);
  const countX = Math.max(1, Math.round(period.x / STAND.cellM));
  const countZ = Math.max(1, Math.round(period.z / STAND.cellM));
  return { sizeX: period.x / countX, sizeZ: period.z / countZ, countX, countZ };
}

const wrap = (value: number, count: number) => ((value % count) + count) % count;

/** Mancha (Voronoi de centros sorteados numa grade): os grupos não saem quadrados. */
function standCellAt(point: PlanarPoint, seed: number, grid: StandGrid): StandCell {
  const baseX = Math.floor(point.x / grid.sizeX);
  const baseZ = Math.floor(point.z / grid.sizeZ);
  let best: StandCell = { cx: wrap(baseX, grid.countX), cz: wrap(baseZ, grid.countZ) };
  let bestGap = Number.POSITIVE_INFINITY;
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const cx = wrap(baseX + dx, grid.countX);
      const cz = wrap(baseZ + dz, grid.countZ);
      const jitterX = (tileHash(cx, cz, seed + 1) - 0.5) * STAND.jitter;
      const jitterZ = (tileHash(cx, cz, seed + 2) - 0.5) * STAND.jitter;
      const gap = Math.hypot(
        (baseX + dx + 0.5 + jitterX) * grid.sizeX - point.x,
        (baseZ + dz + 0.5 + jitterZ) * grid.sizeZ - point.z,
      );
      if (gap < bestGap) {
        bestGap = gap;
        best = { cx, cz };
      }
    }
  }
  return best;
}

const STAND_CACHE = new Map<string, TreeStand | null>();
const STAND_CACHE_LIMIT = 4096;

/** Grupo de árvores do lugar, no bioma dono dele (o mesmo em qualquer pedaço que o leia). */
export function treeStandAt(
  layout: WorldMapLayout,
  point: PlanarPoint,
  biome: WorldBiome,
): TreeStand | null {
  const seed = STAND.salt + Math.round(layout.terrainSeed * 1000);
  const { cx, cz } = standCellAt(point, seed, standGrid(layout));
  const id = `${seed}:${cx}:${cz}:${biome}`;
  const cached = STAND_CACHE.get(id);
  if (cached !== undefined) return cached;
  const stand = composeStand(cx, cz, seed, biome);
  if (STAND_CACHE.size >= STAND_CACHE_LIMIT) STAND_CACHE.clear();
  STAND_CACHE.set(id, stand);
  return stand;
}

function composeStand(cx: number, cz: number, seed: number, biome: WorldBiome): TreeStand | null {
  const roll = (salt: number) => tileHash(cx, cz, seed + salt);
  const native = TREE_SPECIES.filter((species) => (species.biomes[biome] ?? 0) > 0);
  const dominant = weightedPick(
    native.filter((species) => isCommon(species)),
    biome,
    roll(3),
  );
  if (!dominant) return null;
  const companions = native.filter(
    (species) =>
      species !== dominant &&
      isCommon(species) &&
      species.climate === dominant.climate &&
      Math.abs(sizeIndex(species) - sizeIndex(dominant)) <= 1,
  );
  return {
    dominant,
    companion: weightedPick(companions, biome, roll(4)),
    emergent: weightedPick(
      native.filter((species) => !isCommon(species)),
      biome,
      roll(5),
    ),
    age: roll(6),
  };
}

export interface TreeChoice {
  readonly species: TreeSpecies;
  readonly heightM: number;
}

/** Árvore do grupo: dominante quase sempre, às vezes a companheira, raramente a rara. */
export function chooseStandTree(stand: TreeStand, pickRoll: number, sizeRoll: number): TreeChoice {
  const companionCeiling = STAND.dominantShare + STAND.companionShare;
  const guest = pickRoll < companionCeiling ? stand.companion : stand.emergent;
  const species = pickRoll < STAND.dominantShare ? stand.dominant : (guest ?? stand.dominant);
  const grown = Math.min(1, Math.max(0, stand.age + (sizeRoll - 0.5) * 2 * STAND.heightSpread));
  const [low, high] = species.heightM;
  return { species, heightM: low + (high - low) * grown };
}

/** `variant` que cai no modelo da espécie (`variant % lista`), com sorte para o resto do sorteio. */
export function variantForModel(model: TreeModelKey, roll: number, variantCount: number): number {
  const slots = TREE_MODEL_KEYS.length;
  const index = Math.max(0, TREE_MODEL_KEYS.indexOf(model));
  return index + slots * Math.floor(roll * Math.floor(variantCount / slots));
}

/** Tipo, escala e modelo da árvore do lugar; `rolls` = sorteios da espécie, da altura e do modelo. */
export function standTreeAt(
  layout: WorldMapLayout,
  point: PlanarPoint,
  biome: WorldBiome,
  rolls: readonly number[],
  variantCount: number,
): { kind: 'tree' | 'pine'; scale: number; variant: number } | null {
  const stand = treeStandAt(layout, point, biome);
  if (!stand) return null;
  const [pickRoll = 0, sizeRoll = 0, variantRoll = 0] = rolls;
  const { species, heightM } = chooseStandTree(stand, pickRoll, sizeRoll);
  return {
    kind: species.kind,
    scale: heightM / modelHeightM(species.model),
    variant: variantForModel(species.model, variantRoll, variantCount),
  };
}
