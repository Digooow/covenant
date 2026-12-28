import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { attachPlanetCurvature } from './world-curvature.model';
import { NATURE_KIT_CATALOG, type NatureModel } from './world-nature-kit.catalog';
import { attachPlantGroundTone } from './world-plant-ground-tone.plugin';
import { createPlantCardTemplates, plantCardModels } from './world-plant-cards.view';
import type { SceneryDetail, TreeFileTier } from './world-scenery-detail.model';
import type { SceneryKind } from './world-scenery.model';
import type { ProceduralTreeMode } from './world-tree-procedural.model';
import { buildStylizedTreeMaps } from './world-stylized-tree.view';

export function buildPlantCardPlan(
  byDetail: Readonly<Record<SceneryDetail, TreeFileTier>>,
  dress: (material: PBRMaterial) => void,
): {
  readonly replaces: (fileTier: TreeFileTier, model: NatureModel) => boolean;
  readonly addTo: (scene: Scene, loaded: Map<TreeFileTier, Map<NatureModel, Mesh>>) => void;
} {
  const cardTier = byDetail.longe === byDetail.meio ? null : byDetail.longe;
  const models = cardTier ? plantCardModels() : new Set<NatureModel>();
  return {
    replaces: (fileTier, model) => fileTier === cardTier && models.has(model),
    addTo: (scene, loaded) => {
      if (!cardTier) return;
      const templates = createPlantCardTemplates(scene, models, (material, ground) => {
        dress(material);
        if (ground) attachPlantGroundTone(material, ground);
        attachPlanetCurvature(material);
        material.freeze();
      });
      for (const [model, card] of templates) loaded.get(cardTier)?.set(model, card);
    },
  };
}

export function swappedModelsFor(
  procedural: ProceduralTreeMode | null,
  useStylized: boolean,
): Set<NatureModel> {
  if (procedural) return new Set(NATURE_KIT_CATALOG.tree);
  if (useStylized) return new Set([...NATURE_KIT_CATALOG.tree, ...NATURE_KIT_CATALOG.pine]);
  return new Set();
}

export function resolveGroupTrees(
  group: Record<SceneryKind, readonly Mesh[]>,
  fileTier: TreeFileTier,
  styled: ReturnType<typeof buildStylizedTreeMaps> | null,
  trees: Map<TreeFileTier, Mesh[]> | null,
): Record<SceneryKind, readonly Mesh[]> {
  if (styled) {
    return {
      ...group,
      tree: styled.trees.get(fileTier) ?? group.tree,
      pine: styled.pines.get(fileTier) ?? group.pine,
    };
  }
  const swappedTrees = trees?.get(fileTier);
  return swappedTrees ? { ...group, tree: swappedTrees } : group;
}

export function buildStyledIfNeeded(
  scene: Scene,
  tiers: readonly TreeFileTier[],
  useStylized: boolean,
): ReturnType<typeof buildStylizedTreeMaps> | null {
  if (!useStylized) return null;
  return buildStylizedTreeMaps(scene, tiers, NATURE_KIT_CATALOG.tree, NATURE_KIT_CATALOG.pine);
}
