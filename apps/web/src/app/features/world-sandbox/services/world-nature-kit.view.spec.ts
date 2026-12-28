import { AssetContainer } from '@babylonjs/core/assetContainer';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Scene } from '@babylonjs/core/scene';
import {
  NATURE_KIT_CATALOG,
  loadNatureKit,
  natureModelUrl,
  natureWarmTargets,
} from './world-nature-kit.view';
import { WORLD_SCENERY_RULES } from './world-scenery.model';
import { TREE_FILE_TIER_BY_DETAIL } from './world-scenery-detail.model';
import type { NatureRevealPlugin } from './world-nature-reveal.plugin';

function first<T>(items: readonly T[]): T {
  const [item] = items;
  if (item === undefined) throw new Error('Catálogo vazio.');
  return item;
}

function createTestScene(): { readonly scene: Scene; readonly dispose: () => void } {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  return {
    scene,
    dispose: () => {
      scene.dispose();
      engine.dispose();
    },
  };
}

function fakeContainer(scene: Scene, leaves = 'Leaves_NormalTree'): AssetContainer {
  const container = new AssetContainer(scene);
  const trunk = CreateBox('tronco', { width: 0.4, height: 2, depth: 0.4 }, scene);
  trunk.material = new PBRMaterial('Bark_NormalTree', scene);
  const crown = CreateBox('copa', { size: 2 }, scene);
  crown.position.y = 2;
  crown.material = new PBRMaterial(leaves, scene);
  for (const mesh of [trunk, crown]) {
    scene.removeMesh(mesh);
    container.meshes.push(mesh);
  }
  return container;
}

describe('Nature kit', () => {
  it('lists named, positive-height models for every scenery kind', () => {
    for (const models of Object.values(NATURE_KIT_CATALOG)) {
      expect(models.length).toBeGreaterThan(0);
      for (const model of models) {
        expect(model.file).toMatch(/^env_(nature|arvore|planta)_[a-zA-Z0-9-]+$/);
        expect(model.heightM).toBeGreaterThan(0);
      }
    }
  });

  it('merges each model into one hidden template standing on the ground at its height', async () => {
    const { scene, dispose } = createTestScene();
    const kit = await loadNatureKit(scene, 'balanced', () => Promise.resolve(fakeContainer(scene)));
    const tree = first(kit.tree);
    expect(kit.tree).toHaveLength(NATURE_KIT_CATALOG.tree.length);
    expect(tree.isVisible).toBe(false);
    expect(tree.name).toMatch(/^env_estilizada_/);
    tree.refreshBoundingInfo();
    const bounds = tree.getBoundingInfo().boundingBox;
    expect(bounds.minimumWorld.y).toBeCloseTo(0, 2);
    expect(bounds.maximumWorld.y).toBeCloseTo(first(NATURE_KIT_CATALOG.tree).heightM, 2);
    dispose();
  });

  it('warms every model as a hidden one-instance batch mesh and frees it after', async () => {
    const { scene, dispose } = createTestScene();
    const kit = await loadNatureKit(scene, 'balanced', () => Promise.resolve(fakeContainer(scene)));
    const targets = natureWarmTargets(kit);
    expect(targets.length).toBeGreaterThan(0);
    for (const target of targets) {
      expect(target.mesh.isVisible).toBe(false);
      expect(target.mesh.thinInstanceCount).toBe(1);
    }
    for (const target of targets) target.release();
    expect(targets.every((target) => target.mesh.isDisposed())).toBe(true);
    dispose();
  });

  it('loads the Tripo trees per hardware tier and paints them with their own texture when stylized is off', async () => {
    const { scene, dispose } = createTestScene();
    const urls: string[] = [];
    const kit = await loadNatureKit(
      scene,
      'lite',
      (url) => {
        urls.push(url);
        return Promise.resolve(fakeContainer(scene, 'arvore_pintada'));
      },
      undefined,
      null,
      false,
    );
    expect(urls).toContain('/assets/game/models/env/arvores/env_arvore_glicinia-lite.glb');
    expect(urls).toContain(
      '/assets/game/models/env/plantas/env_planta_floresta-rocha-musgo-b-lite.glb',
    );
    expect(urls).toContain(
      '/assets/game/models/env/plantas/env_planta_floresta-tronco-caido-lite.glb',
    );
    expect(urls).toContain('/assets/game/models/env/nature/env_nature_twistedtree-1.glb');
    const material = first(kit.tree).material as MultiMaterial;
    expect(material.subMaterials.every((sub) => sub instanceof ShaderMaterial)).toBe(true);
    const adults = NATURE_KIT_CATALOG.tree.filter((model) => model.painted);
    expect(adults.every((model) => model.heightM >= 9 && model.heightM <= 24)).toBe(true);
    // Sem mudas de 2 m no meio das adultas (2026-12-26): a floresta é feita por grupos de espécies.
    expect(adults).toHaveLength(NATURE_KIT_CATALOG.tree.length);
    expect(NATURE_KIT_CATALOG.bush.some((model) => model.file.includes('arvore_muda'))).toBe(false);
    const treeSub = (first(kit.tree).material as MultiMaterial).subMaterials[0] as ShaderMaterial;
    expect(treeSub['_vectors2']['fadeRange'].x).toBeGreaterThan(100_000);
    const rockSub = (first(kit.rock).material as MultiMaterial).subMaterials[0] as PBRMaterial;
    const reveal = rockSub.pluginManager?.getPlugin<NatureRevealPlugin>('NatureReveal');
    expect(reveal?.startM).toBeGreaterThan(100_000);
    dispose();
  });

  it('loads one tree file per detail level: best close, lighter mid, far beyond', async () => {
    const { scene, dispose } = createTestScene();
    const tree = (tier: string) =>
      `/assets/game/models/env/arvores/env_arvore_carvalho-anciao-${tier}.glb`;
    const ultraUrls: string[] = [];
    const ultraKit = await loadNatureKit(
      scene,
      'ultra',
      (url) => {
        ultraUrls.push(url);
        return Promise.resolve(fakeContainer(scene, 'arvore_pintada'));
      },
      false,
      null,
      false,
    );
    expect(ultraUrls).toEqual(
      expect.arrayContaining([
        tree(TREE_FILE_TIER_BY_DETAIL.ultra.perto),
        tree(TREE_FILE_TIER_BY_DETAIL.ultra.meio),
        tree(TREE_FILE_TIER_BY_DETAIL.ultra.longe),
      ]),
    );
    expect(ultraUrls).not.toContain(tree('ultra'));
    // Plantas pequenas de longe são cartazes assados: o -far delas nem é baixado.
    const plant = (tier: string) =>
      `/assets/game/models/env/plantas/env_planta_capimAlto-tufo-capim-alto-${tier}.glb`;
    expect(ultraUrls).toContain(plant(TREE_FILE_TIER_BY_DETAIL.ultra.meio));
    if (TREE_FILE_TIER_BY_DETAIL.ultra.longe !== TREE_FILE_TIER_BY_DETAIL.ultra.meio) {
      expect(ultraUrls).not.toContain(plant(TREE_FILE_TIER_BY_DETAIL.ultra.longe));
      expect(ultraKit.lod?.tallGrass[0]?.name).toMatch(/-cartaz$/);
    }
    expect(ultraKit.close?.tree[0]).not.toBe(ultraKit.tree[0]);
    expect(ultraKit.lod?.tree[0]).not.toBe(ultraKit.tree[0]);
    expect(ultraKit.meioMaxRing).toBe(1);

    const balancedUrls: string[] = [];
    const balancedKit = await loadNatureKit(
      scene,
      'balanced',
      (url) => {
        balancedUrls.push(url);
        return Promise.resolve(fakeContainer(scene, 'arvore_pintada'));
      },
      false,
      null,
      false,
    );
    expect(balancedUrls).toEqual(
      expect.arrayContaining([
        tree(TREE_FILE_TIER_BY_DETAIL.balanced.perto),
        tree(TREE_FILE_TIER_BY_DETAIL.balanced.meio),
        tree(TREE_FILE_TIER_BY_DETAIL.balanced.longe),
      ]),
    );
    expect(balancedKit.close?.tree[0]).not.toBe(balancedKit.tree[0]);
    expect(balancedKit.lod?.deadTree[0]).toBe(balancedKit.deadTree[0]);
    expect(balancedKit.lod?.flowers[0]).not.toBe(balancedKit.flowers[0]);
    dispose();
  });

  it('loads the close, light and background tree files with full detail', async () => {
    const { scene, dispose } = createTestScene();
    const tree = (tier: string) =>
      `/assets/game/models/env/arvores/env_arvore_carvalho-anciao-${tier}.glb`;
    const urls: string[] = [];
    const kit = await loadNatureKit(
      scene,
      'balanced',
      (url) => {
        urls.push(url);
        return Promise.resolve(fakeContainer(scene, 'arvore_pintada'));
      },
      true,
      null,
      false,
    );
    expect(urls).toContain(tree('balanced'));
    expect(urls).toContain(tree('lite'));
    expect(urls).toContain(tree('far'));
    expect(urls).not.toContain(tree('ultra'));
    expect(kit.close).toBeDefined();
    expect(kit.lod).toBeDefined();
    dispose();
  });

  it('spreads every catalog list evenly over the scenery variants, mostly green trees', () => {
    for (const models of Object.values(NATURE_KIT_CATALOG)) {
      expect(WORLD_SCENERY_RULES.VARIANT_COUNT % models.length).toBe(0);
    }
    const colourful = NATURE_KIT_CATALOG.tree.filter((model) =>
      /bordo|ipe|cerejeira/.test(model.file),
    );
    expect(colourful.length / NATURE_KIT_CATALOG.tree.length).toBeLessThanOrEqual(1 / 3);
  });

  it('dresses swamp, desert and forest floor with their own Tripo pieces', () => {
    const files = (kind: keyof typeof NATURE_KIT_CATALOG) =>
      NATURE_KIT_CATALOG[kind].map((model) => model.file);
    expect(files('reed')).toEqual(['env_planta_pantano-juncos', 'env_planta_pantano-taboa']);
    expect(files('cactus')).toContain('env_planta_deserto-cacto');
    expect(files('litter')).toContain('env_planta_chao-folhas-secas');
    expect(files('boulder')).toContain('env_planta_serra-rocha-cinza');
  });

  it('draws the forest only from the new Tripo trees, each with a brightness gain', () => {
    const oldSpecies =
      /_(carvalho|jovem-fino|retorcido|raizes|gigante|betula|salgueiro|acacia|bordo-misto|ipe-roxo|ipe-amarelo|cerejeira)$/;
    const forest = NATURE_KIT_CATALOG.tree.map((model) => model.file);
    expect(forest.filter((file) => oldSpecies.test(file))).toEqual([]);
    for (const model of NATURE_KIT_CATALOG.tree.filter((tree) => tree.painted)) {
      expect(model.albedoGain).toBeGreaterThanOrEqual(1);
      expect(model.albedoGain).toBeLessThanOrEqual(2);
    }
  });

  it('gives every Tripo tree species one file per tier', () => {
    const adults = NATURE_KIT_CATALOG.tree.filter((model) => model.painted);
    const trees = new Set([...adults, ...NATURE_KIT_CATALOG.pine]);
    expect(trees.size).toBeGreaterThanOrEqual(9);
    for (const model of trees) {
      expect(natureModelUrl(model, 'ultra')).toMatch(/\/env_arvore_[a-z-]+-ultra\.glb$/);
      expect(natureModelUrl(model, 'far')).toMatch(/\/env_arvore_[a-z-]+-far\.glb$/);
    }
  });

  it('swaps leaf materials for the foliage shader and keeps bark as PBR', async () => {
    const { scene, dispose } = createTestScene();
    const kit = await loadNatureKit(scene, 'balanced', () => Promise.resolve(fakeContainer(scene)));
    const material = first(kit.bush).material as MultiMaterial;
    const kinds = material.subMaterials.map((sub) => sub?.constructor);
    expect(kinds).toContain(ShaderMaterial);
    expect(kinds).toContain(PBRMaterial);
    dispose();
  });

  it('disposes the glTF leaf materials that the foliage shader replaced', async () => {
    const { scene, dispose } = createTestScene();
    await loadNatureKit(scene, 'balanced', () => Promise.resolve(fakeContainer(scene)));
    const names = scene.materials.map((material) => material.name);
    expect(names).not.toContain('Leaves_NormalTree');
    expect(names).toContain('Bark_NormalTree');
    dispose();
  });

  it('disposes templates that finish loading after another model failed', async () => {
    const { scene, dispose } = createTestScene();
    let calls = 0;
    const loading = loadNatureKit(scene, 'lite', async () => {
      calls += 1;
      if (calls === 1) throw new Error('glb 404');
      await new Promise((resolve) => setTimeout(resolve, 5));
      return fakeContainer(scene);
    });
    await expect(loading).rejects.toThrow('glb 404');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(calls).toBeGreaterThan(1);
    expect(scene.meshes.filter((mesh) => !mesh.isDisposed())).toHaveLength(0);
    dispose();
  });

  it('keeps distinct textures per re-baked LOD and skips -far meshes for bushes', async () => {
    const { scene, dispose } = createTestScene();
    const urls: string[] = [];
    const createdTex: Texture[] = [];
    const kit = await loadNatureKit(
      scene,
      'ultra',
      (url) => {
        urls.push(url);
        const container = fakeContainer(scene, 'arvore_pintada');
        const crown = container.meshes[1];
        if (crown?.material instanceof PBRMaterial) {
          const tex = new Texture(null, scene);
          tex.name = url;
          createdTex.push(tex);
          crown.material.albedoTexture = tex;
        }
        return Promise.resolve(container);
      },
      true,
      null,
      false,
    );
    const pertoMat = (first(kit.close?.tree ?? []).material as MultiMaterial)
      .subMaterials[1] as ShaderMaterial;
    const meioMat = (first(kit.tree).material as MultiMaterial).subMaterials[1] as ShaderMaterial;
    const pertoTex = Reflect.get(pertoMat, '_textures')?.['leafTexture'];
    const meioTex = Reflect.get(meioMat, '_textures')?.['leafTexture'];
    expect(pertoTex).toBeDefined();
    expect(meioTex).toBeDefined();
    expect(meioTex).not.toBe(pertoTex);
    expect(urls.some((url) => url.includes('arbusto') && url.endsWith('-far.glb'))).toBe(false);
    expect(kit.lod?.bush[0]).toBe(kit.bush[0]);
    expect(createdTex.length).toBeGreaterThan(0);
    dispose();
  });
});
