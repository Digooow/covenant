import treeData from './world-tree-procedural.data.json';
import { type TreeGeometry, emptyGeometry, pushVertex } from './world-tree-geometry.util';
import {
  TREE_SPECIES,
  type TreeBranch,
  type TreeSkeleton,
  type TreeSpeciesKey,
  polylineLength,
  sampleAlong,
} from './world-tree-skeleton.model';
import {
  UP,
  type Vec3,
  add,
  anyPerpendicular,
  cross,
  dot,
  lerp,
  normalize,
  rotateAround,
  scale,
  seededRandom,
  sub,
} from './world-tree-vec.util';

/**
 * Malha da árvore procedural (doc 36): casca em tubos e folhas em cards. A cor de cada
 * vértice leva dados para o shader: r = sorteio do card (estação), g = tipo
 * (0 casca, 0,5 folha, 1 flor), b = quanto o ponto balança com o vento.
 */
export type TreeDetailKey = keyof typeof treeData.detail;
export type TreeDetail = (typeof treeData.detail)[TreeDetailKey];
export type CardKind = 'leaf' | 'bloom';

export const TREE_DETAIL = treeData.detail as Readonly<Record<TreeDetailKey, TreeDetail>>;
export const TREE_MESH_RULES = treeData.rules;
/** Código do tipo na cor do vértice (o shader decide pela faixa: casca, chão, copa, queda). */
export const CARD_KIND_CODE = {
  bark: 0,
  litter: 0.25,
  litterBloom: 0.3,
  leaf: 0.5,
  fall: 0.75,
  fallBloom: 0.8,
  bloom: 1,
} as const;
export type CardKindCode = keyof typeof CARD_KIND_CODE;

/** Pega pontos da linha a cada passo, sempre com o primeiro e o último. */
export function resampleIndices(count: number, keep: number): number[] {
  const wanted = Math.max(TREE_MESH_RULES.minSections + 1, Math.round((count - 1) * keep) + 1);
  if (wanted >= count) return Array.from({ length: count }, (_, i) => i);
  return Array.from({ length: wanted }, (_, i) => Math.round((i * (count - 1)) / (wanted - 1)));
}

function ringFrames(points: readonly Vec3[]): Vec3[] {
  const normals: Vec3[] = [];
  let normal = anyPerpendicular(normalize(sub(points[1] ?? UP, points[0] ?? UP)));
  points.forEach((_, i) => {
    const prev = points[Math.max(i - 1, 0)] ?? UP;
    const next = points[Math.min(i + 1, points.length - 1)] ?? UP;
    const tangent = normalize(sub(next, prev));
    normal = normalize(sub(normal, scale(tangent, dot(normal, tangent))));
    normals.push(normal);
  });
  return normals;
}

function pushTube(
  geo: TreeGeometry,
  branch: TreeBranch,
  heightM: number,
  radial: number,
  picks: readonly number[],
): void {
  const points = picks.map((i) => branch.points[i] ?? UP);
  const radii = picks.map(
    (i, n) => (branch.radii[i] ?? 0) * (branch.level === 0 && n === 0 ? 1.3 : 1),
  );
  const frames = ringFrames(points);
  const tile = TREE_MESH_RULES.barkTileM;
  const uRepeat = Math.max(1, Math.round((2 * Math.PI * (radii[0] ?? 0)) / tile));
  const base = geo.positions.length / 3;
  let travelled = 0;
  points.forEach((point, ring) => {
    if (ring > 0) travelled += polylineLength([points[ring - 1] ?? point, point]);
    const tangent = normalize(
      sub(
        points[Math.min(ring + 1, points.length - 1)] ?? point,
        points[Math.max(ring - 1, 0)] ?? point,
      ),
    );
    const normal = frames[ring] ?? UP;
    const binormal = cross(tangent, normal);
    const flex = Math.min(point[1] / heightM, 1) ** 2;
    for (let j = 0; j <= radial; j += 1) {
      const angle = (j / radial) * Math.PI * 2;
      const out = add(scale(normal, Math.cos(angle)), scale(binormal, Math.sin(angle)));
      pushVertex(
        geo,
        [add(point, scale(out, radii[ring] ?? 0)), out],
        [(j / radial) * uRepeat, travelled / tile],
        [0, CARD_KIND_CODE.bark, flex],
      );
    }
  });
  const stride = radial + 1;
  for (let ring = 0; ring < points.length - 1; ring += 1) {
    for (let j = 0; j < radial; j += 1) {
      const a = base + ring * stride + j;
      const b = a + stride;
      geo.indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
}

/** Tronco e galhos até o nível que o detalhe pede. */
export function buildBarkGeometry(
  key: TreeSpeciesKey,
  skeleton: TreeSkeleton,
  detail: TreeDetail,
): TreeGeometry {
  const species = TREE_SPECIES[key];
  const geo = emptyGeometry();
  for (const branch of skeleton.branches) {
    if (branch.level > detail.barkMaxLevel) continue;
    const params = species.levels[branch.level];
    if (!params) continue;
    const radial = Math.max(
      TREE_MESH_RULES.minRadial,
      Math.round(params.radial * detail.radialScale),
    );
    pushTube(
      geo,
      branch,
      skeleton.heightM,
      radial,
      resampleIndices(branch.points.length, detail.sectionScale),
    );
  }
  return geo;
}

interface CardSpot {
  readonly at: Vec3;
  readonly dir: Vec3;
  readonly sizeM: number;
  readonly rand: () => number;
  readonly seasonRoll: number;
}

export function ellipsoidNormal(skeleton: TreeSkeleton, point: Vec3): Vec3 {
  const rel = sub(point, skeleton.crownCenter);
  const r = skeleton.crownRadius;
  return normalize([rel[0] / (r[0] * r[0]), rel[1] / (r[1] * r[1]), rel[2] / (r[2] * r[2])]);
}

export function cellUv(cell: number): readonly [number, number, number] {
  const grid = TREE_MESH_RULES.atlasGrid;
  const span = 1 / grid;
  return [(cell % grid) * span, 1 - (Math.floor(cell / grid) + 1) * span, span];
}

function pushCard(
  geo: TreeGeometry,
  skeleton: TreeSkeleton,
  spot: CardSpot,
  [cell, kind]: readonly [number, CardKind],
): void {
  const outward = ellipsoidNormal(skeleton, spot.at);
  const lift = normalize(add(add(scale(spot.dir, 0.6), scale(outward, 0.6)), [0, 0.25, 0]));
  const roll = (spot.rand() - 0.5) * 2.1;
  let side = normalize(
    rotateAround(anyPerpendicular(lift), lift, roll + Math.atan2(outward[0], outward[2])),
  );
  if (dot(cross(side, lift), outward) < 0) side = scale(side, -1);
  const facing = normalize(cross(side, lift));
  const half = spot.sizeM / 2;
  const foot = sub(spot.at, scale(lift, spot.sizeM * 0.08));
  const [u0, v0, span] = cellUv(cell);
  const flex = Math.min(spot.at[1] / skeleton.heightM, 1) ** 2;
  const corners: readonly (readonly [number, number])[] = [
    [-1, 0],
    [1, 0],
    [1, 1],
    [-1, 1],
  ];
  const base = geo.positions.length / 3;
  for (const [sx, sy] of corners) {
    const p = add(add(foot, scale(side, sx * half)), scale(lift, sy * spot.sizeM));
    const blended = lerp(facing, ellipsoidNormal(skeleton, p), TREE_MESH_RULES.sphereNormalShare);
    const n = normalize(add(blended, [0, TREE_MESH_RULES.normalLift, 0]));
    pushVertex(
      geo,
      [p, n],
      [u0 + ((sx + 1) / 2) * span, v0 + sy * span],
      [spot.seasonRoll, CARD_KIND_CODE[kind], flex],
    );
  }
  geo.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

interface CardPlan {
  readonly key: TreeSpeciesKey;
  readonly kind: CardKind;
  readonly cells: readonly number[];
  readonly grow: number;
  readonly keep: number;
}

/** Quantos cards e de que fração em diante, por raminho: os do nível de baixo enchem o miolo. */
function cardSlots(plan: CardPlan, level: number, deepest: number): readonly [number, number] {
  const species = TREE_SPECIES[plan.key];
  if (level === deepest) {
    const perTwig = plan.kind === 'leaf' ? species.leavesPerTwig : species.bloomsPerTwig;
    return [perTwig, TREE_MESH_RULES.leafStartT];
  }
  if (level === deepest - 1 && plan.kind === 'leaf') return [TREE_MESH_RULES.innerLeaves, 0.5];
  return [0, 1];
}

function pushBranchCards(
  geo: TreeGeometry,
  skeleton: TreeSkeleton,
  plan: CardPlan,
  [branch, index]: readonly [TreeBranch, number],
): void {
  const species = TREE_SPECIES[plan.key];
  const [count, start] = cardSlots(plan, branch.level, species.levels.length - 1);
  for (let j = 0; j < count; j += 1) {
    const rand = seededRandom(
      species.seed * 977 + index * 131 + j * 17 + (plan.kind === 'bloom' ? 7919 : 0),
    );
    if (rand() >= plan.keep) continue;
    const { at, dir } = sampleAlong(branch.points, start + ((1 - start) * (j + 1)) / count);
    const sizeM = species.leafSizeM * (0.8 + rand() * 0.4) * plan.grow;
    const cell = plan.cells[Math.floor(rand() * plan.cells.length)] ?? 0;
    pushCard(geo, skeleton, { at, dir, sizeM, rand, seasonRoll: rand() }, [cell, plan.kind]);
  }
}

/** Folhas (ou flores) nos raminhos; menos detalhe = menos cards, maiores, nos mesmos lugares. */
export function buildCardGeometry(
  key: TreeSpeciesKey,
  skeleton: TreeSkeleton,
  detail: TreeDetail,
  kind: CardKind,
): TreeGeometry {
  const species = TREE_SPECIES[key];
  const cells = kind === 'leaf' ? species.leafCells : species.bloomCells;
  if (cells.length === 0) return emptyGeometry();
  const geo = emptyGeometry();
  const plan: CardPlan = {
    key,
    kind,
    cells,
    keep: detail.cardKeep,
    grow: Math.min(TREE_MESH_RULES.maxCardGrow, 1 / Math.sqrt(detail.cardKeep)),
  };
  skeleton.branches.forEach((branch, index) =>
    pushBranchCards(geo, skeleton, plan, [branch, index]),
  );
  return geo;
}
