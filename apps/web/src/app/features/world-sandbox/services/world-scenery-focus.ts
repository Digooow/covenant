import {
  type SceneryDetail,
  SCENERY_DISTANCE_M,
  sceneryDetailAt,
  sceneryReachM,
  treeRoll,
} from './world-scenery-detail.model';
import {
  FULL_DETAIL_SMALL_DISTANCE_M,
  FULL_DETAIL_TREE_DISTANCE_M,
  WORLD_FULL_DETAIL,
} from './world-full-detail.model';
import type { SceneryPlacement } from './world-scenery.model';

export interface FocusPoint {
  readonly x: number;
  readonly y?: number;
  readonly z: number;
  /** Altura da câmera: com o zoom longe, o que é baixinho troca de versão como em voo. */
  readonly eyeY?: number;
}

/** De que altura se olha para o que é baixinho: a do herói ou a da câmera, a que for maior. */
function lookY(point: FocusPoint): number | undefined {
  return point.eyeY === undefined ? point.y : Math.max(point.y ?? point.eyeY, point.eyeY);
}

export interface RegionBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY?: number;
  readonly maxY?: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * Distância no chão (sem a altura) até o herói. Pedido do Rodrigo (2026-12-26, voando a 40,
 * 128 e 172 m): com a distância em 3D (MEL-89, commit 31b5176) subir já trocava todas as árvores
 * pela versão de fundo e apagava capim, flores e plantas; o detalhe tem que ser o mesmo do chão.
 */
export function placementDistanceM(
  focus: FocusPoint,
  placement: { readonly x: number; readonly z: number },
): number {
  return Math.hypot(placement.x - focus.x, placement.z - focus.z);
}

/** Nível de cada planta pela distância dela até o herói; sem herói ainda, pelo pedaço. */
export function placementDetail(
  focus: FocusPoint | null,
  placement: SceneryPlacement,
  near: boolean,
  meioMaxRing: number,
  full: boolean = WORLD_FULL_DETAIL,
  heightM = Number.POSITIVE_INFINITY,
): SceneryDetail {
  if (!focus) return full || near ? 'meio' : 'longe';
  const distanceM = placementDistanceM(focus, placement);
  const roll = treeRoll(placement.x, placement.z);
  // Só quem olha de cima conta: do vale, o capim da encosta segue como no plano.
  const climbM = Math.max(0, (lookY(focus) ?? placement.y) - placement.y);
  return full
    ? fullDetailAt(distanceM, climbM, roll, heightM)
    : sceneryDetailAt(distanceM, roll, meioMaxRing);
}

/**
 * Detalhe máximo: malha pelo tamanho na tela (ver `FULL_DETAIL_TREE_DISTANCE_M` e, para o que
 * é baixinho, `FULL_DETAIL_SMALL_DISTANCE_M`). As árvores contam só a distância no chão. O que é
 * baixinho conta também a altura do voo (`climbM`): o tufo 3D cobre menos o chão visto de cima que
 * o cartaz, e voando sobre o capim alto ele formava um círculo falhado que seguia o herói (relato
 * do Rodrigo, 2026-12-27, a 209 m). Só a versão muda com a altura; nenhuma planta some.
 */
function fullDetailAt(
  groundM: number,
  climbM: number,
  roll: number,
  heightM: number,
): SceneryDetail {
  const small = heightM <= FULL_DETAIL_SMALL_DISTANCE_M.maxHeightM;
  const { perto, meio, band } = small ? FULL_DETAIL_SMALL_DISTANCE_M : FULL_DETAIL_TREE_DISTANCE_M;
  const smallAt = (weight: number) => (small ? Math.hypot(groundM, climbM * weight) : groundM);
  const shift = roll * band;
  if (smallAt(1) < perto + shift) return 'perto';
  const farShift = small ? (roll - 0.5) * FULL_DETAIL_SMALL_DISTANCE_M.cardBand : shift;
  return smallAt(FULL_DETAIL_SMALL_DISTANCE_M.cardClimb) < meio + farShift ? 'meio' : 'longe';
}

export interface BucketBoundsLike {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface TransformBucketLike extends BucketBoundsLike {
  readonly matrices: {
    pushTransformY: (
      x: number,
      y: number,
      z: number,
      c: number,
      s: number,
      scaleXZ: number,
      scaleY: number,
    ) => void;
  };
  count: number;
}

export function expandTransformBucket(
  bucket: TransformBucketLike,
  bounds: { readonly radiusXZ: number; readonly minY: number; readonly maxY: number },
  transform: {
    readonly px: number;
    readonly py: number;
    readonly pz: number;
    readonly scale: number;
    readonly squashY: number;
    readonly yawRad: number;
  },
): void {
  const { px, py, pz, scale, squashY, yawRad } = transform;
  const sy = scale * squashY;
  bucket.matrices.pushTransformY(px, py, pz, Math.cos(yawRad), Math.sin(yawRad), scale, sy);
  const padXZ = bounds.radiusXZ * scale;
  const loY = py + bounds.minY * sy;
  const hiY = py + bounds.maxY * sy;
  if (px - padXZ < bucket.minX) bucket.minX = px - padXZ;
  if (px + padXZ > bucket.maxX) bucket.maxX = px + padXZ;
  if (loY < bucket.minY) bucket.minY = loY;
  if (hiY > bucket.maxY) bucket.maxY = hiY;
  if (pz - padXZ < bucket.minZ) bucket.minZ = pz - padXZ;
  if (pz + padXZ > bucket.maxZ) bucket.maxZ = pz + padXZ;
  bucket.count += 1;
}

export function boundsOfBuckets(buckets: Iterable<BucketBoundsLike>): RegionBounds | undefined {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let found = false;
  for (const bucket of buckets) {
    found = true;
    if (bucket.minX < minX) minX = bucket.minX;
    if (bucket.maxX > maxX) maxX = bucket.maxX;
    if (bucket.minY < minY) minY = bucket.minY;
    if (bucket.maxY > maxY) maxY = bucket.maxY;
    if (bucket.minZ < minZ) minZ = bucket.minZ;
    if (bucket.maxZ > maxZ) maxZ = bucket.maxZ;
  }
  return found ? { minX, maxX, minY, maxY, minZ, maxZ } : undefined;
}

function distanceToBounds(bounds: RegionBounds, point: FocusPoint): number {
  const dx = Math.max(bounds.minX - point.x, 0, point.x - bounds.maxX);
  const dz = Math.max(bounds.minZ - point.z, 0, point.z - bounds.maxZ);
  return Math.hypot(dx, dz);
}

function farthestInBounds(bounds: RegionBounds, point: FocusPoint): number {
  const dx = Math.max(Math.abs(point.x - bounds.minX), Math.abs(point.x - bounds.maxX));
  const dz = Math.max(Math.abs(point.z - bounds.minZ), Math.abs(point.z - bounds.maxZ));
  return Math.hypot(dx, dz);
}

/** Raio da sombra (até 68 m) e cortes do miúdo do chão (`world-scenery-region-index`). */
const EXTRA_SWAP_RANGES: readonly (readonly [number, number])[] = [
  [0, 68],
  [80, 96],
  [140, 156],
];

const FULL_DETAIL_SWAP_RANGES: readonly (readonly [number, number])[] = [
  [
    FULL_DETAIL_TREE_DISTANCE_M.perto,
    FULL_DETAIL_TREE_DISTANCE_M.perto + FULL_DETAIL_TREE_DISTANCE_M.band,
  ],
  [
    FULL_DETAIL_TREE_DISTANCE_M.meio,
    FULL_DETAIL_TREE_DISTANCE_M.meio + FULL_DETAIL_TREE_DISTANCE_M.band,
  ],
  ...EXTRA_SWAP_RANGES,
];

/** Trocas das plantas baixinhas, que contam também a altura do voo, cada uma com o seu peso. */
const SMALL_SWAPS: readonly {
  readonly range: readonly [number, number];
  readonly climb: number;
}[] = [
  {
    range: [
      FULL_DETAIL_SMALL_DISTANCE_M.perto,
      FULL_DETAIL_SMALL_DISTANCE_M.perto + FULL_DETAIL_SMALL_DISTANCE_M.band,
    ],
    climb: 1,
  },
  {
    range: [
      FULL_DETAIL_SMALL_DISTANCE_M.meio - FULL_DETAIL_SMALL_DISTANCE_M.cardBand / 2,
      FULL_DETAIL_SMALL_DISTANCE_M.meio + FULL_DETAIL_SMALL_DISTANCE_M.cardBand / 2,
    ],
    climb: FULL_DETAIL_SMALL_DISTANCE_M.cardClimb,
  },
];

type SwapSide = 'before' | 'crossing' | 'after';

/** De que lado de uma troca a região inteira está, com a folga do passo de reavaliação. */
function swapSide(range: readonly [number, number], nearest: number, farthest: number): SwapSide {
  const { refocus } = FULL_DETAIL_TREE_DISTANCE_M;
  if (farthest < range[0] - refocus) return 'before';
  return nearest > range[1] + refocus ? 'after' : 'crossing';
}

function swapSides(bounds: RegionBounds, point: FocusPoint): SwapSide[] {
  const nearest = distanceToBounds(bounds, point);
  const farthest = farthestInBounds(bounds, point);
  const look = lookY(point);
  const y = look ?? 0;
  const low = look === undefined ? 0 : (bounds.minY ?? 0);
  const high = look === undefined ? 0 : (bounds.maxY ?? 0);
  const climbMin = Math.max(0, y - high);
  const climbMax = Math.max(0, y - low);
  return [
    ...FULL_DETAIL_SWAP_RANGES.map((range) => swapSide(range, nearest, farthest)),
    ...SMALL_SWAPS.map(({ range, climb }) =>
      swapSide(
        range,
        Math.hypot(nearest, climbMin * climb),
        Math.hypot(farthest, climbMax * climb),
      ),
    ),
  ];
}

/**
 * Detalhe máximo: só a região que cruza uma faixa de troca de LOD, culling de sub-bosque ou raio
 * de sombra (antes, depois ou no meio do caminho) precisa ser remontada; as outras ficam iguais.
 */
function crossesFullDetailSwap(
  bounds: RegionBounds,
  before: FocusPoint,
  after: FocusPoint,
): boolean {
  const next = swapSides(bounds, after);
  return swapSides(bounds, before).some(
    (side, index) => side === 'crossing' || side !== next[index],
  );
}

/** A região tem árvore que pode trocar de versão entre o foco antigo e o novo. */
export function regionNeedsRefocus(
  bounds: RegionBounds | undefined,
  before: FocusPoint,
  after: FocusPoint,
  meioMaxRing: number,
  full: boolean = WORLD_FULL_DETAIL,
): boolean {
  if (!bounds) return false;
  if (full) {
    return crossesFullDetailSwap(bounds, before, after);
  }
  const reach = sceneryReachM(meioMaxRing) + SCENERY_DISTANCE_M.refocus;
  return distanceToBounds(bounds, before) < reach || distanceToBounds(bounds, after) < reach;
}

export function movedEnough(
  before: FocusPoint | null,
  after: FocusPoint,
  full: boolean = WORLD_FULL_DETAIL,
): boolean {
  if (!before) return true;
  const stepM = full ? FULL_DETAIL_TREE_DISTANCE_M.refocus : SCENERY_DISTANCE_M.refocus;
  const dx = after.x - before.x;
  const dz = after.z - before.z;
  const afterY = lookY(after);
  const beforeY = lookY(before);
  if (afterY === undefined) return Math.hypot(dx, dz) >= stepM;
  // O nascimento e o teleporte não trazem a altura: a primeira que chega vale uma reavaliação.
  if (beforeY === undefined) return true;
  return Math.hypot(dx, afterY - beforeY, dz) >= stepM;
}
