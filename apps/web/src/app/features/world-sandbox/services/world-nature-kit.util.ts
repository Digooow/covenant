import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { setFoliageFadeRange } from './world-foliage.material';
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

const TREE_FADE_KINDS: readonly SceneryKind[] = ['tree', 'pine', 'deadTree'];

export function applyTreeFadeRange(kit: NatureKit, startM: number, endM: number): void {
  const applyGroup = (group: NatureKitTemplates) => {
    for (const kind of TREE_FADE_KINDS) {
      for (const mesh of group[kind]) setFoliageFadeRange(mesh.material, startM, endM);
    }
  };
  applyGroup(kit);
  if (kit.lod) applyGroup(kit.lod);
}
