import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { HardwareTier } from '@covenant/shared';
import { NATURE_KIT_CATALOG, type NatureModel } from '../services/world-nature-kit.catalog';
import {
  type NatureKit,
  disposeUniqueMeshes,
  firstRejection,
} from '../services/world-nature-kit.util';
import { loadNatureKit, loadTemplate } from '../services/world-nature-kit.view';
import type { TreeFileTier } from '../services/world-scenery-detail.model';
import { textureScaleForModel } from '../services/world-texture-shrink';
import { bushShells } from './gpu-bush-shell.util';

/** Uma versão a mais: o arquivo e quantos cachos de folha a copa leva. */
interface ExtraLevel {
  readonly file: TreeFileTier;
  readonly foliage: TreeFileTier;
}

/**
 * Entre o arquivo `-lite` (15 mil triângulos) e o `-far` (~700) falta um degrau nas árvores: a
 * malha de longe com mais folhas preenche, sem arquivo novo.
 */
const TREE_EXTRAS: readonly ExtraLevel[] = [
  { file: 'lite', foliage: 'lite' },
  { file: 'far', foliage: 'balanced' },
];
/** Nas plantas o cartaz tomava o lugar do `-far`; aqui a malha dele volta para o meio do caminho. */
const PLANT_EXTRAS: readonly ExtraLevel[] = [
  { file: 'lite', foliage: 'lite' },
  { file: 'far', foliage: 'far' },
];
/** O `-far` de alguns arbustos é oco: depois do `-lite` vem uma casca feita das folhas dele. */
const BUSH_EXTRAS: readonly ExtraLevel[] = [{ file: 'lite', foliage: 'lite' }];
const BUSHES = new Set<NatureModel>(NATURE_KIT_CATALOG.bush);

const isBush = (model: NatureModel): boolean => BUSHES.has(model) || model.file.includes('arbusto');

function extrasOf(model: NatureModel): readonly ExtraLevel[] {
  if (model.painted) return TREE_EXTRAS;
  if (!model.tiered) return [];
  return isBush(model) ? BUSH_EXTRAS : PLANT_EXTRAS;
}

export interface NatureLoaders {
  readonly kit: typeof loadNatureKit;
  readonly template: typeof loadTemplate;
}
const GAME_LOADERS: NatureLoaders = { kit: loadNatureKit, template: loadTemplate };

async function loadExtras(
  scene: Scene,
  tier: HardwareTier,
  load: NatureLoaders['template'],
): Promise<ReadonlyMap<NatureModel, readonly Mesh[]>> {
  const models = [...new Set(Object.values(NATURE_KIT_CATALOG).flat())];
  const loaded = new Map<NatureModel, Mesh[]>();
  const jobs = models.flatMap((model) =>
    extrasOf(model).map(async ({ file, foliage }) => {
      const scale = textureScaleForModel(tier, file, model.heightM);
      const mesh = await load(scene, model, [file, undefined, scale, foliage]);
      const siblings = loaded.get(model) ?? [];
      const shells = isBush(model) ? bushShells(mesh) : [];
      loaded.set(model, [...siblings, mesh, ...shells]);
    }),
  );
  const failure = firstRejection(await Promise.allSettled(jobs));
  if (!failure) return loaded;
  disposeUniqueMeshes([...loaded.values()].flat());
  throw failure.reason;
}

/** O kit de sempre com as versões a mais que a escolha por tamanho na tela usa. */
export async function loadGpuNatureKit(
  scene: Scene,
  tier: HardwareTier,
  load: NatureLoaders = GAME_LOADERS,
): Promise<NatureKit> {
  const [kit, extraLevels] = await Promise.all([
    load.kit(scene, tier),
    loadExtras(scene, tier, load.template),
  ]);
  return { ...kit, extraLevels };
}
