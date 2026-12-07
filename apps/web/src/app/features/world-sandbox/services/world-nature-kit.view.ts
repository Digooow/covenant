import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/loaders/glTF';
import {
  color3FromHexInt,
  ensureSelfHostedDraco,
} from '../../../core/engine-ports/babylon-stage.util';
import type { SceneryKind } from './world-scenery.model';

export const NATURE_KIT_URL = '/assets/game/models/env/env_nature_kit.glb';

export const NATURE_KIT_CATALOG: Readonly<Record<SceneryKind, readonly string[]>> = {
  tree: ['tree_broadleaf', 'tree_pine', 'tree_broadleaf', 'tree_autumn'],
  rock: ['rock_mossy_large', 'rock_mossy_small'],
  grass: ['grass_flowers', 'grass_plain', 'grass_plain'],
  bush: ['bush_leafy'],
};

const NATURE_LOOK = {
  SPECULAR: 0x0d0d0d,
  EMISSIVE: 0x16121c,
} as const;

export type NatureKit = Readonly<Record<SceneryKind, readonly Mesh[]>>;

export type NatureContainerLoader = (url: string, scene: Scene) => Promise<AssetContainer>;

const loadNatureContainer: NatureContainerLoader = (url, scene) => {
  ensureSelfHostedDraco();
  return LoadAssetContainerAsync(url, scene, { pluginExtension: '.glb' });
};

function natureMaterial(scene: Scene): StandardMaterial {
  const material = new StandardMaterial('world-nature-mat', scene);
  material.diffuseColor = Color3.White();
  material.specularColor = color3FromHexInt(NATURE_LOOK.SPECULAR);
  material.emissiveColor = color3FromHexInt(NATURE_LOOK.EMISSIVE);
  material.backFaceCulling = false;
  return material;
}

const RGB_CHANNELS = 3;

function vertexColorsToGamma(mesh: Mesh): void {
  const colors = mesh.getVerticesData(VertexBuffer.ColorKind);
  const stride = mesh.getVertexBuffer(VertexBuffer.ColorKind)?.getSize();
  if (!colors || !stride) return;
  const gamma = Float32Array.from(colors, (value, index) =>
    index % stride < RGB_CHANNELS ? linearToGamma(value) : value,
  );
  mesh.setVerticesData(VertexBuffer.ColorKind, gamma, false, stride);
}

function linearToGamma(value: number): number {
  return new Color3(value, value, value).toGammaSpace().r;
}

function detachTemplate(mesh: Mesh, material: StandardMaterial): Mesh {
  mesh.setParent(null);
  mesh.bakeCurrentTransformIntoVertices();
  vertexColorsToGamma(mesh);
  mesh.hasVertexAlpha = false;
  mesh.material = material;
  mesh.isVisible = false;
  mesh.isPickable = false;
  return mesh;
}

function templateNamed(container: AssetContainer, name: string): Mesh {
  const mesh = container.meshes.find((candidate) => candidate.name === name);
  if (!(mesh instanceof Mesh)) throw new Error(`Modelo de natureza ausente: ${name}.`);
  return mesh;
}

export async function loadNatureKit(
  scene: Scene,
  loadContainer: NatureContainerLoader = loadNatureContainer,
): Promise<NatureKit> {
  const container = await loadContainer(NATURE_KIT_URL, scene);
  container.addAllToScene();
  const material = natureMaterial(scene);
  const templates = new Map<string, Mesh>();
  for (const name of new Set(Object.values(NATURE_KIT_CATALOG).flat())) {
    templates.set(name, detachTemplate(templateNamed(container, name), material));
  }
  const kept = new Set<Mesh>(templates.values());
  for (const mesh of container.meshes) if (!kept.has(mesh as Mesh)) mesh.dispose(true);
  for (const node of container.transformNodes) node.dispose();
  const meshesFor = (kind: SceneryKind) =>
    NATURE_KIT_CATALOG[kind].map((name) => templates.get(name) as Mesh);
  return {
    tree: meshesFor('tree'),
    rock: meshesFor('rock'),
    grass: meshesFor('grass'),
    bush: meshesFor('bush'),
  };
}
