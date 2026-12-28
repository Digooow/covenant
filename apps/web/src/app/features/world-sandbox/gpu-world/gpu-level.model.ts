/**
 * Versão de cada objeto pelo tamanho dele na tela (doc 41 §2). A mesma conta roda na placa
 * (`gpu-cull.wgsl.ts`) e aqui, onde serve para saber quais malhas podem aparecer e para os testes.
 */
export const GPU_LEVEL_RULES = {
  /** Triângulos da versão por pixel que o objeto cobre: menos que isso, a versão mais leve entra. */
  TRIANGLES_PER_PIXEL: 0.8,
  /** Parte do quadrado (altura × altura) que uma planta cobre de verdade. */
  COVERED_SHARE: 0.55,
  /** Cada objeto troca num tamanho próprio (±8%), para a troca não formar um anel. */
  SPREAD: 0.16,
  /** Altura em pixels abaixo da qual um tufo vira o cartaz dele (as folhas já são menores que um pixel). */
  CARD_MAX_PX: 8,
  /** Altura em pixels abaixo da qual a árvore vira a casca leve: acima disso ainda se veem as folhas. */
  SHELL_MAX_PX: 10,
  /** O `-far` das plantas (~120 triângulos) perde folhas: só entra quando elas já não se separam. */
  THIN_MAX_PX: 12,
  THIN_TRIANGLES: 200,
  /** A casca do arbusto (320 triângulos) entra quando as folhas dele já têm uns 2 pixels. */
  BUSH_SHELL_MAX_PX: 22,
  /** Versão com quase os mesmos triângulos da anterior não ganha malha própria. */
  SAME_LEVEL_SHARE: 0.85,
  /** Planta baixa vista de cima conta só esta parte da altura: o tufo 3D cobre menos chão que o cartaz. */
  FROM_ABOVE_SHARE: 0.6,
  LOW_PLANT_MAX_M: 2.5,
  /** O miúdo do chão acaba espalhado (±25% do alcance), sem formar um círculo. */
  REACH_SPREAD: 0.25,
  /** Pedra menor que isto não chega a pintar um pixel. */
  STONE_MIN_PX: 0.25,
} as const;

export interface GpuLevelInput {
  readonly slot: number;
  readonly triangles: number;
  /** Só pode ser usada abaixo desta altura na tela (cartaz, casca lisa). */
  readonly maxPx?: number;
}

export interface GpuModelLevel {
  readonly slot: number;
  /** Tamanho na tela (px) a partir do qual esta versão é usada. */
  readonly minPx: number;
}

export interface GpuModelSpec {
  readonly levels: readonly GpuModelLevel[];
  readonly shadowSlot: number | null;
  readonly heightM: number;
  /** Esfera que contém o modelo no tamanho 1, com o centro a `centerY` do pé. */
  readonly centerY: number;
  readonly radius: number;
  /** Além disto (m, no chão, contado da câmera) o miúdo não é desenhado; infinito para o resto. */
  readonly maxDistanceM: number;
  readonly minPx: number;
}

export function minPxForTriangles(triangles: number): number {
  const { TRIANGLES_PER_PIXEL, COVERED_SHARE } = GPU_LEVEL_RULES;
  return Math.sqrt(triangles / (TRIANGLES_PER_PIXEL * COVERED_SHARE));
}

/** Da versão mais pesada para a mais leve; a última vale para qualquer tamanho. */
export function levelsByScreenSize(inputs: readonly GpuLevelInput[]): GpuModelLevel[] {
  const sorted = [...inputs].sort((a, b) => b.triangles - a.triangles);
  let ceiling = Number.POSITIVE_INFINITY;
  return sorted.map((input, index) => {
    const next = sorted[index + 1];
    const wanted = next ? minPxForTriangles(input.triangles) : 0;
    ceiling = Math.min(ceiling, wanted, next?.maxPx ?? Infinity);
    return { slot: input.slot, minPx: ceiling };
  });
}

/** Pixels por metro a 1 m da câmera. */
export function pixelsPerMeterAtOne(renderHeightPx: number, fovRad: number): number {
  return renderHeightPx / (2 * Math.tan(fovRad / 2));
}

export function isLowPlant(spec: Pick<GpuModelSpec, 'heightM'>): boolean {
  return spec.heightM <= GPU_LEVEL_RULES.LOW_PLANT_MAX_M;
}

export interface LevelViewpoint {
  readonly pxPerMeter: number;
  readonly distanceM: number;
  /** 0 na altura do objeto, 1 bem de cima. */
  readonly steepness: number;
  readonly scale: number;
  readonly roll: number;
}

export function screenSizePx(spec: GpuModelSpec, view: LevelViewpoint): number {
  const { SPREAD, FROM_ABOVE_SHARE } = GPU_LEVEL_RULES;
  const size = (spec.heightM * view.scale * view.pxPerMeter) / Math.max(view.distanceM, 0.1);
  const spread = 1 - SPREAD / 2 + SPREAD * view.roll;
  const above = isLowPlant(spec) ? 1 - (1 - FROM_ABOVE_SHARE) * view.steepness : 1;
  return size * spread * above;
}

export function levelIndexFor(spec: GpuModelSpec, sizePx: number): number {
  const found = spec.levels.findIndex((level) => sizePx >= level.minPx);
  return found < 0 ? spec.levels.length - 1 : found;
}

export interface ModelSpan {
  readonly minScale: number;
  readonly maxScale: number;
}

/** Primeira e última versão que um grupo de objetos pode usar entre duas distâncias (com folga). */
export function levelRangeFor(
  spec: GpuModelSpec,
  span: ModelSpan,
  pxPerMeter: number,
  nearestM: number,
  farthestM: number,
): readonly [first: number, last: number] {
  const biggest = screenSizePx(spec, {
    pxPerMeter,
    distanceM: nearestM,
    steepness: 0,
    scale: span.maxScale,
    roll: 1,
  });
  const smallest = screenSizePx(spec, {
    pxPerMeter,
    distanceM: farthestM,
    steepness: 1,
    scale: span.minScale,
    roll: 0,
  });
  return [levelIndexFor(spec, biggest), levelIndexFor(spec, smallest)];
}
