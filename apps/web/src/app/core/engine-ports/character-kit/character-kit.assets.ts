import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/loaders/glTF';
import { ensureSelfHostedDraco, ensureSelfHostedKtx2 } from '../babylon-stage.util';

export interface CharacterKitAssets {
  readonly scene: Scene;
  readonly load: (url: string) => Promise<AssetContainer>;
  /** Clona e guarda materiais tingíveis (pele/cabelo/sobrancelha) por (material base, cor). */
  readonly resolveTintedMaterial: (source: PBRMaterial, colorHex: string) => PBRMaterial;
  readonly dispose: () => void;
}

export type CharacterKitContainerLoader = (url: string, scene: Scene) => Promise<AssetContainer>;

const loadGlbContainer: CharacterKitContainerLoader = (url, scene) => {
  ensureSelfHostedDraco();
  ensureSelfHostedKtx2();
  return LoadAssetContainerAsync(url, scene, { pluginExtension: '.glb' });
};

function disposeTintedCache(cache: Map<PBRMaterial, Map<string, PBRMaterial>>): void {
  for (const byColor of cache.values()) {
    for (const material of byColor.values()) {
      material.dispose(false, false);
    }
  }
  cache.clear();
}

export function createCharacterKitAssets(
  scene: Scene,
  loadContainer: CharacterKitContainerLoader = loadGlbContainer,
): CharacterKitAssets {
  const requests = new Map<string, Promise<AssetContainer>>();
  const loaded: AssetContainer[] = [];
  const tintedMaterials = new Map<PBRMaterial, Map<string, PBRMaterial>>();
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
    resolveTintedMaterial: (source, colorHex) => {
      if (disposed || scene.isDisposed) return source;
      const key = colorHex.trim().toLowerCase();
      const byColor = tintedMaterials.get(source);
      const cached = byColor?.get(key);
      if (cached) return cached;
      // Prefixa com a cor para manter `unprefixedName(clone.name)` igual ao papel original.
      const clone = source.clone(`${key}:${source.name}`);
      clone.albedoColor = Color3.FromHexString(key).toLinearSpace();
      if (byColor) {
        byColor.set(key, clone);
      } else {
        tintedMaterials.set(source, new Map([[key, clone]]));
      }
      return clone;
    },
    dispose: () => {
      disposed = true;
      disposeTintedCache(tintedMaterials);
      for (const container of loaded) container.dispose();
      loaded.length = 0;
      requests.clear();
    },
  };
}
