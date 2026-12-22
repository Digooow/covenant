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
  createFoliageMaterial,
  createPaintedFoliageMaterial,
} from './world-foliage.material';
import { attachPlanetCurvature } from './world-curvature.model';
import { attachNatureReveal, setNatureRevealRange } from './world-nature-reveal.plugin';
import {
  FOLIAGE_BY_MATERIAL,
  NATURE_FADE_RANGES_M,
  NATURE_KIT_CATALOG,
  type NatureModel,
  TREE_LEAF_SUFFIX,
  natureModelUrl,
} from './world-nature-kit.catalog';
import { SCENERY_KINDS, type SceneryKind } from './world-scenery.model';
import {
  MEIO_MAX_RING,
  TREE_FILE_TIER_BY_DETAIL,
  type TreeFileTier,
} from './world-scenery-detail.model';
import {
  type NatureKit,
  disposeReplacedMaterials,
  disposeUniqueMeshes,
  firstRejection,
  natureKitGroups,
} from './world-nature-kit.util';

export {
  type NatureKit,
  type NatureKitTemplates,
  applyNatureReveal,
  disposeNatureKit,
  warmNatureKitShaders,
} from './world-nature-kit.util';
export { NATURE_KIT_CATALOG, natureModelUrl } from './world-nature-kit.catalog';

const NATURE_LOOK = {
  EMISSIVE: 0x595959,
  DIRECT_INTENSITY: 1.1,
} as const;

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
  attachNatureReveal(material);
  attachPlanetCurvature(material);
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
  [tier, loadContainer]: readonly [TreeFileTier, NatureContainerLoader],
): Promise<Mesh> {
  if (scene.isDisposed) throw new Error(`Cena descartada ao carregar ${model.file}.`);
  const container = await loadContainer(natureModelUrl(model, tier), scene);
  if (scene.isDisposed) {
    container.dispose();
    throw new Error(`Cena descartada após carregar ${model.file}.`);
  }
  container.addAllToScene();
  const primitives = bakedPrimitives(container);
  const originals = primitives.map((primitive) => primitive.material);
  for (const primitive of primitives) dressPrimitive(scene, model, primitive);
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
  standUpright(merged, model.heightM);
  merged.name = model.file;
  merged.isVisible = false;
  merged.setEnabled(false);
  merged.isPickable = false;
  for (const mesh of container.meshes) if (!mesh.isDisposed()) mesh.dispose(true);
  for (const node of container.transformNodes) node.dispose();
  return merged;
}

function catalogFrom(pick: (model: NatureModel) => Mesh): Record<SceneryKind, readonly Mesh[]> {
  const group = {} as Record<SceneryKind, readonly Mesh[]>;
  for (const kind of SCENERY_KINDS)
    group[kind] = NATURE_KIT_CATALOG[kind].map((model) => pick(model));
  return group;
}

/** Carrega o tier do aparelho para tudo e, só para as árvores pintadas, os tiers de perto e longe. */
export async function loadNatureKit(
  scene: Scene,
  tier: HardwareTier,
  loadContainer: NatureContainerLoader = loadNatureContainer,
): Promise<NatureKit> {
  const models = [...new Set(Object.values(NATURE_KIT_CATALOG).flat())];
  const byDetail = TREE_FILE_TIER_BY_DETAIL[tier];
  const fileTiers = [...new Set([tier, byDetail.perto, byDetail.meio, byDetail.longe])];
  const loaded = new Map(fileTiers.map((fileTier) => [fileTier, new Map<NatureModel, Mesh>()]));
  const jobs = [...loaded].flatMap(([fileTier, meshes]) =>
    models
      .filter((model) => fileTier === tier || model.painted)
      .map(async (model) =>
        meshes.set(model, await loadTemplate(scene, model, [fileTier, loadContainer])),
      ),
  );
  const failure = firstRejection(await Promise.allSettled(jobs));
  if (failure) {
    for (const meshes of loaded.values()) disposeUniqueMeshes(meshes.values());
    throw failure.reason;
  }
  const tierBase = loaded.get(tier) as Map<NatureModel, Mesh>;
  const groupFor = (fileTier: TreeFileTier) => {
    const meshes = loaded.get(fileTier);
    return catalogFrom((model) => (meshes?.get(model) ?? tierBase.get(model)) as Mesh);
  };
  const kit: NatureKit = {
    ...groupFor(byDetail.meio),
    close: byDetail.perto === byDetail.meio ? undefined : groupFor(byDetail.perto),
    lod: byDetail.longe === byDetail.meio ? undefined : groupFor(byDetail.longe),
    meioMaxRing: MEIO_MAX_RING[tier],
  };
  for (const [kind, [startM, endM]] of Object.entries(NATURE_FADE_RANGES_M)) {
    for (const group of natureKitGroups(kit)) {
      for (const mesh of group[kind as SceneryKind])
        setNatureRevealRange(mesh.material, startM, endM);
    }
  }
  return kit;
}
