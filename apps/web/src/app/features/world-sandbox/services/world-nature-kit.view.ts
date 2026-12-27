import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { HardwareTier } from '@covenant/shared';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import type { Material } from '@babylonjs/core/Materials/material';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/loaders/glTF';
import {
  color3FromHexInt,
  ensureSelfHostedDraco,
  ensureSelfHostedKtx2,
} from '../../../core/engine-ports/babylon-stage.util';
import {
  type FoliagePalette,
  createFoliageMaterial,
  createPaintedFoliageMaterial,
} from './world-foliage.material';
import { attachPlanetCurvature } from './world-curvature.model';
import { WORLD_FULL_DETAIL, treeFilesByDetail } from './world-full-detail.model';
import { attachLeafShell } from './world-leaf-shell.view';
import { attachNatureReveal } from './world-nature-reveal.plugin';
import { shrinkTextures, textureScaleForModel } from './world-texture-shrink';
import { attachPlantBend } from './world-plant-bend.plugin';
import { createPlantCardTemplates, plantCardModels } from './world-plant-cards.view';
import {
  FOLIAGE_BY_MATERIAL,
  NATURE_KIT_CATALOG,
  type NatureModel,
  TREE_LEAF_SUFFIX,
  natureModelUrl,
} from './world-nature-kit.catalog';
import { SCENERY_KINDS, type SceneryKind } from './world-scenery.model';
import { MEIO_MAX_RING, type SceneryDetail, type TreeFileTier } from './world-scenery-detail.model';
import { distinctTreeSlots, weightedTreeSlots } from './world-tree-age.model';
import {
  type FoliageLook,
  type ProceduralTreeMode,
  readProceduralTreeMode,
} from './world-tree-procedural.model';
import { buildProceduralTreeTemplate } from './world-tree-procedural.view';
import {
  type NatureKit,
  disposeReplacedMaterials,
  disposeUniqueMeshes,
  firstRejection,
} from './world-nature-kit.util';

export {
  type NatureKit,
  type NatureKitTemplates,
  disposeNatureKit,
  natureWarmTargets,
} from './world-nature-kit.util';
import { markNatureGlow } from './world-night-glow.model';
export { NATURE_KIT_CATALOG, natureModelUrl } from './world-nature-kit.catalog';

const NATURE_LOOK = {
  EMISSIVE: 0x595959,
  DIRECT_INTENSITY: 1.1,
} as const;

export type NatureContainerLoader = (url: string, scene: Scene) => Promise<AssetContainer>;

const loadNatureContainer: NatureContainerLoader = (url, scene) => {
  ensureSelfHostedDraco();
  ensureSelfHostedKtx2();
  return LoadAssetContainerAsync(url, scene, { pluginExtension: '.glb' });
};

function foliagePaletteFor(model: NatureModel, material: Material): FoliagePalette | null {
  if (material.name.endsWith(TREE_LEAF_SUFFIX)) return model.foliage ?? null;
  const match = FOLIAGE_BY_MATERIAL.find(([prefix]) => material.name.startsWith(prefix));
  if (!match) return null;
  return model.foliage ?? match[1];
}

function dressPrimitive(
  scene: Scene,
  model: NatureModel,
  primitive: Mesh,
  fileTier: TreeFileTier,
): void {
  const material = primitive.material;
  if (!material) return;
  if (model.painted && material instanceof PBRMaterial) {
    primitive.material = createPaintedFoliageMaterial(
      scene,
      `${model.file}-${material.name}`,
      material.albedoTexture,
      model.heightM,
      model.albedoGain,
      { opaqueFar: fileTier === 'lite' || fileTier === 'far' },
    );
    return;
  }
  const palette = foliagePaletteFor(model, material);
  if (!palette || !(material instanceof PBRMaterial)) {
    brighten(material, model);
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

/** Mesmo acabamento das plantas do Tripo: luz direta, brilho da própria cor e curvatura. */
function dressNatureLook(material: PBRMaterial, tint?: NatureModel['tint']): void {
  material.backFaceCulling = false;
  material.environmentIntensity = 0;
  material.directIntensity = NATURE_LOOK.DIRECT_INTENSITY;
  const glow = color3FromHexInt(NATURE_LOOK.EMISSIVE);
  if (tint) {
    // A cor entra na luz e no brilho próprio (o brilho usa a mesma textura).
    material.albedoColor = new Color3(...tint);
    glow.multiplyInPlace(material.albedoColor);
  }
  markNatureGlow(material, glow);
  material.emissiveTexture = material.albedoTexture;
}

function brighten(material: Material | null, model: NatureModel): void {
  if (!(material instanceof PBRMaterial)) return;
  dressNatureLook(material, model.tint);
  attachNatureReveal(material);
  if (model.bends) attachPlantBend(material, model.heightM);
  attachPlanetCurvature(material);
  material.freeze();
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

function standUpright(mesh: Mesh, heightM: number, slim = 1): void {
  const bounds = mesh.getBoundingInfo().boundingBox;
  const scale = heightM / Math.max(bounds.maximum.y - bounds.minimum.y, Number.EPSILON);
  const center = bounds.center;
  const wide = scale * slim;
  mesh.position.set(-center.x * wide, -bounds.minimum.y * scale, -center.z * wide);
  mesh.scaling.set(wide, scale, wide);
  mesh.bakeCurrentTransformIntoVertices();
}

async function loadTemplate(
  scene: Scene,
  model: NatureModel,
  [tier, loadContainer, textureScale = 1]: readonly [TreeFileTier, NatureContainerLoader, number?],
): Promise<Mesh> {
  if (scene.isDisposed) throw new Error(`Cena descartada ao carregar ${model.file}.`);
  const container = await loadContainer(natureModelUrl(model, tier), scene);
  if (scene.isDisposed) {
    container.dispose();
    throw new Error(`Cena descartada após carregar ${model.file}.`);
  }
  container.addAllToScene();
  await shrinkTextures(container.textures, textureScale);
  const primitives = bakedPrimitives(container);
  const originals = primitives.map((primitive) => primitive.material);
  for (const primitive of primitives) dressPrimitive(scene, model, primitive, tier);
  disposeReplacedMaterials(
    originals,
    primitives.map((primitive) => primitive.material),
  );
  const merged = Mesh.MergeMeshes(primitives, true, true, undefined, false, true);
  if (!merged) {
    const createdMats = new Set(primitives.flatMap((primitive) => primitive.material ?? []));
    for (const primitive of primitives) if (!primitive.isDisposed()) primitive.dispose(true);
    for (const material of createdMats) material.dispose(false, false);
    container.dispose();
    throw new Error(`Modelo de natureza vazio: ${model.file}.`);
  }
  standUpright(merged, model.heightM, model.slim);
  const leafy = attachLeafShell(scene, merged, [model.file, tier, model.heightM]);
  leafy.name = model.file;
  leafy.isVisible = false;
  leafy.setEnabled(false);
  leafy.isPickable = false;
  for (const mesh of container.meshes) if (!mesh.isDisposed()) mesh.dispose(true);
  for (const node of container.transformNodes) node.dispose();
  return leafy;
}

function catalogFrom(pick: (model: NatureModel) => Mesh): Record<SceneryKind, readonly Mesh[]> {
  const group = {} as Record<SceneryKind, readonly Mesh[]>;
  for (const kind of SCENERY_KINDS)
    group[kind] = NATURE_KIT_CATALOG[kind].map((model) => pick(model));
  return group;
}

/**
 * Modo de teste das árvores procedurais (doc 36 §6): a lista do sorteio vira broto, muda,
 * jovem, adulta, alta, velha, emergente e gigante na proporção natural, cada fase com
 * forma própria, para cada versão de distância usada.
 */
function proceduralTreeLists(
  scene: Scene,
  tiers: readonly TreeFileTier[],
  look: FoliageLook | null,
): Map<TreeFileTier, Mesh[]> {
  const distinct = distinctTreeSlots();
  const weighted = weightedTreeSlots(distinct);
  return new Map(
    tiers.map((tier) => {
      const built = new Map(
        distinct.map((slot) => [
          slot,
          buildProceduralTreeTemplate(scene, { ...slot, heightM: slot.age.heightM, tier, look }),
        ]),
      );
      return [tier, weighted.map((slot) => built.get(slot) as Mesh)];
    }),
  );
}

/**
 * Plantas pequenas de longe viram cartazes assados (ver `world-plant-cards.view.ts`): o arquivo
 * `-far` delas nem é baixado, e o cartaz ocupa o lugar dele no grupo de longe.
 */
function plantCardPlan(byDetail: Readonly<Record<SceneryDetail, TreeFileTier>>): {
  readonly replaces: (fileTier: TreeFileTier, model: NatureModel) => boolean;
  readonly addTo: (scene: Scene, loaded: Map<TreeFileTier, Map<NatureModel, Mesh>>) => void;
} {
  const cardTier = byDetail.longe === byDetail.meio ? null : byDetail.longe;
  const models = cardTier ? plantCardModels() : new Set<NatureModel>();
  return {
    replaces: (fileTier, model) => fileTier === cardTier && models.has(model),
    addTo: (scene, loaded) => {
      if (!cardTier) return;
      const templates = createPlantCardTemplates(scene, models, (material) => {
        dressNatureLook(material);
        attachPlanetCurvature(material);
        material.freeze();
      });
      for (const [model, card] of templates) loaded.get(cardTier)?.set(model, card);
    },
  };
}

/** Os arbustos `-far` têm 114–210 tris ocos; longe continua usando a malha de `meio`. */
const BUSH_MODELS = new Set<NatureModel>(NATURE_KIT_CATALOG.bush);

function skipFarBush(
  fileTier: TreeFileTier,
  model: NatureModel,
  byDetail: Readonly<Record<SceneryDetail, TreeFileTier>>,
): boolean {
  return (
    fileTier === 'far' &&
    byDetail.longe === 'far' &&
    byDetail.meio !== 'far' &&
    (BUSH_MODELS.has(model) || model.file.includes('arbusto'))
  );
}

/** Carrega o tier do aparelho para tudo e, só para as árvores pintadas, os tiers de perto e longe. */
export async function loadNatureKit(
  scene: Scene,
  tier: HardwareTier,
  loadContainer: NatureContainerLoader = loadNatureContainer,
  full: boolean = WORLD_FULL_DETAIL,
  procedural: ProceduralTreeMode | null = readProceduralTreeMode(globalThis.location?.search ?? ''),
): Promise<NatureKit> {
  const swapped = new Set(procedural ? NATURE_KIT_CATALOG.tree : []);
  const models = [...new Set(Object.values(NATURE_KIT_CATALOG).flat())].filter(
    (model) => !swapped.has(model),
  );
  const byDetail = treeFilesByDetail(tier, full);
  const fileTiers = [...new Set([tier, byDetail.perto, byDetail.meio, byDetail.longe])];
  const loaded = new Map(fileTiers.map((fileTier) => [fileTier, new Map<NatureModel, Mesh>()]));
  const cards = plantCardPlan(byDetail);
  const jobs = [...loaded].flatMap(([fileTier, meshes]) =>
    models
      .filter((model) => fileTier === tier || model.painted || model.tiered)
      .filter((model) => !cards.replaces(fileTier, model))
      .filter((model) => !skipFarBush(fileTier, model, byDetail))
      .map(async (model) =>
        meshes.set(
          model,
          await loadTemplate(scene, model, [
            fileTier,
            loadContainer,
            textureScaleForModel(tier, fileTier, model.heightM),
          ]),
        ),
      ),
  );
  const failure = firstRejection(await Promise.allSettled(jobs));
  if (failure) {
    for (const meshes of loaded.values()) disposeUniqueMeshes(meshes.values());
    throw failure.reason;
  }
  cards.addTo(scene, loaded);
  const treeTiers = [...new Set([byDetail.perto, byDetail.meio, byDetail.longe])];
  const trees = procedural ? proceduralTreeLists(scene, treeTiers, procedural.look) : null;
  const tierBase = loaded.get(tier) as Map<NatureModel, Mesh>;
  const groupFor = (fileTier: TreeFileTier, fallback?: ReadonlyMap<NatureModel, Mesh>) => {
    const meshes = loaded.get(fileTier);
    const group = catalogFrom(
      (model) => (meshes?.get(model) ?? fallback?.get(model) ?? tierBase.get(model)) as Mesh,
    );
    const swappedTrees = trees?.get(fileTier);
    return swappedTrees ? { ...group, tree: swappedTrees } : group;
  };
  const meioGroup = groupFor(byDetail.meio);
  const meioMeshes = loaded.get(byDetail.meio);
  const kit: NatureKit = {
    ...meioGroup,
    close: byDetail.perto === byDetail.meio ? undefined : groupFor(byDetail.perto),
    lod: byDetail.longe === byDetail.meio ? undefined : groupFor(byDetail.longe, meioMeshes),
    meioMaxRing: MEIO_MAX_RING[tier],
    fullDetail: full,
  };
  return kit;
}
