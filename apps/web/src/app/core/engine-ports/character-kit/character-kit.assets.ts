import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/loaders/glTF';
import { ensureSelfHostedDraco } from '../babylon-stage.util';

export interface CharacterKitAssets {
  readonly scene: Scene;
  readonly load: (url: string) => Promise<AssetContainer>;
  readonly dispose: () => void;
}

export type CharacterKitContainerLoader = (url: string, scene: Scene) => Promise<AssetContainer>;

const loadGlbContainer: CharacterKitContainerLoader = (url, scene) => {
  ensureSelfHostedDraco();
  return LoadAssetContainerAsync(url, scene, { pluginExtension: '.glb' });
};

export function createCharacterKitAssets(
  scene: Scene,
  loadContainer: CharacterKitContainerLoader = loadGlbContainer,
): CharacterKitAssets {
  const requests = new Map<string, Promise<AssetContainer>>();
  const loaded: AssetContainer[] = [];
  let disposed = false;
  return {
    scene,
    load: (url) => {
      const existing = requests.get(url);
      if (existing) return existing;
      const request = loadContainer(url, scene)
        .then((container) => {
          if (disposed || scene.isDisposed) {
            container.dispose();
            throw new Error('Scene disposed during GLB load.');
          }
          loaded.push(container);
          return container;
        })
        .catch((error: unknown) => {
          requests.delete(url);
          throw error;
        });
      requests.set(url, request);
      return request;
    },
    dispose: () => {
      disposed = true;
      for (const container of loaded) container.dispose();
      loaded.length = 0;
      requests.clear();
    },
  };
}
