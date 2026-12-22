import { type FoliagePalette, FOLIAGE_PALETTES } from './world-foliage.material';
import natureData from './world-nature-kit.data.json';
import type { TreeFileTier } from './world-scenery-detail.model';
import type { SceneryKind } from './world-scenery.model';

const NATURE_MODELS_DIR = '/assets/game/models/env/nature';
const TREE_MODELS_DIR = '/assets/game/models/env/arvores';
export const TREE_LEAF_SUFFIX = '_folhas';

export interface NatureModel {
  readonly file: string;
  readonly heightM: number;
  readonly foliage?: FoliagePalette;
  readonly dir: string;
  readonly detail: number;
  readonly painted?: boolean;
  /** Ganho de brilho da textura do Tripo, para as árvores escuras ficarem no tom das outras. */
  readonly albedoGain?: number;
  /** Planta baixa que se afasta quando o herói passa (flores, samambaia). */
  readonly bends?: boolean;
}

const natureModel = (file: string, heightM: number, foliage?: FoliagePalette): NatureModel => ({
  file,
  heightM,
  foliage,
  dir: NATURE_MODELS_DIR,
  detail: 0,
});

const plantModel = (file: string, heightM: number): NatureModel => ({
  ...natureModel(file, heightM),
  bends: true,
});

const treeModel = (species: string, heightM: number, albedoGain: number): NatureModel => ({
  file: `env_arvore_${species}`,
  heightM,
  dir: TREE_MODELS_DIR,
  detail: 0,
  painted: true,
  albedoGain,
});

type TreeKey = keyof typeof natureData.trees;

const TREES = Object.fromEntries(
  Object.entries(natureData.trees).map(([key, [species, heightM, albedoGain]]) => [
    key,
    treeModel(String(species), Number(heightM), Number(albedoGain ?? 1)),
  ]),
) as Record<TreeKey, NatureModel>;

const weighted = (entries: readonly (readonly [NatureModel, number])[]): NatureModel[] =>
  entries.flatMap(([model, weight]) => Array.from({ length: weight }, () => model));

export const FOLIAGE_BY_MATERIAL: readonly (readonly [string, FoliagePalette])[] = [
  ['Leaves_Pine', FOLIAGE_PALETTES.pine],
  ['Leaves_TwistedTree', FOLIAGE_PALETTES.autumn],
  ['Leaves_NormalTree', FOLIAGE_PALETTES.leaf],
  ['Grass', FOLIAGE_PALETTES.grass],
];

const STRAW_PALETTE: FoliagePalette = FOLIAGE_PALETTES.straw;
const REED_PALETTE: FoliagePalette = FOLIAGE_PALETTES.reed;
const WITHERED_PALETTE: FoliagePalette = FOLIAGE_PALETTES.withered;
const GRASS_TALL = natureModel('env_nature_grass-common-tall', 0.6);

const ROCKS = [
  natureModel('env_nature_rock-medium-1', 1.1),
  natureModel('env_nature_rock-medium-2', 1.3),
  natureModel('env_nature_rock-medium-3', 0.9),
];

export const NATURE_KIT_CATALOG: Readonly<Record<SceneryKind, readonly NatureModel[]>> = {
  tree: weighted(
    natureData.treeWeights.map(([key, weight]) => [TREES[key as TreeKey], Number(weight)]),
  ),
  pine: [TREES.pinheiro],
  rock: ROCKS,
  boulder: ROCKS,
  bush: [
    natureModel('env_nature_bush-common', 1, FOLIAGE_PALETTES.leaf),
    natureModel('env_nature_bush-common-flowers', 1),
  ],
  fern: [plantModel('env_nature_fern-1', 0.8), natureModel('env_nature_mushroom-common', 0.35)],
  grass: [GRASS_TALL, natureModel('env_nature_grass-wispy-tall', 0.6)],
  tallGrass: [
    natureModel('env_nature_grass-common-tall', 0.6, STRAW_PALETTE),
    natureModel('env_nature_grass-wispy-tall', 0.6, STRAW_PALETTE),
  ],
  reed: [
    natureModel('env_nature_grass-wispy-tall', 0.6, REED_PALETTE),
    natureModel('env_nature_grass-common-tall', 0.6, REED_PALETTE),
  ],
  deadTree: [natureModel('env_nature_twistedtree-1', 4.4, WITHERED_PALETTE)],
  flowers: [
    plantModel('env_nature_flower-3-group', 0.5),
    plantModel('env_nature_flower-4-group', 0.5),
  ],
};

export function natureModelUrl(model: NatureModel, tier: TreeFileTier): string {
  const suffix = model.painted ? `-${tier}` : '';
  return `${model.dir}/${model.file}${suffix}.glb`;
}
