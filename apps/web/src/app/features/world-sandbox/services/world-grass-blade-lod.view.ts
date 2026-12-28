import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { type BladeLodRanges, type IndexRange, bladeLodAt } from './world-grass-blade-lod.model';

interface LodEntry {
  readonly ranges: BladeLodRanges;
  current: IndexRange;
}

/** A câmera anda isto (m) antes de os setores conferirem a distância de novo. */
const RECHECK_M = 2;

interface SceneLods {
  readonly entries: Map<Mesh, LodEntry>;
  readonly lastEye: Vector3;
  dirty: boolean;
}

const SCENE_LODS = new WeakMap<Scene, SceneLods>();

function applyRange(mesh: Mesh, range: IndexRange): void {
  const part = mesh.subMeshes[0];
  if (!part) return;
  part.indexStart = range.start;
  part.indexCount = range.count;
}

function refresh(lods: SceneLods, eye: Vector3): void {
  if (!lods.dirty && Vector3.DistanceSquared(eye, lods.lastEye) < RECHECK_M * RECHECK_M) return;
  lods.lastEye.copyFrom(eye);
  lods.dirty = false;
  for (const [mesh, entry] of lods.entries) {
    const { centerWorld, radiusWorld } = mesh.getBoundingInfo().boundingSphere;
    const nearest = Vector3.Distance(eye, centerWorld) - radiusWorld;
    const next = bladeLodAt(entry.ranges, nearest, entry.current);
    if (next === entry.current) continue;
    entry.current = next;
    applyRange(mesh, next);
  }
}

function sceneLodsOf(scene: Scene): SceneLods {
  const known = SCENE_LODS.get(scene);
  if (known) return known;
  const lods: SceneLods = { entries: new Map(), lastEye: new Vector3(), dirty: true };
  SCENE_LODS.set(scene, lods);
  scene.onBeforeRenderObservable.add(() => {
    const eye = scene.activeCamera?.globalPosition;
    if (eye) refresh(lods, eye);
  });
  return lods;
}

/** O setor de grama passa a desenhar a malha do tamanho que a distância da câmera mostra. */
export function trackBladeLod(mesh: Mesh, scene: Scene, ranges: BladeLodRanges): void {
  const lods = sceneLodsOf(scene);
  lods.entries.set(mesh, { ranges, current: ranges.full });
  lods.dirty = true;
  applyRange(mesh, ranges.full);
  mesh.onDisposeObservable.addOnce(() => lods.entries.delete(mesh));
}

/** O setor mudou de lugar ou de tamanho: confere a distância dele no próximo quadro. */
export function touchBladeLods(scene: Scene): void {
  const lods = SCENE_LODS.get(scene);
  if (lods) lods.dirty = true;
}
