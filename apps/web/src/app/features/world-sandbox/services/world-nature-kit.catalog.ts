import type { HardwareTier } from '@covenant/shared';
import { type FoliagePalette, FOLIAGE_PALETTES } from './world-foliage.material';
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
}

const natureModel = (file: string, heightM: number, foliage?: FoliagePalette): NatureModel => ({
  file,
  heightM,
  foliage,
  dir: NATURE_MODELS_DIR,
  detail: 0,
});

const treeModel = (species: string, heightM: number): NatureModel => ({
  file: `env_arvore_${species}`,
  heightM,
  dir: TREE_MODELS_DIR,
  detail: 0,
  painted: true,
});

const TREES = {
  carvalho: treeModel('carvalho', 8.4),
  jovem: treeModel('jovem-fino', 6.4),
  retorcido: treeModel('retorcido', 7.2),
  raizes: treeModel('raizes', 8.6),
  bordo: treeModel('bordo-misto', 7.8),
  ipeAmarelo: treeModel('ipe-amarelo', 7.8),
  ipeRoxo: treeModel('ipe-roxo', 7.6),
  cerejeira: treeModel('cerejeira', 6.8),
  betula: treeModel('betula', 9),
  pinheiro: treeModel('pinheiro', 10.2),
  salgueiro: treeModel('salgueiro', 8.4),
  acacia: treeModel('acacia', 8),
  gigante: treeModel('gigante', 10.4),
} as const;

const weighted = (entries: readonly (readonly [NatureModel, number])[]): NatureModel[] =>
  entries.flatMap(([model, weight]) => Array.from({ length: weight }, () => model));

export const FOLIAGE_BY_MATERIAL: readonly (readonly [string, FoliagePalette])[] = [
  ['Leaves_Pine', FOLIAGE_PALETTES.pine],
  ['Leaves_TwistedTree', FOLIAGE_PALETTES.autumn],
  ['Leaves_NormalTree', FOLIAGE_PALETTES.leaf],
  ['Grass', FOLIAGE_PALETTES.grass],
];

const STRAW_PALETTE: FoliagePalette = { shadow: 0x7a6a2a, mid: 0xc9a94a, light: 0xeed98a };
const REED_PALETTE: FoliagePalette = { shadow: 0x2f4a2a, mid: 0x5a7a3a, light: 0x9fb46a };
const WITHERED_PALETTE: FoliagePalette = { shadow: 0x4a3f33, mid: 0x7a6a55, light: 0xa8977e };
const GRASS_TALL = natureModel('env_nature_grass-common-tall', 0.6);

const ROCKS = [
  natureModel('env_nature_rock-medium-1', 1.1),
  natureModel('env_nature_rock-medium-2', 1.3),
  natureModel('env_nature_rock-medium-3', 0.9),
];

export const NATURE_KIT_CATALOG: Readonly<Record<SceneryKind, readonly NatureModel[]>> = {
  tree: weighted([
    [TREES.carvalho, 4],
    [TREES.jovem, 2],
    [TREES.retorcido, 2],
    [TREES.raizes, 3],
    [TREES.gigante, 2],
    [TREES.betula, 3],
    [TREES.salgueiro, 2],
    [TREES.acacia, 2],
    [TREES.bordo, 1],
    [TREES.ipeAmarelo, 1],
    [TREES.ipeRoxo, 1],
    [TREES.cerejeira, 1],
  ]),
  pine: [TREES.pinheiro],
  rock: ROCKS,
  boulder: ROCKS,
  bush: [
    natureModel('env_nature_bush-common', 1, FOLIAGE_PALETTES.leaf),
    natureModel('env_nature_bush-common-flowers', 1),
  ],
  fern: [natureModel('env_nature_fern-1', 0.8), natureModel('env_nature_mushroom-common', 0.35)],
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
    natureModel('env_nature_flower-3-group', 0.5),
    natureModel('env_nature_flower-4-group', 0.5),
  ],
};

export const NATURE_FADE_RANGES_M: Partial<Record<SceneryKind, readonly [number, number]>> = {
  grass: [64, 92],
  flowers: [64, 92],
  tallGrass: [74, 106],
  reed: [74, 106],
  fern: [78, 110],
  bush: [110, 148],
};

export function natureModelUrl(model: NatureModel, tier: HardwareTier): string {
  const suffix = model.painted ? `-${tier}` : '';
  return `${model.dir}/${model.file}${suffix}.glb`;
}
