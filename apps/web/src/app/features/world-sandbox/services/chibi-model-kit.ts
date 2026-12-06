import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/loaders/glTF';
import { CHIBI_MODEL_KIT_URL } from '@covenant/shared';
import { chibiNodeBaseName } from './chibi-appearance.model';

export interface ChibiModelKit {
  readonly scene: Scene;
  readonly container: AssetContainer;
  readonly dispose: () => void;
}

export interface ChibiModelInstance {
  readonly root: TransformNode;
  readonly nodes: ReadonlyMap<string, TransformNode>;
  readonly meshes: readonly AbstractMesh[];
}

export async function loadChibiModelKit(
  scene: Scene,
  url: string = CHIBI_MODEL_KIT_URL,
): Promise<ChibiModelKit> {
  const container = await LoadAssetContainerAsync(url, scene, { pluginExtension: '.glb' });
  return { scene, container, dispose: () => container.dispose() };
}

export function sourceMaterialOf(mesh: AbstractMesh): PBRMaterial | null {
  return (mesh.material as PBRMaterial | null) ?? null;
}

export function instantiateChibiModel(kit: ChibiModelKit, name: string): ChibiModelInstance {
  const entries = kit.container.instantiateModelsToScene((source) => `${name}:${source}`, false, {
    doNotInstantiate: true,
  });
  const root = new TransformNode(`${name}-model`, kit.scene);
  const nodes = new Map<string, TransformNode>();
  const meshes: AbstractMesh[] = [];
  for (const top of entries.rootNodes) {
    top.parent = root;
    for (const node of top.getDescendants(false)) {
      if (!(node instanceof TransformNode)) continue;
      nodes.set(chibiNodeBaseName(node.name), node);
      if ('getTotalVertices' in node) meshes.push(node as AbstractMesh);
    }
  }
  return { root, nodes, meshes };
}
