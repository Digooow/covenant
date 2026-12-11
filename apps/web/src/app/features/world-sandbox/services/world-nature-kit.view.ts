import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { Material } from '@babylonjs/core/Materials/material';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/loaders/glTF';
import {
  color3FromHexInt,
  ensureSelfHostedDraco,
} from '../../../core/engine-ports/babylon-stage.util';
import {
  type FoliagePalette,
  FOLIAGE_PALETTES,
  createFoliageMaterial,
} from './world-foliage.material';
import { SCENERY_KINDS, type SceneryKind } from './world-scenery.model';

const NATURE_MODELS_DIR = '/assets/game/models/env/nature';
const TREE_MODELS_DIR = '/assets/game/models/env/arvores';
const TREE_LEAF_SUFFIX = '_folhas';
const TREE_LEAF_DETAIL = 0.6;

interface NatureModel {
  readonly file: string;
  readonly heightM: number;
  readonly foliage?: FoliagePalette;
  readonly dir: string;
  readonly detail: number;
}

const natureModel = (file: string, heightM: number, foliage?: FoliagePalette): NatureModel => ({
  file,
  heightM,
  foliage,
  dir: NATURE_MODELS_DIR,
  detail: 0,
});

const treeModel = (
  species: string,
  heightM: number,
  [shadow, mid, light]: readonly [number, number, number],
): NatureModel => ({
  file: `env_arvore_${species}`,
  heightM,
  foliage: { shadow, mid, light },
  dir: TREE_MODELS_DIR,
  detail: TREE_LEAF_DETAIL,
});

const TREES = {
  carvalho: treeModel('carvalho', 7, [0x2c5c1e, 0x568c2e, 0xa0c452]),
  bordo: treeModel('bordo', 6, [0x781a16, 0xba3422, 0xec7840]),
  betula: treeModel('betula', 8.5, [0x6c781e, 0xb0ac34, 0xecde6e]),
  ipe: treeModel('ipe', 5, [0x965c18, 0xe29c28, 0xfad660]),
  muda: treeModel('muda', 3, [0x346822, 0x649c34, 0xb0d260]),
  pinheiro: treeModel('pinheiro', 9, [0x163e28, 0x28603a, 0x60965c]),
} as const;

const FOLIAGE_BY_MATERIAL: readonly (readonly [string, FoliagePalette])[] = [
  ['Leaves_Pine', FOLIAGE_PALETTES.pine],
  ['Leaves_TwistedTree', FOLIAGE_PALETTES.autumn],
  ['Leaves_NormalTree', FOLIAGE_PALETTES.leaf],
  ['Grass', FOLIAGE_PALETTES.grass],
];

const TREE_ROUND = natureModel('env_nature_commontree-1', 5);
const STRAW_PALETTE: FoliagePalette = { shadow: 0x7a6a2a, mid: 0xc9a94a, light: 0xeed98a };
const REED_PALETTE: FoliagePalette = { shadow: 0x2f4a2a, mid: 0x5a7a3a, light: 0x9fb46a };
const WITHERED_PALETTE: FoliagePalette = { shadow: 0x4a3f33, mid: 0x7a6a55, light: 0xa8977e };
const TREE_TALL = natureModel('env_nature_commontree-3', 4.6);
const GRASS_TALL = natureModel('env_nature_grass-common-tall', 0.6);

const ROCKS = [
  natureModel('env_nature_rock-medium-1', 1.1),
  natureModel('env_nature_rock-medium-2', 1.3),
  natureModel('env_nature_rock-medium-3', 0.9),
];

export const NATURE_KIT_CATALOG: Readonly<Record<SceneryKind, readonly NatureModel[]>> = {
  tree: [
    TREES.carvalho,
    TREES.carvalho,
    TREES.muda,
    TREES.betula,
    TREES.bordo,
    TREES.ipe,
    TREE_ROUND,
    TREE_TALL,
  ],
  pine: [
    TREES.pinheiro,
    natureModel('env_nature_pine-1', 6),
    natureModel('env_nature_pine-3', 5.4),
  ],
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

export const NATURE_CULL_DISTANCE_M: Partial<Record<SceneryKind, number>> = {
  grass: 55,
  tallGrass: 60,
  reed: 60,
  flowers: 55,
  fern: 70,
  bush: 95,
};

const NATURE_LOOK = {
  EMISSIVE: 0x595959,
  DIRECT_INTENSITY: 1.1,
} as const;

export type NatureKit = Readonly<Record<SceneryKind, readonly Mesh[]>>;

export type NatureContainerLoader = (url: string, scene: Scene) => Promise<AssetContainer>;

const loadNatureContainer: NatureContainerLoader = (url, scene) => {
  ensureSelfHostedDraco();
  return LoadAssetContainerAsync(url, scene, { pluginExtension: '.glb' });
};

function foliagePaletteFor(model: NatureModel, material: Material): FoliagePalette | null {
  if (material.name.endsWith(TREE_LEAF_SUFFIX)) return model.foliage ?? null;
  const match = FOLIAGE_BY_MATERIAL.find(([prefix]) => material.name.startsWith(prefix));
  if (!match) return null;
  return model.foliage ?? match[1];
}

function dressPrimitive(scene: Scene, model: NatureModel, primitive: Mesh): void {
  const material = primitive.material;
  if (!material) return;
  const palette = foliagePaletteFor(model, material);
  if (!palette || !(material instanceof PBRMaterial)) {
    brighten(material);
    return;
  }
  primitive.material = createFoliageMaterial(
    scene,
    `${model.file}-${material.name}`,
    material.albedoTexture,
    palette,
    model.heightM,
    model.detail,
  );
}

function brighten(material: Material | null): void {
  if (!(material instanceof PBRMaterial)) return;
  material.backFaceCulling = false;
  material.environmentIntensity = 0;
  material.directIntensity = NATURE_LOOK.DIRECT_INTENSITY;
  material.emissiveColor = color3FromHexInt(NATURE_LOOK.EMISSIVE);
  material.emissiveTexture = material.albedoTexture;
}

function bakedPrimitives(container: AssetContainer): Mesh[] {
  const primitives = container.meshes.filter(
    (mesh): mesh is Mesh => mesh instanceof Mesh && mesh.getTotalVertices() > 0,
  );
  for (const primitive of primitives) {
    primitive.setParent(null);
    primitive.bakeCurrentTransformIntoVertices();
  }
  return primitives;
}

function standUpright(mesh: Mesh, heightM: number): void {
  const bounds = mesh.getBoundingInfo().boundingBox;
  const scale = heightM / Math.max(bounds.maximum.y - bounds.minimum.y, Number.EPSILON);
  const center = bounds.center;
  mesh.position.set(-center.x * scale, -bounds.minimum.y * scale, -center.z * scale);
  mesh.scaling.setAll(scale);
  mesh.bakeCurrentTransformIntoVertices();
}

async function loadTemplate(
  scene: Scene,
  model: NatureModel,
  loadContainer: NatureContainerLoader,
): Promise<Mesh> {
  const container = await loadContainer(`${model.dir}/${model.file}.glb`, scene);
  container.addAllToScene();
  const primitives = bakedPrimitives(container);
  for (const primitive of primitives) dressPrimitive(scene, model, primitive);
  const merged = Mesh.MergeMeshes(primitives, true, true, undefined, false, true);
  if (!merged) throw new Error(`Modelo de natureza vazio: ${model.file}.`);
  standUpright(merged, model.heightM);
  merged.name = model.file;
  merged.isVisible = false;
  merged.isPickable = false;
  for (const mesh of container.meshes) if (!mesh.isDisposed()) mesh.dispose(true);
  for (const node of container.transformNodes) node.dispose();
  return merged;
}

export async function loadNatureKit(
  scene: Scene,
  loadContainer: NatureContainerLoader = loadNatureContainer,
): Promise<NatureKit> {
  const models = [...new Set(Object.values(NATURE_KIT_CATALOG).flat())];
  const templates = new Map<NatureModel, Mesh>();
  await Promise.all(
    models.map(async (model) =>
      templates.set(model, await loadTemplate(scene, model, loadContainer)),
    ),
  );
  const kit = {} as Record<SceneryKind, readonly Mesh[]>;
  for (const kind of SCENERY_KINDS) {
    kit[kind] = NATURE_KIT_CATALOG[kind].map((model) => templates.get(model) as Mesh);
  }
  for (const [kind, distance] of Object.entries(NATURE_CULL_DISTANCE_M)) {
    for (const mesh of kit[kind as SceneryKind]) mesh.addLODLevel(distance, null);
  }
  return kit;
}
