import { type TreeGeometry, emptyGeometry, pushVertex } from './world-tree-geometry.util';
import {
  CARD_KIND_CODE,
  type CardKindCode,
  TREE_MESH_RULES,
  cellUv,
} from './world-tree-mesh.model';
import type { TreeSkeleton } from './world-tree-skeleton.model';
import { UP, type Vec3, seededRandom } from './world-tree-vec.util';

/**
 * Folhas que caem da copa e folhas deitadas no chão debaixo da árvore (doc 36 §3). Fazem
 * parte da própria árvore: vão aonde ela vai, sem sistema de partículas nem corte por
 * distância, e a estação decide quantas aparecem.
 *
 * Folha caindo: os quatro cantos ficam no mesmo ponto (o lugar onde ela nasce na copa) e a
 * normal guarda o deslocamento do canto; o shader faz a queda, o giro e o desvio do vento.
 */
const CORNERS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

function pushQuadIndices(geo: TreeGeometry, base: number): void {
  geo.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/** Ordem invertida: a face de frente do card deitado olha para cima. */
function pushFloorQuadIndices(geo: TreeGeometry, base: number): void {
  geo.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
}

function twigTips(skeleton: TreeSkeleton): Vec3[] {
  const deepest = Math.max(...skeleton.branches.map((branch) => branch.level));
  return skeleton.branches
    .filter((branch) => branch.level === deepest)
    .map((branch) => branch.points.at(-1) ?? UP);
}

function pickCell(cells: readonly number[], rand: () => number): number {
  return cells[Math.floor(rand() * cells.length)] ?? 0;
}

function pushFallingLeaf(
  geo: TreeGeometry,
  at: Vec3,
  [cell, code]: readonly [number, CardKindCode],
  rand: () => number,
): void {
  const half = (TREE_MESH_RULES.fallSizeM * (0.8 + rand() * 0.4)) / 2;
  const [u0, v0, span] = cellUv(cell);
  const roll = rand();
  const base = geo.positions.length / 3;
  for (const [sx, sy] of CORNERS) {
    const offset: Vec3 = [sx * half, sy * half, 0];
    pushVertex(
      geo,
      [at, offset],
      [u0 + ((sx + 1) / 2) * span, v0 + ((sy + 1) / 2) * span],
      [roll, CARD_KIND_CODE[code], 0],
    );
  }
  pushQuadIndices(geo, base);
}

/** Folhas (e flores, no ipê) que soltam das pontas dos raminhos e caem até o chão. */
export function buildFallingGeometry(skeleton: TreeSkeleton): TreeGeometry {
  const species = skeleton.species;
  const geo = emptyGeometry();
  const tips = twigTips(skeleton);
  if (tips.length === 0) return geo;
  const rand = seededRandom(species.seed * 613 + 11);
  const reach = Math.max(skeleton.crownRadius[0], skeleton.crownRadius[2]);
  const scaleBy = Math.min(Math.max(reach / TREE_MESH_RULES.litterRefReachM, 0.1), 4);
  const count = Math.round(TREE_MESH_RULES.fallingLeaves * scaleBy);
  for (let i = 0; i < count; i += 1) {
    const at = tips[Math.floor(rand() * tips.length)] ?? UP;
    const flower = species.fallBloomCells.length > 0 && rand() < 0.5;
    const cell = pickCell(flower ? species.fallBloomCells : species.fallCells, rand);
    pushFallingLeaf(geo, at, [cell, flower ? 'fallBloom' : 'fall'], rand);
  }
  return geo;
}

function pushLitterPatch(
  geo: TreeGeometry,
  [x, z, sizeM]: readonly [number, number, number],
  [cell, code]: readonly [number, CardKindCode],
  rand: () => number,
): void {
  const half = sizeM / 2;
  const angle = rand() * Math.PI * 2;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const [u0, v0, span] = cellUv(cell);
  const lift = TREE_MESH_RULES.litterLiftM * (0.8 + rand() * 0.4);
  const roll = rand();
  const base = geo.positions.length / 3;
  for (const [sx, sy] of CORNERS) {
    const dx = (sx * cos - sy * sin) * half;
    const dz = (sx * sin + sy * cos) * half;
    pushVertex(
      geo,
      [[x + dx, lift, z + dz], UP],
      [u0 + ((sx + 1) / 2) * span, v0 + ((sy + 1) / 2) * span],
      [roll, CARD_KIND_CODE[code], 0],
    );
  }
  pushFloorQuadIndices(geo, base);
}

/**
 * Manchas de folhas caídas debaixo da copa, mais juntas perto do tronco. A quantidade segue
 * o tamanho da copa: quase nada debaixo de uma muda, bem mais debaixo de uma gigante.
 */
export function buildLitterGeometry(skeleton: TreeSkeleton): TreeGeometry {
  const species = skeleton.species;
  const geo = emptyGeometry();
  const rand = seededRandom(species.seed * 389 + 5);
  const reach = Math.max(skeleton.crownRadius[0], skeleton.crownRadius[2]);
  const rules = TREE_MESH_RULES;
  const count = Math.round(rules.litterCards * Math.min(reach / rules.litterRefReachM, 4));
  const patchM = Math.min(rules.litterSizeM, reach * 0.9);
  for (let i = 0; i < count; i += 1) {
    const flower = species.litterBloomCells.length > 0 && i % 2 === 1;
    const cells = flower ? species.litterBloomCells : species.litterCells;
    const radius = reach * TREE_MESH_RULES.litterReach * Math.sqrt(rand());
    const theta = rand() * Math.PI * 2;
    const spot: readonly [number, number, number] = [
      skeleton.crownCenter[0] * 0.5 + Math.cos(theta) * radius,
      skeleton.crownCenter[2] * 0.5 + Math.sin(theta) * radius,
      patchM * (0.75 + rand() * 0.5),
    ];
    pushLitterPatch(geo, spot, [pickCell(cells, rand), flower ? 'litterBloom' : 'litter'], rand);
  }
  return geo;
}
