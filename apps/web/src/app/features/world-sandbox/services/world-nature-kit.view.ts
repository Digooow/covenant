import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { HardwareTier } from '@covenant/shared';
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
  createPaintedFoliageMaterial,
  setFoliageFadeRange,
} from './world-foliage.material';
import { SCENERY_KINDS, type SceneryKind } from './world-scenery.model';

const NATURE_MODELS_DIR = '/assets/game/models/env/nature';
const TREE_MODELS_DIR = '/assets/game/models/env/arvores';
const TREE_LEAF_SUFFIX = '_folhas';

interface NatureModel {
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

const FOLIAGE_BY_MATERIAL: readonly (readonly [string, FoliagePalette])[] = [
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

export const NATURE_CULL_DISTANCE_M: Partial<Record<SceneryKind, number>> = {
  grass: 96,
  tallGrass: 110,
  reed: 110,
  flowers: 96,
  fern: 114,
  bush: 152,
};

const NATURE_LOOK = {
  EMISSIVE: 0x595959,
  DIRECT_INTENSITY: 1.1,
} as const;

export type NatureKitTemplates = Readonly<Record<SceneryKind, readonly Mesh[]>>;

export interface NatureKit extends NatureKitTemplates {
  readonly lod?: NatureKitTemplates;
}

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
  if (model.painted && material instanceof PBRMaterial) {
    primitive.material = createPaintedFoliageMaterial(
      scene,
      `${model.file}-${material.name}`,
      material.albedoTexture,
      model.heightM,
    );
    return;
  }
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

export function natureModelUrl(model: NatureModel, tier: HardwareTier): string {
  const suffix = model.painted ? `-${tier}` : '';
  return `${model.dir}/${model.file}${suffix}.glb`;
}

async function loadTemplate(
  scene: Scene,
  model: NatureModel,
  [tier, loadContainer]: readonly [HardwareTier, NatureContainerLoader],
): Promise<Mesh> {
  const container = await loadContainer(natureModelUrl(model, tier), scene);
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
  tier: HardwareTier,
  loadContainer: NatureContainerLoader = loadNatureContainer,
): Promise<NatureKit> {
  const models = [...new Set(Object.values(NATURE_KIT_CATALOG).flat())];
  const templates = new Map<NatureModel, Mesh>();
  const lodTemplates = new Map<NatureModel, Mesh>();
  const paintedModels = tier === 'lite' ? [] : models.filter((model) => Boolean(model.painted));
  const lodTier: HardwareTier = tier === 'ultra' ? 'balanced' : 'lite';

  await Promise.all([
    ...models.map(async (model) =>
      templates.set(model, await loadTemplate(scene, model, [tier, loadContainer])),
    ),
    ...paintedModels.map(async (model) =>
      lodTemplates.set(model, await loadTemplate(scene, model, [lodTier, loadContainer])),
    ),
  ]);

  const kit = {} as Record<SceneryKind, readonly Mesh[]> & { lod?: NatureKitTemplates };
  const lod = {} as Record<SceneryKind, readonly Mesh[]>;
  for (const kind of SCENERY_KINDS) {
    kit[kind] = NATURE_KIT_CATALOG[kind].map((model) => templates.get(model) as Mesh);
    lod[kind] = NATURE_KIT_CATALOG[kind].map(
      (model) => (lodTemplates.get(model) ?? templates.get(model)) as Mesh,
    );
  }
  for (const [kind, range] of Object.entries(NATURE_FADE_RANGES_M)) {
    const [startM, endM] = range;
    for (const mesh of kit[kind as SceneryKind]) setFoliageFadeRange(mesh.material, startM, endM);
    for (const mesh of lod[kind as SceneryKind]) setFoliageFadeRange(mesh.material, startM, endM);
  }
  if (paintedModels.length > 0) kit.lod = lod;
  return kit;
}

const WARMUP_IDENTITY_MATRIX = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

export function warmNatureKitShaders(scene: Scene, kit: NatureKit): void {
  if (scene.isDisposed || scene.getEngine().name === 'NullEngine') return;
  const templates = new Set<Mesh>();
  for (const kind of SCENERY_KINDS) {
    for (const mesh of kit[kind]) templates.add(mesh);
    if (kit.lod) {
      for (const mesh of kit.lod[kind]) templates.add(mesh);
    }
  }
  for (const template of templates) {
    if (template.isDisposed() || !template.material) continue;
    template.thinInstanceSetBuffer('matrix', WARMUP_IDENTITY_MATRIX, 16, true);
    for (const subMesh of template.subMeshes) {
      subMesh.getMaterial()?.isReadyForSubMesh(template, subMesh, true);
    }
    template.thinInstanceSetBuffer('matrix', null);
  }
}

const TREE_FADE_KINDS: readonly SceneryKind[] = ['tree', 'pine', 'deadTree'];

export function applyTreeFadeRange(kit: NatureKit, startM: number, endM: number): void {
  const applyGroup = (group: NatureKitTemplates) => {
    for (const kind of TREE_FADE_KINDS) {
      for (const mesh of group[kind]) setFoliageFadeRange(mesh.material, startM, endM);
    }
  };
  applyGroup(kit);
  if (kit.lod) applyGroup(kit.lod);
}
