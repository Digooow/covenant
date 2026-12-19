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
  type NatureKit,
  type NatureKitTemplates,
  disposeReplacedMaterials,
  disposeUniqueMeshes,
  firstRejection,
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
  [tier, loadContainer]: readonly [HardwareTier, NatureContainerLoader],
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
    container.dispose();
    throw new Error(`Modelo de natureza vazio: ${model.file}.`);
  }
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

  const failure = firstRejection(
    await Promise.allSettled([
      ...models.map(async (model) =>
        templates.set(model, await loadTemplate(scene, model, [tier, loadContainer])),
      ),
      ...paintedModels.map(async (model) =>
        lodTemplates.set(model, await loadTemplate(scene, model, [lodTier, loadContainer])),
      ),
    ]),
  );
  if (failure) {
    disposeUniqueMeshes(templates.values());
    disposeUniqueMeshes(lodTemplates.values());
    throw failure.reason;
  }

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
    for (const mesh of kit[kind as SceneryKind]) setNatureRevealRange(mesh.material, startM, endM);
    for (const mesh of lod[kind as SceneryKind]) setNatureRevealRange(mesh.material, startM, endM);
  }
  if (paintedModels.length > 0) kit.lod = lod;
  return kit;
}
