import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import type { Material } from '@babylonjs/core/Materials/material';
import { MultiMaterial } from '@babylonjs/core/Materials/multiMaterial';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { createBatchMesh } from './world-scenery-batch-mesh';
import type { SceneryDetail } from './world-scenery-detail.model';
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
  disposeUniqueMeshes(all);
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
    if (!mesh.isDisposed()) mesh.geometry?.clearCachedData();
  }
}

/** Uma malha de lote escondida por modelo de cada bioma, com uma instância, para compilar o efeito. */
export function natureWarmTargets(kit: NatureKit): ShaderWarmTarget[] {
  const templates = new Set<Mesh>();
  for (const group of natureKitGroups(kit)) {
    for (const kind of SCENERY_KINDS) for (const mesh of group[kind]) templates.add(mesh);
  }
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

function subMaterialsOf(material: Material | null): (Material | null)[] {
  if (!material) return [];
  return material instanceof MultiMaterial ? material.subMaterials : [material];
}

/** `leafTexture` = textura do modelo; nos cachos de folhas a dele vem em `tintTexture`. */
const MODEL_TEXTURE_SLOTS = ['leafTexture', 'tintTexture'] as const;
type ModelTextureSlot = (typeof MODEL_TEXTURE_SLOTS)[number];

function readShaderTexture(material: ShaderMaterial, slot: ModelTextureSlot): BaseTexture | null {
  const textures = Reflect.get(material, '_textures') as
    Record<string, BaseTexture | undefined> | undefined;
  return textures?.[slot] ?? null;
}

function replaceDuplicatePairTexture(
  pertoMat: Material | null,
  meioMat: Material | null,
  doomed: Set<BaseTexture>,
  inUse: Set<BaseTexture>,
): void {
  if (!pertoMat || !meioMat) return;
  if (pertoMat instanceof PBRMaterial && meioMat instanceof PBRMaterial) {
    const shared = pertoMat.albedoTexture;
    const dup = meioMat.albedoTexture;
    if (!shared) return;
    inUse.add(shared);
    if (!dup || dup === shared) return;
    meioMat.albedoTexture = shared;
    if (meioMat.emissiveTexture === dup) meioMat.emissiveTexture = shared;
    doomed.add(dup);
    return;
  }
  if (pertoMat instanceof ShaderMaterial && meioMat instanceof ShaderMaterial) {
    for (const slot of MODEL_TEXTURE_SLOTS) {
      replaceDuplicateShaderTexture([pertoMat, meioMat], slot, doomed, inUse);
    }
  }
}

function replaceDuplicateShaderTexture(
  [pertoMat, meioMat]: readonly [ShaderMaterial, ShaderMaterial],
  slot: ModelTextureSlot,
  doomed: Set<BaseTexture>,
  inUse: Set<BaseTexture>,
): void {
  const shared = readShaderTexture(pertoMat, slot);
  const dup = readShaderTexture(meioMat, slot);
  if (!shared) return;
  inUse.add(shared);
  if (!dup || dup === shared) return;
  meioMat.setTexture(slot, shared);
  doomed.add(dup);
}

/**
 * Compartilha as texturas do tier `perto` (`-ultra`) com os materiais do tier `meio` (`-lite`)
 * do mesmo modelo, descartando as cópias redundantes em VRAM (MEL-85).
 */
export function deduplicateNatureLodTextures(
  pertoMeshes: ReadonlyMap<unknown, Mesh> | undefined,
  meioMeshes: ReadonlyMap<unknown, Mesh> | undefined,
): void {
  if (!pertoMeshes || !meioMeshes || pertoMeshes === meioMeshes) return;
  const doomed = new Set<BaseTexture>();
  const inUse = new Set<BaseTexture>();
  for (const [model, meioMesh] of meioMeshes) {
    const pertoMesh = pertoMeshes.get(model);
    if (!pertoMesh || pertoMesh === meioMesh) continue;
    const pertoSubs = subMaterialsOf(pertoMesh.material);
    const meioSubs = subMaterialsOf(meioMesh.material);
    const count = Math.min(pertoSubs.length, meioSubs.length);
    for (let i = 0; i < count; i += 1) {
      replaceDuplicatePairTexture(pertoSubs[i] ?? null, meioSubs[i] ?? null, doomed, inUse);
    }
  }
  for (const tex of doomed) {
    if (!inUse.has(tex)) tex.dispose();
  }
}
