/**
 * Pegada de colisão de um modelo da natureza (doc `colisao-e-fisica.md` §4): onde o
 * tronco (ou a pedra) fica de verdade no modelo e qual a grossura dele, medidos na
 * própria malha que vai para a tela. Os modelos do Tripo são centrados pela caixa
 * da copa, então o tronco pode ficar meio metro fora da origem, e um carvalho-ancião
 * tem ~1 m de raio: o cilindro fixo de 0,28 m na origem deixava atravessar.
 *
 * Tudo em metros no espaço do modelo já de pé (base em y = 0), sem escala nem giro.
 */
export interface SceneryFootprint {
  readonly offsetX: number;
  readonly offsetZ: number;
  readonly radiusM: number;
  readonly heightM: number;
}

/** Cilindro de colisão no mundo; `y` é a base. */
export interface SolidCollider {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radiusM: number;
  readonly heightM: number;
}

export interface FootprintPlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly yawRad: number;
  /** Largura da copa ÷ largura do modelo: afina o tronco junto, como na tela. */
  readonly spread?: number;
}

function widthScale(placement: FootprintPlacement): number {
  return placement.scale * (placement.spread ?? 1);
}

export const SCENERY_COLLISION = {
  /** Cortes do tronco na altura do corpo do herói, acima da raiz e abaixo dos galhos. */
  TRUNK_SLICES_M: [0.9, 1.2, 1.5],
  /** Cortes da pedra, em fração da altura dela (meio de baixo, onde o herói encosta). */
  ROCK_SLICES: [0.2, 0.4],
  /** O tronco só colide até aqui: a copa e os galhos altos não bloqueiam (§4). */
  TRUNK_COLLIDER_HEIGHT_M: 3,
  /** O cilindro começa abaixo do pé da árvore para cobrir o tronco na encosta. */
  BASE_SINK_M: 0.5,
  MIN_RADIUS_M: 0.12,
  /** Raio medido = mediana das distâncias do corte ao centro (tronco irregular). */
  RADIUS_QUANTILE: 0.5,
  /** Pedra até a altura do degrau do herói não tem corpo: ele sobe nela (§4). */
  MAX_STEP_HEIGHT_M: 0.35,
  /** Sem corte confiável, o raio sai da altura do modelo. */
  FALLBACK_RADIUS_SHARE: 0.03,
  MIN_SECTION_POINTS: 3,
} as const;

type Positions = ArrayLike<number>;
type Indices = ArrayLike<number>;

function verticalRange(positions: Positions): { readonly minY: number; readonly maxY: number } {
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let i = 1; i < positions.length; i += 3) {
    const y = positions[i] ?? 0;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return minY <= maxY ? { minY, maxY } : { minY: 0, maxY: 0 };
}

function pushEdgeCrossings(
  out: number[],
  positions: Positions,
  edge: readonly [a: number, b: number],
  heights: readonly number[],
): void {
  const [a, b] = edge;
  const ya = positions[a * 3 + 1] ?? 0;
  const yb = positions[b * 3 + 1] ?? 0;
  if (ya === yb) return;
  const lo = Math.min(ya, yb);
  const hi = Math.max(ya, yb);
  for (const y of heights) {
    if (y <= lo || y >= hi) continue;
    const t = (y - ya) / (yb - ya);
    const xa = positions[a * 3] ?? 0;
    const za = positions[a * 3 + 2] ?? 0;
    out.push(xa + ((positions[b * 3] ?? 0) - xa) * t, za + ((positions[b * 3 + 2] ?? 0) - za) * t);
  }
}

/**
 * Pontos (x, z intercalados) onde as arestas dos triângulos cruzam os planos `y`
 * dados, numa passada só pela malha.
 */
export function crossSectionPoints(
  positions: Positions,
  indices: Indices,
  heights: readonly number[],
): number[] {
  const out: number[] = [];
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t] ?? 0;
    const b = indices[t + 1] ?? 0;
    const c = indices[t + 2] ?? 0;
    pushEdgeCrossings(out, positions, [a, b], heights);
    pushEdgeCrossings(out, positions, [b, c], heights);
    pushEdgeCrossings(out, positions, [c, a], heights);
  }
  return out;
}

function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))));
  return sorted[index] ?? 0;
}

function sectionFootprint(xz: readonly number[], heightM: number): SceneryFootprint | null {
  const count = xz.length / 2;
  if (count < SCENERY_COLLISION.MIN_SECTION_POINTS) return null;
  const xs: number[] = [];
  const zs: number[] = [];
  for (let i = 0; i < xz.length; i += 2) {
    xs.push(xz[i] ?? 0);
    zs.push(xz[i + 1] ?? 0);
  }
  const byValue = (p: number, q: number): number => p - q;
  const offsetX = quantile([...xs].sort(byValue), 0.5);
  const offsetZ = quantile([...zs].sort(byValue), 0.5);
  const distances = xs.map((x, i) => Math.hypot(x - offsetX, (zs[i] ?? 0) - offsetZ));
  distances.sort(byValue);
  const radiusM = quantile(distances, SCENERY_COLLISION.RADIUS_QUANTILE);
  return {
    offsetX,
    offsetZ,
    radiusM: Math.max(SCENERY_COLLISION.MIN_RADIUS_M, radiusM),
    heightM,
  };
}

function fallbackFootprint(heightM: number): SceneryFootprint {
  return {
    offsetX: 0,
    offsetZ: 0,
    radiusM: Math.max(
      SCENERY_COLLISION.MIN_RADIUS_M,
      heightM * SCENERY_COLLISION.FALLBACK_RADIUS_SHARE,
    ),
    heightM,
  };
}

function footprintAtHeights(
  positions: Positions,
  indices: Indices,
  heights: readonly number[],
  heightM: number,
): SceneryFootprint {
  const xz = crossSectionPoints(positions, indices, heights);
  return sectionFootprint(xz, heightM) ?? fallbackFootprint(heightM);
}

/** Tronco: cortes na altura do corpo do herói, limitados à metade de baixo do modelo. */
export function measureTrunkFootprint(positions: Positions, indices: Indices): SceneryFootprint {
  const { minY, maxY } = verticalRange(positions);
  const heightM = maxY - minY;
  const ceiling = minY + heightM / 2;
  const heights = SCENERY_COLLISION.TRUNK_SLICES_M.map((h) => Math.min(minY + h, ceiling));
  return footprintAtHeights(positions, indices, heights, heightM);
}

/** Pedra: cortes no meio de baixo, onde o herói encosta nela. */
export function measureRockFootprint(positions: Positions, indices: Indices): SceneryFootprint {
  const { minY, maxY } = verticalRange(positions);
  const heightM = maxY - minY;
  const heights = SCENERY_COLLISION.ROCK_SLICES.map((share) => minY + heightM * share);
  return footprintAtHeights(positions, indices, heights, heightM);
}

/** Desloca a pegada pelo giro e pela escala da instância, igual à matriz da tela. */
export function placedFootprintCenter(
  placement: FootprintPlacement,
  footprint: SceneryFootprint,
): { readonly x: number; readonly z: number } {
  const c = Math.cos(placement.yawRad);
  const s = Math.sin(placement.yawRad);
  const { offsetX: ox, offsetZ: oz } = footprint;
  return {
    x: placement.x + widthScale(placement) * (c * ox + s * oz),
    z: placement.z + widthScale(placement) * (c * oz - s * ox),
  };
}

export function trunkCollider(
  placement: FootprintPlacement,
  footprint: SceneryFootprint,
): SolidCollider {
  const center = placedFootprintCenter(placement, footprint);
  const top = Math.min(
    SCENERY_COLLISION.TRUNK_COLLIDER_HEIGHT_M,
    footprint.heightM * placement.scale,
  );
  return {
    x: center.x,
    y: placement.y - SCENERY_COLLISION.BASE_SINK_M,
    z: center.z,
    radiusM: Math.max(SCENERY_COLLISION.MIN_RADIUS_M, footprint.radiusM * widthScale(placement)),
    heightM: top + SCENERY_COLLISION.BASE_SINK_M,
  };
}

/** Pedra baixa (até o degrau) não tem corpo, para o herói não travar nela. */
export function rockCollider(
  placement: FootprintPlacement,
  footprint: SceneryFootprint,
): SolidCollider | null {
  const visibleHeightM = footprint.heightM * placement.scale;
  if (visibleHeightM <= SCENERY_COLLISION.MAX_STEP_HEIGHT_M) return null;
  const center = placedFootprintCenter(placement, footprint);
  return {
    x: center.x,
    y: placement.y - SCENERY_COLLISION.BASE_SINK_M,
    z: center.z,
    radiusM: Math.max(SCENERY_COLLISION.MIN_RADIUS_M, footprint.radiusM * widthScale(placement)),
    heightM: visibleHeightM + SCENERY_COLLISION.BASE_SINK_M,
  };
}
