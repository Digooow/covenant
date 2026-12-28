import type { PlantGroundLook } from './world-plant-ground-tone.plugin';
import { type FoliagePalette, FOLIAGE_PALETTES } from './world-foliage.material';
import natureData from './world-nature-kit.data.json';
import type { TreeFileTier } from './world-scenery-detail.model';
import type { SceneryKind } from './world-scenery.model';

const NATURE_MODELS_DIR = '/assets/game/models/env/nature';
const TREE_MODELS_DIR = '/assets/game/models/env/arvores';
export const PLANT_MODELS_DIR = '/assets/game/models/env/plantas';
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
  /** Arquivos por nível (-ultra, -balanced, -lite, -far), como as árvores, sem o material delas. */
  readonly tiered?: boolean;
  /** Cor que multiplica a textura (o cartaz de longe sai com a mesma cor, ver o atlas). */
  readonly tint?: readonly [number, number, number];
  /** Escala na largura (X e Z): menor que 1 afina folhas e touceira sem mudar a altura. */
  readonly slim?: number;
  /** Cor do chão que a planta baixa toma de longe (ver `world-plant-ground-tone.plugin.ts`). */
  readonly ground?: PlantGroundLook;
}

const GREEN_GROUND: PlantGroundLook = { dry: 0, blend: 0.93 };
const GOLDEN_GROUND: PlantGroundLook = { dry: 0.84, blend: 0.93 };
const FLOWER_GROUND: PlantGroundLook = { dry: 0, blend: 0.45 };

const natureModel = (file: string, heightM: number, foliage?: FoliagePalette): NatureModel => ({
  file,
  heightM,
  foliage,
  dir: NATURE_MODELS_DIR,
  detail: 0,
});

const treeModel = (species: string, heightM: number, albedoGain: number): NatureModel => ({
  file: `env_arvore_${species}`,
  heightM,
  dir: TREE_MODELS_DIR,
  detail: 0,
  painted: true,
  albedoGain,
});

/**
 * Plantas, flores e pedras do Tripo (release arvores-tripo-ai, 23/12): o original de ~1 milhão
 * de triângulos virou -ultra (2 a 5 mil), -balanced (~1/3), -lite (~1/7) e -far (~120), com a
 * textura reassada na malha leve. Cada uma troca de arquivo pelo tamanho na tela, como as árvores.
 */
const tripoPlant = (name: string, heightM: number, bends = true): NatureModel => ({
  file: `env_planta_${name}`,
  heightM,
  dir: PLANT_MODELS_DIR,
  detail: 0,
  tiered: true,
  bends,
  ...(bends ? { ground: GREEN_GROUND } : {}),
});

const tripoFlower = (name: string, heightM: number): NatureModel => ({
  ...tripoPlant(name, heightM),
  ground: FLOWER_GROUND,
});

const TRIPO = {
  margaridas: tripoFlower('campoFlorido-tufo-margaridas', 0.42),
  tulipas: tripoFlower('campoFlorido-tufo-tulipas', 0.45),
  campanulas: tripoFlower('campoFlorido-tufo-campanulas', 0.5),
  lavanda: tripoFlower('campoFlorido-tufo-lavanda', 0.6),
  capim: tripoPlant('campo-tufo-capim', 0.42),
  capimFino: tripoPlant('bosque-tufo-capim-fino', 0.55),
  // Trigo maduro (pedido do Rodrigo, 2026-12-26: "está branco... as folhas são mais fininhas e
  // delicadas e também são bem amarelas"). Era 1,1 m × escala 1,8 a 2,8 (2 a 3 m de altura);
  // trigo de verdade fica entre 0,6 e 1,2 m. Com 0,5 m fica de ~0,9 a 1,4 m.
  capimAlto: {
    ...tripoPlant('capimAlto-tufo-capim-alto', 0.5),
    tint: [1, 0.8, 0.4],
    slim: 0.55,
    ground: GOLDEN_GROUND,
  },
  /** O capim dourado do campo de trigo: o mesmo modelo, em cima de chão dourado. */
  capimDouradoTrigo: { ...tripoPlant('campo-capim-dourado', 0.6), ground: GOLDEN_GROUND },
  frutinhas: tripoPlant('bosque-arbusto-frutinhas', 0.8, false),
  azaleia: tripoPlant('bosque-azaleia', 1.2, false),
  hortensia: tripoPlant('bosque-hortensia', 1.1, false),
  redondoA: tripoPlant('campo-arbusto-redondo-a', 1.1, false),
  redondoB: tripoPlant('campo-arbusto-redondo-b', 0.9, false),
  muda: tripoPlant('floresta-muda', 1.4, false),
  bromelia: tripoPlant('floresta-bromelia', 0.55),
  cogumelos: tripoPlant('floresta-cogumelos', 0.3, false),
  costela: tripoPlant('floresta-costela-de-adao', 0.9),
  folhasLargas: tripoPlant('floresta-folhas-largas', 0.7),
  heliconia: tripoPlant('floresta-heliconia', 1.5),
  samambaiaA: tripoPlant('floresta-samambaia-a', 0.85),
  samambaiaB: tripoPlant('floresta-samambaia-b', 1.1),
  samambaiaAcu: tripoPlant('floresta-samambaia-acu', 4, false),
  rochaMusgo: tripoPlant('floresta-rocha-musgo-b', 1.2, false),
  rochaMusgoA: tripoPlant('floresta-rocha-musgo-a', 1, false),
  troncoCaido: tripoPlant('floresta-tronco-caido', 0.55, false),
  seixos: tripoPlant('floresta-seixos', 0.45, false),
  toco: tripoPlant('floresta-toco-musgo', 0.7, false),
  capimDourado: tripoPlant('campo-capim-dourado', 0.6),
  dentesDeLeao: tripoFlower('campo-dentes-de-leao', 0.3),
  floresAmarelas: tripoFlower('campo-flores-amarelas-vermelhas', 0.45),
  floresAzuis: tripoFlower('campo-flores-azuis-roxas', 0.38),
  trevos: tripoPlant('campo-trevos', 0.1),
  folhasSecas: tripoPlant('chao-folhas-secas', 0.03, false),
  galhosSecos: tripoPlant('chao-galhos-secos', 0.3, false),
  pedrinhas: tripoPlant('chao-pedrinhas', 0.12, false),
  arbustoSeco: tripoPlant('deserto-arbusto-seco', 0.9, false),
  cacto: tripoPlant('deserto-cacto', 1.8, false),
  rochaSeca: tripoPlant('deserto-rocha-seca', 0.7, false),
  rochaCinza: tripoPlant('serra-rocha-cinza', 0.9, false),
  pedrinhasTrilha: tripoPlant('chao-pedrinhas', 0.16, false),
  seixosTrilha: tripoPlant('floresta-seixos', 0.2, false),
  pedraSolta: tripoPlant('serra-rocha-cinza', 0.22, false),
  pedraSeca: tripoPlant('deserto-rocha-seca', 0.18, false),
  juncos: tripoPlant('pantano-juncos', 0.8),
  taboa: tripoPlant('pantano-taboa', 1),
} as const;

type TreeKey = keyof typeof natureData.trees;

const TREES = Object.fromEntries(
  Object.entries(natureData.trees).map(([key, [species, heightM, albedoGain]]) => [
    key,
    treeModel(String(species), Number(heightM), Number(albedoGain ?? 1)),
  ]),
) as Record<TreeKey, NatureModel>;

const weighted = (entries: readonly (readonly [NatureModel, number])[]): NatureModel[] =>
  entries.flatMap(([model, weight]) => Array.from({ length: weight }, () => model));

/**
 * Árvores novas (mudas do Tripo) no meio das adultas, depois delas na lista do sorteio: o
 * cartaz de longe conta as adultas primeiro (`world-horizon-real-trees.model.ts`).
 */
const YOUNG_TREES = natureData.youngTrees.map(
  ([name, heightM, weight]) =>
    [tripoPlant(String(name), Number(heightM), false), Number(weight)] as const,
);

export const FOLIAGE_BY_MATERIAL: readonly (readonly [string, FoliagePalette])[] = [
  ['Leaves_Pine', FOLIAGE_PALETTES.pine],
  ['Leaves_TwistedTree', FOLIAGE_PALETTES.autumn],
  ['Leaves_NormalTree', FOLIAGE_PALETTES.leaf],
  ['Grass', FOLIAGE_PALETTES.grass],
];

const WITHERED_PALETTE: FoliagePalette = FOLIAGE_PALETTES.withered;

const ROCKS = [
  TRIPO.rochaCinza,
  TRIPO.rochaSeca,
  TRIPO.rochaMusgoA,
  TRIPO.rochaMusgo,
  TRIPO.seixos,
  TRIPO.pedrinhas,
];

export const NATURE_KIT_CATALOG: Readonly<Record<SceneryKind, readonly NatureModel[]>> = {
  tree: weighted([
    ...natureData.treeWeights.map(
      ([key, weight]) => [TREES[key as TreeKey], Number(weight)] as const,
    ),
    ...YOUNG_TREES,
  ]),
  pine: [TREES.pinheiro],
  rock: ROCKS,
  boulder: [TRIPO.rochaCinza, TRIPO.rochaSeca, TRIPO.rochaMusgoA, TRIPO.rochaMusgo],
  bush: [
    TRIPO.frutinhas,
    TRIPO.azaleia,
    TRIPO.hortensia,
    TRIPO.redondoA,
    TRIPO.redondoB,
    TRIPO.muda,
  ],
  fern: [
    TRIPO.samambaiaA,
    TRIPO.samambaiaA,
    TRIPO.samambaiaB,
    TRIPO.samambaiaB,
    TRIPO.samambaiaAcu,
    TRIPO.folhasLargas,
    TRIPO.costela,
    TRIPO.bromelia,
    TRIPO.heliconia,
    TRIPO.cogumelos,
    TRIPO.toco,
    TRIPO.troncoCaido,
  ],
  grass: [
    TRIPO.capim,
    TRIPO.capimFino,
    TRIPO.capimDourado,
    TRIPO.trevos,
    TRIPO.dentesDeLeao,
    TRIPO.capim,
  ],
  tallGrass: [TRIPO.capimAlto, TRIPO.capimDouradoTrigo],
  reed: [TRIPO.juncos, TRIPO.taboa],
  deadTree: [natureModel('env_nature_twistedtree-1', 8, WITHERED_PALETTE)],
  flowers: [
    TRIPO.margaridas,
    TRIPO.tulipas,
    TRIPO.campanulas,
    TRIPO.lavanda,
    TRIPO.floresAmarelas,
    TRIPO.floresAzuis,
  ],
  cactus: [TRIPO.cacto, TRIPO.arbustoSeco],
  litter: [TRIPO.folhasSecas, TRIPO.galhosSecos, TRIPO.pedrinhas],
  pebbles: [TRIPO.pedrinhasTrilha, TRIPO.seixosTrilha, TRIPO.pedraSolta, TRIPO.pedraSeca],
};

export function natureModelUrl(model: NatureModel, tier: TreeFileTier): string {
  const suffix = model.painted || model.tiered ? `-${tier}` : '';
  return `${model.dir}/${model.file}${suffix}.glb`;
}

/** Cores de folha de um material do arquivo, ou nada quando ele não é folhagem. */
export function foliagePaletteFor(model: NatureModel, materialName: string): FoliagePalette | null {
  if (materialName.endsWith(TREE_LEAF_SUFFIX)) return model.foliage ?? null;
  const match = FOLIAGE_BY_MATERIAL.find(([prefix]) => materialName.startsWith(prefix));
  if (!match) return null;
  return model.foliage ?? match[1];
}
