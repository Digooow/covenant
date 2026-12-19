import type { Material } from '@babylonjs/core/Materials/material';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { clampRevealRange, treeRevealRange } from './world-atmosphere.model';
import { NATURE_FADE_RANGES_M } from './world-nature-kit.catalog';
import { setNatureRevealRange } from './world-nature-reveal.plugin';
import { SCENERY_KINDS, type SceneryKind } from './world-scenery.model';

export type NatureKitTemplates = Readonly<Record<SceneryKind, readonly Mesh[]>>;

export interface NatureKit extends NatureKitTemplates {
  readonly lod?: NatureKitTemplates;
}

export function disposeUniqueMeshes(meshes: Iterable<Mesh>): void {
  const unique = new Set<Mesh>(meshes);
  for (const mesh of unique) {
    if (!mesh.isDisposed()) mesh.dispose(false, true);
  }
}

/**
 * Descarta os materiais PBR do glTF que a folhagem substituiu. As texturas
 * ficam: a albedo segue em uso pelo material novo e some quando o template
 * for descartado.
 */
export function disposeReplacedMaterials(
  originals: Iterable<Material | null>,
  inUse: Iterable<Material | null>,
): void {
  const used = new Set(inUse);
  for (const material of new Set(originals)) {
    if (material && !used.has(material)) material.dispose(false, false);
  }
}

/**
 * Espera todos os carregamentos antes de decidir: com `Promise.all`, os
 * templates que terminavam depois da primeira falha nunca eram descartados.
 */
export function firstRejection(
  results: readonly PromiseSettledResult<unknown>[],
): PromiseRejectedResult | undefined {
  return results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
}

export function disposeNatureKit(kit: NatureKit): void {
  const all: Mesh[] = [];
  for (const kind of SCENERY_KINDS) {
    all.push(...kit[kind]);
    if (kit.lod) all.push(...kit.lod[kind]);
  }
  disposeUniqueMeshes(all);
}

const WARMUP_IDENTITY_MATRIX = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

export function warmNatureKitShaders(scene: Scene, kit: NatureKit): void {
  if (scene.isDisposed || scene.getEngine().name === 'NullEngine') return;
  const templates = new Set<Mesh>();
  for (const kind of SCENERY_KINDS) {
    for (const mesh of kit[kind]) templates.add(mesh);
    if (kit.lod) {
      for (const mesh of kit.lod[kind]) templates.add(mesh);
    }
  }
  for (const template of templates) {
    if (template.isDisposed() || !template.material) continue;
    template.thinInstanceSetBuffer('matrix', WARMUP_IDENTITY_MATRIX, 16, true);
    for (const subMesh of template.subMeshes) {
      subMesh.getMaterial()?.isReadyForSubMesh(template, subMesh, true);
    }
    template.thinInstanceSetBuffer('matrix', null);
  }
}

/** Tipos que aparecem na faixa das árvores (altos ou sem faixa própria no catálogo). */
const TREE_REVEAL_KINDS: ReadonlySet<SceneryKind> = new Set([
  'tree',
  'pine',
  'deadTree',
  'rock',
  'boulder',
]);

/**
 * Encaixa toda a natureza no limite seguro do streaming: árvores e pedras se
 * dissolvem na faixa que termina em `revealM`, e as faixas menores do catálogo
 * (arbusto, samambaia, grama) nunca passam desse limite.
 */
export function applyNatureReveal(kit: NatureKit, revealM: number): void {
  const [treeStartM, treeEndM] = treeRevealRange(revealM);
  const applyGroup = (group: NatureKitTemplates) => {
    for (const kind of SCENERY_KINDS) {
      const catalog = NATURE_FADE_RANGES_M[kind];
      const [startM, endM] = TREE_REVEAL_KINDS.has(kind)
        ? [treeStartM, treeEndM]
        : clampRevealRange(catalog ?? [treeStartM, treeEndM], revealM);
      for (const mesh of group[kind]) setNatureRevealRange(mesh.material, startM, endM);
    }
  };
  applyGroup(kit);
  if (kit.lod) applyGroup(kit.lod);
}
