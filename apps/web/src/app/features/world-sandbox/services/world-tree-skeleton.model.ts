import treeData from './world-tree-procedural.data.json';
import {
  UP,
  type Vec3,
  add,
  anyPerpendicular,
  cross,
  length,
  lerp,
  normalize,
  randomUnit,
  rotateAround,
  scale,
  seededRandom,
  sub,
} from './world-tree-vec.util';

/**
 * Esqueleto de uma árvore procedural (doc 36): tronco, galhos e raminhos como linhas
 * com raio. Sai sempre igual para a mesma espécie e semente; o detalhe por distância
 * só escolhe quanto dele vira malha, então a silhueta não muda de uma versão para outra.
 */
export type TreeSpeciesKey = keyof typeof treeData.species;
export type TreeLevelParams = (typeof treeData.species.ipe.levels)[number];
export type TreeSpecies = typeof treeData.species.ipe;

/** Espécie já ajustada à fase da vida (broto a gigante); `barkMaxLevel` limita a casca. */
export type TreeProfile = TreeSpecies & {
  readonly key: TreeSpeciesKey;
  readonly barkMaxLevel?: number;
};

export const TREE_SPECIES = treeData.species as Readonly<Record<TreeSpeciesKey, TreeSpecies>>;
export const TREE_SPECIES_KEYS = Object.keys(treeData.species) as TreeSpeciesKey[];

/**
 * Quanto o tronco entra no chão, em raios: numa encosta de até ~40° a base do lado de baixo
 * continua enterrada, e a árvore grande não fica de pé no ar.
 */
export const TRUNK_SINK_RADII = treeData.rules.trunkSinkRadii;

export interface TreeBranch {
  readonly level: number;
  readonly points: readonly Vec3[];
  readonly radii: readonly number[];
}

export interface TreeSkeleton {
  readonly heightM: number;
  /** Perfil usado para crescer: a malha lê dele as folhas, a casca e a semente. */
  readonly species: TreeProfile;
  readonly branches: readonly TreeBranch[];
  /** Centro e meio-eixos da copa (elipsoide): dão a luz de volume às folhas. */
  readonly crownCenter: Vec3;
  readonly crownRadius: Vec3;
}

interface GrowCtx {
  readonly species: TreeProfile;
  readonly rand: () => number;
  readonly branches: TreeBranch[];
}

interface Sprout {
  readonly level: number;
  readonly origin: Vec3;
  readonly dir: Vec3;
  readonly lengthM: number;
  readonly radiusM: number;
}

function growPolyline(ctx: GrowCtx, sprout: Sprout, params: TreeLevelParams): Vec3[] {
  const step = sprout.lengthM / params.sections;
  const points: Vec3[] = [sprout.origin];
  let dir = sprout.dir;
  let at = sprout.origin;
  for (let i = 0; i < params.sections; i += 1) {
    const bend = scale(randomUnit(ctx.rand), params.gnarl);
    dir = normalize(add(add(dir, bend), scale(UP, params.upPull)));
    at = add(at, scale(dir, step));
    points.push(at);
  }
  return points;
}

/** Ponto e direção a uma fração `t` do caminho da linha. */
export function sampleAlong(points: readonly Vec3[], t: number): { at: Vec3; dir: Vec3 } {
  const last = points.length - 1;
  const f = Math.min(Math.max(t, 0), 1) * last;
  const i = Math.min(Math.floor(f), last - 1);
  const from = points[i] ?? UP;
  const to = points[i + 1] ?? from;
  return { at: lerp(from, to, f - i), dir: normalize(sub(to, from)) };
}

function childLengthShape(level: number, t: number): number {
  if (level === 1) return 1 - 0.55 * t;
  return 1 - 0.4 * t;
}

function spawnChildren(ctx: GrowCtx, parent: Sprout, points: readonly Vec3[]): void {
  const params = ctx.species.levels[parent.level + 1];
  if (!params) return;
  const azimuthStep = (137.5 * Math.PI) / 180;
  const startAzimuth = ctx.rand() * Math.PI * 2;
  for (let k = 0; k < params.children; k += 1) {
    const t =
      params.startT + ((1 - params.startT) * (k + 0.2 + ctx.rand() * 0.6)) / params.children;
    const { at, dir } = sampleAlong(points, t);
    const tilt = ((params.angleDeg + (ctx.rand() - 0.5) * 16) * Math.PI) / 180;
    const side = rotateAround(anyPerpendicular(dir), dir, startAzimuth + k * azimuthStep);
    const childDir = normalize(rotateAround(dir, normalize(cross(dir, side)), tilt));
    const lengthM =
      parent.lengthM *
      params.lengthRatio *
      childLengthShape(parent.level + 1, t) *
      (0.8 + ctx.rand() * 0.4);
    const parentRadius =
      parent.radiusM * (1 - t * (1 - (ctx.species.levels[parent.level]?.tipRatio ?? 1)));
    grow(ctx, {
      level: parent.level + 1,
      origin: at,
      dir: childDir,
      lengthM,
      radiusM: parentRadius * params.radiusRatio,
    });
  }
}

function grow(ctx: GrowCtx, sprout: Sprout): void {
  const params = ctx.species.levels[sprout.level];
  if (!params) return;
  const points = growPolyline(ctx, sprout, params);
  const radii = points.map((_, i) => {
    const t = i / (points.length - 1);
    return sprout.radiusM * (1 - t * (1 - params.tipRatio));
  });
  ctx.branches.push({ level: sprout.level, points, radii });
  spawnChildren(ctx, sprout, points);
}

function fitHeight(branches: readonly TreeBranch[], heightM: number): TreeBranch[] {
  const top = Math.max(...branches.flatMap((branch) => branch.points.map((p) => p[1])));
  const k = heightM / Math.max(top, 1e-6);
  return branches.map((branch) => ({
    level: branch.level,
    points: branch.points.map((p) => scale(p, k)),
    radii: branch.radii.map((r) => r * k),
  }));
}

function crownOf(
  branches: readonly TreeBranch[],
  flatten: number,
): Pick<TreeSkeleton, 'crownCenter' | 'crownRadius'> {
  const twigs = branches.filter((branch) => branch.level >= 2).flatMap((branch) => branch.points);
  const pts = twigs.length > 0 ? twigs : branches.flatMap((branch) => branch.points);
  const min = [0, 1, 2].map((axis) => Math.min(...pts.map((p) => p[axis] ?? 0)));
  const max = [0, 1, 2].map((axis) => Math.max(...pts.map((p) => p[axis] ?? 0)));
  const center: Vec3 = [
    ((min[0] ?? 0) + (max[0] ?? 0)) / 2,
    ((min[1] ?? 0) + (max[1] ?? 0)) / 2,
    ((min[2] ?? 0) + (max[2] ?? 0)) / 2,
  ];
  const half: Vec3 = [
    Math.max(((max[0] ?? 0) - (min[0] ?? 0)) / 2, 0.5),
    Math.max((((max[1] ?? 0) - (min[1] ?? 0)) / 2) * flatten, 0.5),
    Math.max(((max[2] ?? 0) - (min[2] ?? 0)) / 2, 0.5),
  ];
  return { crownCenter: center, crownRadius: half };
}

/**
 * Gera o esqueleto inteiro da espécie; `variant` muda a semente (cada árvore diferente),
 * `heightM` troca a altura final e `profile` traz a forma da fase da vida (muda, gigante).
 */
export function growTreeSkeleton(
  key: TreeSpeciesKey,
  variant?: number,
  heightM?: number,
  profile?: TreeProfile,
): TreeSkeleton {
  const species: TreeProfile = profile ?? { ...TREE_SPECIES[key], key };
  const targetM = heightM ?? species.heightM;
  const rand = seededRandom((species.seed * 2654435761 + (variant ?? 0) * 40503) >>> 0);
  const ctx: GrowCtx = { species, rand, branches: [] };
  const trunk = species.levels[0];
  const lean = normalize(add(UP, scale(randomUnit(rand), 0.06)));
  const radiusM = species.heightM * species.trunkRadius;
  const sinkM = radiusM * TRUNK_SINK_RADII;
  grow(ctx, {
    level: 0,
    origin: [0, -sinkM, 0],
    dir: lean,
    lengthM: species.heightM * (trunk?.lengthRatio ?? 0.6) + sinkM,
    radiusM,
  });
  const branches = fitHeight(ctx.branches, targetM);
  return { heightM: targetM, species, branches, ...crownOf(branches, species.crownFlatten) };
}

/** Comprimento total de uma linha (para a textura da casca não esticar). */
export function polylineLength(points: readonly Vec3[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1)
    total += length(sub(points[i] ?? UP, points[i - 1] ?? UP));
  return total;
}
