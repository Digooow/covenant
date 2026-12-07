import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/loaders/glTF';
import {
  color3FromHexInt,
  ensureSelfHostedDraco,
} from '../../../core/engine-ports/babylon-stage.util';
import type { SceneryKind } from './world-scenery.model';

const NATURE_MODELS_DIR = '/assets/game/models/env/fal';

interface NatureModel {
  readonly file: string;
  readonly heightM: number;
}

const natureModel = (file: string, heightM: number): NatureModel => ({ file, heightM });

const TREE_GREEN = natureModel('env_fal_arvore-verde', 4.6);
const GRASS_FLOWERS = natureModel('env_fal_grama-flores', 0.55);

export const NATURE_KIT_CATALOG: Readonly<Record<SceneryKind, readonly NatureModel[]>> = {
  tree: [
    TREE_GREEN,
    natureModel('env_fal_pinheiro', 5.2),
    TREE_GREEN,
    natureModel('env_fal_arvore-outono', 4.2),
  ],
  rock: [
    natureModel('env_fal_pedra-musgo-a', 1.3),
    natureModel('env_fal_pedra-musgo-b', 1.5),
    natureModel('env_fal_pedras-cristal', 1.1),
  ],
  grass: [GRASS_FLOWERS, natureModel('env_fal_grama-flores-b', 0.55)],
  bush: [natureModel('env_fal_arbusto', 0.95), natureModel('env_fal_samambaia', 0.8)],
};

const NATURE_LOOK = {
  SPECULAR: 0x0d0d0d,
  EMISSIVE: 0x8c8c8c,
  TEXTURE_LEVEL: 1.35,
  DIFFUSE: 0x737373,
} as const;

export type NatureKit = Readonly<Record<SceneryKind, readonly Mesh[]>>;

export type NatureContainerLoader = (url: string, scene: Scene) => Promise<AssetContainer>;

const loadNatureContainer: NatureContainerLoader = (url, scene) => {
  ensureSelfHostedDraco();
  return LoadAssetContainerAsync(url, scene, { pluginExtension: '.glb' });
};

function albedoOf(mesh: Mesh): BaseTexture | null {
  const material = mesh.material;
  return material instanceof PBRMaterial ? material.albedoTexture : null;
}

function paintedMaterial(scene: Scene, name: string, albedo: BaseTexture | null): StandardMaterial {
  const material = new StandardMaterial(`${name}-mat`, scene);
  material.diffuseColor = color3FromHexInt(NATURE_LOOK.DIFFUSE);
  material.diffuseTexture = albedo as Texture | null;
  material.emissiveColor = color3FromHexInt(NATURE_LOOK.EMISSIVE);
  if (albedo) albedo.level = NATURE_LOOK.TEXTURE_LEVEL;
  material.specularColor = color3FromHexInt(NATURE_LOOK.SPECULAR);
  material.backFaceCulling = false;
  return material;
}

function standUpright(mesh: Mesh, heightM: number): void {
  mesh.setParent(null);
  mesh.bakeCurrentTransformIntoVertices();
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
  const container = await loadContainer(`${NATURE_MODELS_DIR}/${model.file}.glb`, scene);
  container.addAllToScene();
  const mesh = container.meshes.find(
    (candidate) => candidate instanceof Mesh && candidate.getTotalVertices() > 0,
  );
  if (!(mesh instanceof Mesh)) throw new Error(`Modelo de natureza vazio: ${model.file}.`);
  standUpright(mesh, model.heightM);
  mesh.material = paintedMaterial(scene, model.file, albedoOf(mesh));
  mesh.name = model.file;
  mesh.isVisible = false;
  mesh.isPickable = false;
  for (const other of container.meshes) if (other !== mesh) other.dispose(true);
  for (const node of container.transformNodes) node.dispose();
  return mesh;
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
  const meshesFor = (kind: SceneryKind) =>
    NATURE_KIT_CATALOG[kind].map((model) => templates.get(model) as Mesh);
  return {
    tree: meshesFor('tree'),
    rock: meshesFor('rock'),
    grass: meshesFor('grass'),
    bush: meshesFor('bush'),
  };
}
