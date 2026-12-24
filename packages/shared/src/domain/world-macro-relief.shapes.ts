import { type PlanarPoint } from './world-hex-grid';
import { MACRO_RELIEF, type NoiseOctave } from './world-macro-relief.config';
import { type WorldMapLayout, worldPeriod } from './world-map-layout';
import {
  isolineDistance,
  latticeValue,
  periodicValueNoise,
  rotatedValueNoise,
  wrapCell,
} from './world-periodic-noise';

/** Formas usadas pelo relevo grande: cristas, degraus, cursos de rio, dolinas e campos largos. */
export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

type WarpSpec = {
  readonly CELL_SHARE: number;
  readonly AMPLITUDE_SHARE: number;
  readonly SALT_X: number;
  readonly SALT_Z: number;
};

export function planetSpan(layout: WorldMapLayout): number {
  return worldPeriod(layout).z;
}

export function warped(
  layout: WorldMapLayout,
  point: PlanarPoint,
  spec: WarpSpec = MACRO_RELIEF.WARP,
): PlanarPoint {
  const planet = planetSpan(layout);
  const cell = spec.CELL_SHARE * planet;
  const amplitude = spec.AMPLITUDE_SHARE * planet;
  return {
    x: point.x + (periodicValueNoise(layout, point, cell, spec.SALT_X) - 0.5) * 2 * amplitude,
    z: point.z + (periodicValueNoise(layout, point, cell, spec.SALT_Z) - 0.5) * 2 * amplitude,
  };
}

export function octaves(layout: WorldMapLayout, point: PlanarPoint, list: readonly NoiseOctave[]) {
  const planet = planetSpan(layout);
  let sum = 0;
  for (const [cellShare, share, salt] of list) {
    sum += periodicValueNoise(layout, point, cellShare * planet, salt) * share;
  }
  return sum;
}

/** Crista: 1 na linha do meio do ruído, caindo para os lados (serra com cumes finos). */
export function ridgeShape(value: number): number {
  const crest = 1 - Math.abs(value * 2 - 1);
  return crest * crest;
}

/**
 * Cristas em várias escalas: cada oitava só pesa onde a anterior já é crista, e as oitavas finas
 * viram ondulação comum em vez de crista, para não enrugar o chão. Cada oitava usa a grade girada
 * num ângulo diferente, para as cristas não seguirem os eixos do mapa.
 */
export function ridgedMultifractal(
  layout: WorldMapLayout,
  point: PlanarPoint,
  firstOctave = 0,
  octaveCount: number = MACRO_RELIEF.RANGE.OCTAVES.length,
): number {
  const { OCTAVES, DETAIL_GAIN, CRESTS } = MACRO_RELIEF.RANGE;
  const planet = planetSpan(layout);
  let sum = 0;
  let weight = 1;
  OCTAVES.slice(firstOctave, firstOctave + octaveCount).forEach(
    ([cellShare, share, salt], index) => {
      const octave = index + firstOctave;
      const twist = CRESTS.TWISTS[octave % CRESTS.TWISTS.length];
      const noise = rotatedValueNoise(layout, point, cellShare * planet, salt, twist);
      const ridged = octave < CRESTS.SMOOTH_FROM;
      const shaped = ridged ? roundedRidge(noise) : noise;
      sum += shaped * weight * share;
      if (ridged) weight = softCap(shaped * DETAIL_GAIN);
    },
  );
  return sum;
}

/** Crista de quina levemente arredondada (uma quina viva vira risco na luz da encosta). */
function roundedRidge(value: number): number {
  const round = MACRO_RELIEF.RANGE.CRESTS.ROUND;
  const level = Math.max(0, 1 + round - Math.sqrt((value * 2 - 1) ** 2 + round * round));
  return level * level;
}

/** Sobe até 1 e para de leve, sem quina. */
function softCap(value: number): number {
  const t = clamp01(value);
  return t * (2 - t);
}

/**
 * Distância até a linha de nível do meio de um ruído dobrado: o traçado de vales e cânions. A
 * dobra é medida uma vez no ponto e vale para as sondas em volta (a largura do vale varia um pouco
 * com a dobra, como num rio de verdade), o que poupa quatro ruídos por sonda.
 */
function courseDistance(
  layout: WorldMapLayout,
  point: PlanarPoint,
  cellShare: number,
  salt: number,
) {
  const cellM = cellShare * planetSpan(layout);
  const bent = warped(layout, warped(layout, point), MACRO_RELIEF.MEANDER);
  const shiftX = bent.x - point.x;
  const shiftZ = bent.z - point.z;
  return isolineDistance(
    (probe) =>
      periodicValueNoise(layout, { x: probe.x + shiftX, z: probe.z + shiftZ }, cellM, salt) -
      MACRO_RELIEF.MEDIAN_LEVEL,
    point,
    MACRO_RELIEF.ISOLINE_PROBE_M,
  );
}

/** Degraus com quina suave: paredes de cânion em camadas, como rocha sedimentar. */
export function steppedDepth(depthM: number): number {
  const { STEP_M, STEP_EDGE } = MACRO_RELIEF.CANYON;
  const level = Math.floor(depthM / STEP_M);
  const within = depthM / STEP_M - level;
  return (level + smoothstep(1 - STEP_EDGE, 1, within)) * STEP_M;
}

export function sinkholeDepth(layout: WorldMapLayout, point: PlanarPoint, karst: number): number {
  const { CELL_M, SALT, CHANCE, KARST_CHANCE, MIN_RADIUS_M, MAX_RADIUS_M, DEPTH_RATIO } =
    MACRO_RELIEF.SINKHOLE;
  const margin = MACRO_RELIEF.SINKHOLE.CENTER_MARGIN;
  const period = worldPeriod(layout);
  const cellsX = Math.max(1, Math.round(period.x / CELL_M));
  const cellsZ = Math.max(1, Math.round(period.z / CELL_M));
  const sizeX = period.x / cellsX;
  const sizeZ = period.z / cellsZ;
  const i = Math.floor(point.x / sizeX);
  const j = Math.floor(point.z / sizeZ);
  const ci = wrapCell(i, cellsX);
  const cj = wrapCell(j, cellsZ);
  const chance = CHANCE + (KARST_CHANCE - CHANCE) * karst;
  if (latticeValue(ci, cj, SALT) >= chance) return 0;
  const span = 1 - 2 * margin;
  const cx = (i + margin + span * latticeValue(ci, cj, SALT + 1)) * sizeX;
  const cz = (j + margin + span * latticeValue(ci, cj, SALT + 2)) * sizeZ;
  const radius = MIN_RADIUS_M + (MAX_RADIUS_M - MIN_RADIUS_M) * latticeValue(ci, cj, SALT + 3);
  const reach = clamp01(1 - Math.hypot(point.x - cx, point.z - cz) / radius);
  if (reach <= 0) return 0;
  const bowl = 1 - (1 - reach) * (1 - reach);
  return bowl * bowl * radius * DEPTH_RATIO;
}

type FieldSpec = readonly [
  cellShare: number,
  detailShare: number,
  salt: number,
  detailSalt: number,
];

/** Campo largo de 0 a 1 com contraste (a mesma receita dos campos de clima). */
export function broadField(
  layout: WorldMapLayout,
  point: PlanarPoint,
  [cellShare, detailCellShare, salt, detailSalt]: FieldSpec,
): number {
  const { DETAIL_SHARE, CONTRAST } = MACRO_RELIEF.FIELDS;
  const planet = planetSpan(layout);
  const mixed =
    periodicValueNoise(layout, point, cellShare * planet, salt) * (1 - DETAIL_SHARE) +
    periodicValueNoise(layout, point, detailCellShare * planet, detailSalt) * DETAIL_SHARE;
  return clamp01(0.5 + (mixed - 0.5) * CONTRAST);
}

/** Cristas paralelas à borda da placa, com a fase dobrada por ruído para não ficarem retas. */
export function parallelCrests(layout: WorldMapLayout, point: PlanarPoint, edgeM: number): number {
  const { SPACING_SHARE, PHASE_CELL_SHARE, SALT } = MACRO_RELIEF.RANGE.PARALLEL;
  const planet = planetSpan(layout);
  const wobble = periodicValueNoise(layout, point, PHASE_CELL_SHARE * planet, SALT) - 0.5;
  const phase = (Math.PI * edgeM) / (SPACING_SHARE * planet) + wobble * 3 * Math.PI;
  return ((1 - Math.cos(2 * phase)) / 2) ** 1.5;
}

export function insideCourse(layout: WorldMapLayout, point: PlanarPoint, spec: CourseSpec): number {
  const distance = courseDistance(layout, point, spec.CELL_SHARE, spec.SALT);
  return 1 - smoothstep(spec.HALF_WIDTH_M, spec.HALF_WIDTH_M + spec.WALL_M, distance);
}

/** Vale em V de fundo arredondado: 1 no leito, caindo em curva até 0 no alto das encostas. */
export function valleyProfile(
  layout: WorldMapLayout,
  point: PlanarPoint,
  spec: CourseSpec & { readonly PROFILE_POWER: number },
): number {
  const distance = courseDistance(layout, point, spec.CELL_SHARE, spec.SALT);
  const t = clamp01(distance / spec.WALL_M);
  const floor = spec.HALF_WIDTH_M / spec.WALL_M;
  const rounded = (Math.hypot(t, floor) - floor) / (Math.hypot(1, floor) - floor);
  return (1 - rounded) ** spec.PROFILE_POWER;
}

export type CourseSpec = {
  readonly CELL_SHARE: number;
  readonly SALT: number;
  readonly HALF_WIDTH_M: number;
  readonly WALL_M: number;
};
