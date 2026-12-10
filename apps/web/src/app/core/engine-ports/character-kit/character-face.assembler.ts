import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import {
  ATLAS_SKIN_ROWS,
  type AtlasCell,
  type CharacterKitFaceLoadout,
} from '@covenant/shared';
import { unprefixedName } from './character-kit.rig';

/** Malhas da cabeça antiga do corpo-base, escondidas quando o rosto modular entra. */
export const BODY_HEAD_MESHES: ReadonlySet<string> = new Set(['Body_head', 'Eyes', 'Eyebrows']);

const ATLAS_COLUMNS = 4;
const ATLAS_ROWS = 32;
const PUPIL_ROW = 0;
const SCLERA_ROW = 20;
const EYEBALL_PREFIX = 'globo_ocular';
const BROW_PREFIX = 'sobrancelha';
const SKIN_ROWS: ReadonlySet<number> = new Set(ATLAS_SKIN_ROWS);

type RowRemap = (row: number, column: number) => AtlasCell | null;

function cellOf(u: number, v: number): AtlasCell {
  const column = Math.min(ATLAS_COLUMNS - 1, Math.max(0, Math.floor(u * ATLAS_COLUMNS)));
  const row = Math.min(ATLAS_ROWS - 1, Math.max(0, Math.floor(v * ATLAS_ROWS)));
  return [row, column];
}

function cellCenter([row, column]: AtlasCell): readonly [number, number] {
  return [(column + 0.5) / ATLAS_COLUMNS, (row + 0.5) / ATLAS_ROWS];
}

/** Troca o quadrado de cor de cada vértice no UV (a geometria passa a ser só desta malha). */
export function remapAtlasCells(mesh: Mesh, remap: RowRemap): void {
  const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
  if (!uvs) return;
  mesh.makeGeometryUnique();
  for (let index = 0; index < uvs.length; index += 2) {
    const [row, column] = cellOf(uvs[index] ?? 0, uvs[index + 1] ?? 0);
    const target = remap(row, column);
    if (!target) continue;
    const [u, v] = cellCenter(target);
    uvs[index] = u;
    uvs[index + 1] = v;
  }
  mesh.setVerticesData(VertexBuffer.UVKind, uvs, true);
}

function remapFor(name: string, face: CharacterKitFaceLoadout): RowRemap {
  if (name.startsWith(BROW_PREFIX)) return () => face.browCell;
  if (name.startsWith(EYEBALL_PREFIX)) {
    return (row, column) =>
      row === PUPIL_ROW || row === SCLERA_ROW ? null : [face.irisRow, column];
  }
  return (row, column) => (SKIN_ROWS.has(row) ? [face.skinRow, column] : null);
}

function applyMorphs(mesh: AbstractMesh, face: CharacterKitFaceLoadout): void {
  const manager = mesh.morphTargetManager;
  if (!manager) return;
  const weights: Readonly<Record<string, number>> = face.morphs;
  for (let index = 0; index < manager.numTargets; index += 1) {
    const target = manager.getTarget(index);
    target.influence = weights[target.name] ?? 0;
  }
}

/** Pinta pele, íris e sobrancelha pelo atlas e aplica o formato de rosto escolhido. */
export function applyCharacterFace(
  meshes: readonly AbstractMesh[],
  face: CharacterKitFaceLoadout,
): void {
  for (const mesh of meshes) {
    if (mesh instanceof Mesh) remapAtlasCells(mesh, remapFor(unprefixedName(mesh.name), face));
    applyMorphs(mesh, face);
  }
}

export function hideBodyHead(meshes: readonly AbstractMesh[]): void {
  for (const mesh of meshes) {
    if (BODY_HEAD_MESHES.has(unprefixedName(mesh.name))) mesh.setEnabled(false);
  }
}
