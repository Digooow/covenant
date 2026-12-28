import type { Material } from '@babylonjs/core/Materials/material';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { NATURE_KIT_CATALOG, type NatureModel } from './world-nature-kit.catalog';
import { createBatchMesh } from './world-scenery-batch-mesh';
import type { SceneryDetail, TreeFileTier } from './world-scenery-detail.model';
import { SCENERY_KINDS, type SceneryKind } from './world-scenery.model';
import { type ShaderWarmTarget, WARMUP_IDENTITY_MATRIX } from './world-shader-warmup';

export type NatureKitTemplates = Readonly<Record<SceneryKind, readonly Mesh[]>>;

/** Os modelos do próprio kit são o nível "meio"; `close` é o perto e `lod` o longe. */
export interface NatureKit extends NatureKitTemplates {
  readonly close?: NatureKitTemplates;
  readonly lod?: NatureKitTemplates;
  readonly meioMaxRing?: number;
  /**
   * Malha pelo tamanho na tela em todos os níveis (2026-12-25): de perto o Lite e o Equilibrado
   * usam os mesmos modelos do Ultra; o que eles cortam é o alcance da natureza e a câmera.
   */
  readonly fullDetail?: boolean;
  /** Versões a mais de cada modelo, usadas quando a placa escolhe a versão (doc 41). */
  readonly extraLevels?: ReadonlyMap<NatureModel, readonly Mesh[]>;
}

export function natureKitGroups(kit: NatureKit): NatureKitTemplates[] {
  return [kit, kit.close, kit.lod].filter((group): group is NatureKitTemplates => Boolean(group));
}

export function natureCatalogFor(kit: NatureKit, detail: SceneryDetail): NatureKitTemplates {
  if (detail === 'perto') return kit.close ?? kit;
  if (detail === 'longe') return kit.lod ?? kit;
  return kit;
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
  for (const group of natureKitGroups(kit)) {
    for (const kind of SCENERY_KINDS) all.push(...group[kind]);
  }
  for (const meshes of kit.extraLevels?.values() ?? []) all.push(...meshes);
  disposeUniqueMeshes(all);
}

/**
 * O cartaz das plantas já soltou a memória ao nascer. Soltar de novo zera a conta de triângulos e
 * o trigo, o capim e as flores somem além de uns 100 m.
 */
function isAlreadyReleased(mesh: Mesh): boolean {
  return mesh.getIndices()?.length === 0;
}

/**
 * Solta as cópias em memória JS dos vértices/índices dos templates do kit após medir as pegadas
 * sólidas e subir os buffers para a GPU; `createBatchMesh` compartilha apenas os buffers da GPU.
 */
export function releaseNatureKitCpuGeometry(kit: NatureKit): void {
  const unique = new Set<Mesh>();
  for (const group of natureKitGroups(kit)) {
    for (const kind of SCENERY_KINDS) for (const mesh of group[kind]) unique.add(mesh);
  }
  for (const mesh of unique) {
    if (mesh.isDisposed() || isAlreadyReleased(mesh)) continue;
    mesh.geometry?.clearCachedData();
  }
}

/** Uma malha de lote escondida por modelo de cada bioma, com uma instância, para compilar o efeito. */
export function natureWarmTargets(kit: NatureKit): ShaderWarmTarget[] {
  const templates = new Set<Mesh>();
  for (const group of natureKitGroups(kit)) {
    for (const kind of SCENERY_KINDS) for (const mesh of group[kind]) templates.add(mesh);
  }
  for (const meshes of kit.extraLevels?.values() ?? [])
    for (const mesh of meshes) templates.add(mesh);
  const targets: ShaderWarmTarget[] = [];
  for (const template of templates) {
    if (template.isDisposed() || !template.material) continue;
    const mesh = createBatchMesh(template, `${template.name}-warmup`);
    if (!mesh) continue;
    mesh.thinInstanceSetBuffer('matrix', WARMUP_IDENTITY_MATRIX.slice(), 16, true);
    mesh.isVisible = false;
    mesh.isPickable = false;
    targets.push({ mesh, release: () => mesh.dispose() });
  }
  return targets;
}

/** Os arbustos `-far` têm 114–210 tris ocos; longe continua usando a malha de `meio`. */
const BUSH_MODELS = new Set<NatureModel>(NATURE_KIT_CATALOG.bush);

export function skipFarBush(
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
