import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, worldPeriod, wrappedPlanarDelta } from './world-map-layout';
import {
  isolineDistance,
  latticeValue,
  periodicValueNoise,
  wrapCell,
} from './world-periodic-noise';
import { sampleLandness, sampleNaturalHeight, worldSpawnSite } from './world-terrain-field';

/**
 * Relevo grande do planeta (doc 37 §5): serras, planaltos, vales de rio, cânions e dolinas na
 * escala de uma serra costeira real. Não depende do bioma: vem antes dele (o clima e as leis dos
 * biomas leem `sampleMacroHeight` e `sampleLandform`). Um campo de soerguimento decide onde nasce
 * serra, um de aridez decide os planaltos, e a praça de Joinville fica na baixada.
 */
type NoiseOctave = readonly [cellM: number, share: number, salt: number];

export const MACRO_RELIEF = {
  WARP: { CELL_M: 1_700, AMPLITUDE_M: 600, SALT_X: 3_001, SALT_Z: 3_011 },
  /** Campos largos (0 a 1) que decidem a forma: soerguimento (serras) e aridez (planaltos). */
  FIELDS: {
    UPLIFT: [1_200, 400, 3_701, 3_709],
    ARIDITY: [1_400, 450, 3_801, 3_809],
    DETAIL_SHARE: 0.25,
    CONTRAST: 2.2,
  },
  /** Dobra extra só no traçado de vales e cânions: o curso serpenteia em vez de seguir reto. */
  MEANDER: { CELL_M: 640, AMPLITUDE_M: 220, SALT_X: 3_021, SALT_Z: 3_031 },
  RANGE: {
    UPLIFT_START: 0.52,
    UPLIFT_FULL: 0.82,
    MASK_POWER: 1.5,
    BASE_SHARE: 0.3,
    PEAK_M: 1_100,
    /** Multifractal de cristas: cada oitava só pesa onde a anterior já é crista. */
    OCTAVES: [
      [3_200, 0.5, 3_101],
      [1_500, 0.27, 3_111],
      [700, 0.15, 3_121],
      [320, 0.08, 3_131],
    ] as readonly NoiseOctave[],
    DETAIL_GAIN: 2,
  },
  FOOTHILLS: {
    UPLIFT_START: 0.25,
    UPLIFT_FULL: 0.6,
    AMPLITUDE_M: 90,
    OCTAVES: [
      [900, 0.6, 3_201],
      [380, 0.4, 3_211],
    ] as readonly NoiseOctave[],
  },
  PLATEAU: {
    CELL_M: 2_600,
    SALT: 3_301,
    START: 0.55,
    EDGE: 0.04,
    LEVEL_M: 220,
    TOP_CELL_M: 700,
    TOP_SALT: 3_311,
    TOP_M: 18,
    ARIDITY_START: 0.55,
    ARIDITY_FULL: 0.75,
  },
  VALLEY: { CELL_M: 2_200, SALT: 3_401, HALF_WIDTH_M: 70, WALL_M: 450, FLOOR_SHARE: 0.03 },
  CANYON: {
    CELL_M: 1_400,
    SALT: 3_501,
    HALF_WIDTH_M: 18,
    WALL_M: 40,
    DEPTH_M: 160,
    STEP_M: 22,
    STEP_EDGE: 0.3,
  },
  SINKHOLE: {
    CELL_M: 900,
    SALT: 3_601,
    CHANCE: 0.22,
    /** Mais dolinas nos contrafortes rochosos (relevo cárstico). */
    KARST_CHANCE: 0.6,
    MIN_RADIUS_M: 15,
    MAX_RADIUS_M: 70,
    DEPTH_RATIO: 0.55,
    CENTER_MARGIN: 0.2,
  },
  /** Faixa de `sampleLandness` em que o relevo nasce da linha da costa terra adentro. */
  SHORE: { START: 0.02, FULL: 0.5 },
  SPAWN_CALM: { INNER_M: 450, OUTER_M: 1_400 },
  ISOLINE_PROBE_M: 4,
  MEDIAN_LEVEL: 0.5,
} as const;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

type WarpSpec = {
  readonly CELL_M: number;
  readonly AMPLITUDE_M: number;
  readonly SALT_X: number;
  readonly SALT_Z: number;
};

function warped(
  layout: WorldMapLayout,
  point: PlanarPoint,
  { CELL_M, AMPLITUDE_M, SALT_X, SALT_Z }: WarpSpec = MACRO_RELIEF.WARP,
): PlanarPoint {
  return {
    x: point.x + (periodicValueNoise(layout, point, CELL_M, SALT_X) - 0.5) * 2 * AMPLITUDE_M,
    z: point.z + (periodicValueNoise(layout, point, CELL_M, SALT_Z) - 0.5) * 2 * AMPLITUDE_M,
  };
}

function octaves(layout: WorldMapLayout, point: PlanarPoint, list: readonly NoiseOctave[]) {
  let sum = 0;
  for (const [cellM, share, salt] of list) {
    sum += periodicValueNoise(layout, point, cellM, salt) * share;
  }
  return sum;
}

/** Crista: 1 na linha do meio do ruído, caindo para os lados (serra com cumes finos). */
export function ridgeShape(value: number): number {
  const crest = 1 - Math.abs(value * 2 - 1);
  return crest * crest;
}

/** Cristas em várias escalas; o detalhe fino só aparece em cima das cristas grandes. */
function ridgedMultifractal(layout: WorldMapLayout, point: PlanarPoint): number {
  let sum = 0;
  let weight = 1;
  for (const [cellM, share, salt] of MACRO_RELIEF.RANGE.OCTAVES) {
    const crest = ridgeShape(periodicValueNoise(layout, point, cellM, salt)) * weight;
    sum += crest * share;
    weight = clamp01(crest * MACRO_RELIEF.RANGE.DETAIL_GAIN);
  }
  return sum;
}

/** Distância até a linha de nível do meio de um ruído dobrado: o traçado de vales e cânions. */
function courseDistance(layout: WorldMapLayout, point: PlanarPoint, cellM: number, salt: number) {
  return isolineDistance(
    (probe) =>
      periodicValueNoise(
        layout,
        warped(layout, warped(layout, probe), MACRO_RELIEF.MEANDER),
        cellM,
        salt,
      ) - MACRO_RELIEF.MEDIAN_LEVEL,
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

function sinkholeDepth(layout: WorldMapLayout, point: PlanarPoint, karst: number): number {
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

function spawnCalm(layout: WorldMapLayout, point: PlanarPoint): number {
  const { INNER_M, OUTER_M } = MACRO_RELIEF.SPAWN_CALM;
  const delta = wrappedPlanarDelta(layout, worldSpawnSite(layout).center, point);
  return smoothstep(INNER_M, OUTER_M, Math.hypot(delta.x, delta.z));
}

type FieldSpec = readonly [cellM: number, detailCellM: number, salt: number, detailSalt: number];

/** Campo largo de 0 a 1 com contraste (a mesma receita dos campos de clima). */
function broadField(
  layout: WorldMapLayout,
  point: PlanarPoint,
  [cellM, detailCellM, salt, detailSalt]: FieldSpec,
): number {
  const { DETAIL_SHARE, CONTRAST } = MACRO_RELIEF.FIELDS;
  const mixed =
    periodicValueNoise(layout, point, cellM, salt) * (1 - DETAIL_SHARE) +
    periodicValueNoise(layout, point, detailCellM, detailSalt) * DETAIL_SHARE;
  return clamp01(0.5 + (mixed - 0.5) * CONTRAST);
}

interface ReliefLift {
  readonly lift: number;
  readonly rangeShare: number;
  readonly foothillShare: number;
  readonly plateauShare: number;
}

function liftAt(layout: WorldMapLayout, point: PlanarPoint, shaped: PlanarPoint): ReliefLift {
  const { RANGE, FOOTHILLS, PLATEAU, FIELDS } = MACRO_RELIEF;
  const uplift = broadField(layout, shaped, FIELDS.UPLIFT);
  const rangeShare = smoothstep(RANGE.UPLIFT_START, RANGE.UPLIFT_FULL, uplift);
  const ranges =
    rangeShare > 0
      ? rangeShare ** RANGE.MASK_POWER *
        (RANGE.BASE_SHARE + (1 - RANGE.BASE_SHARE) * ridgedMultifractal(layout, shaped)) *
        RANGE.PEAK_M
      : 0;
  const foothillShare = smoothstep(FOOTHILLS.UPLIFT_START, FOOTHILLS.UPLIFT_FULL, uplift);
  const foothills =
    foothillShare > 0
      ? foothillShare * octaves(layout, shaped, FOOTHILLS.OCTAVES) * FOOTHILLS.AMPLITUDE_M
      : 0;
  const aridity = broadField(layout, shaped, FIELDS.ARIDITY);
  const dryness =
    smoothstep(PLATEAU.ARIDITY_START, PLATEAU.ARIDITY_FULL, aridity) * (1 - rangeShare);
  const mesa =
    dryness > 0
      ? smoothstep(
          PLATEAU.START,
          PLATEAU.START + PLATEAU.EDGE,
          periodicValueNoise(layout, shaped, PLATEAU.CELL_M, PLATEAU.SALT),
        )
      : 0;
  const plateauShare = dryness * mesa;
  const plateau =
    plateauShare > 0
      ? plateauShare *
        (PLATEAU.LEVEL_M +
          periodicValueNoise(layout, point, PLATEAU.TOP_CELL_M, PLATEAU.TOP_SALT) * PLATEAU.TOP_M)
      : 0;
  return { lift: ranges + foothills + plateau, rangeShare, foothillShare, plateauShare };
}

function insideCourse(layout: WorldMapLayout, point: PlanarPoint, spec: CourseSpec): number {
  const distance = courseDistance(layout, point, spec.CELL_M, spec.SALT);
  return 1 - smoothstep(spec.HALF_WIDTH_M, spec.HALF_WIDTH_M + spec.WALL_M, distance);
}

type CourseSpec = {
  readonly CELL_M: number;
  readonly SALT: number;
  readonly HALF_WIDTH_M: number;
  readonly WALL_M: number;
};

/** Peças do relevo grande num ponto: a altura somada e quanto de cada forma existe ali. */
export interface MacroReliefParts {
  /** Metros somados ao chão (negativo no fundo das dolinas). */
  readonly heightM: number;
  /** 0 no mar, 1 terra adentro, depois da faixa da costa. */
  readonly shore: number;
  readonly rangeShare: number;
  readonly plateauShare: number;
  /** 1 no fundo de um vale de rio, 0 fora dele. */
  readonly valleyShare: number;
  readonly canyonShare: number;
  readonly sinkholeDepthM: number;
}

const FLAT_PARTS: MacroReliefParts = {
  heightM: 0,
  shore: 0,
  rangeShare: 0,
  plateauShare: 0,
  valleyShare: 0,
  canyonShare: 0,
  sinkholeDepthM: 0,
};

/** Relevo grande sem depender do bioma: o clima e as leis dos biomas leem daqui. */
export function sampleMacroReliefParts(
  layout: WorldMapLayout,
  point: PlanarPoint,
): MacroReliefParts {
  const { SHORE, VALLEY, CANYON } = MACRO_RELIEF;
  const shore = smoothstep(SHORE.START, SHORE.FULL, sampleLandness(layout, point));
  if (shore <= 0) return FLAT_PARTS;
  const keep = shore * spawnCalm(layout, point);
  if (keep <= 0) return { ...FLAT_PARTS, shore };
  const shaped = warped(layout, point);
  const lifted = liftAt(layout, point, shaped);
  const valley = insideCourse(layout, point, VALLEY);
  const raised = lifted.lift * (1 - valley * (1 - VALLEY.FLOOR_SHARE));
  const canyon = lifted.plateauShare > 0 ? insideCourse(layout, point, CANYON) : 0;
  const cut = canyon > 0 ? steppedDepth(canyon * CANYON.DEPTH_M) * lifted.plateauShare : 0;
  const sinkhole = sinkholeDepth(layout, point, lifted.foothillShare);
  return {
    heightM: keep * (raised - cut - sinkhole),
    shore,
    rangeShare: keep * lifted.rangeShare,
    plateauShare: keep * lifted.plateauShare,
    valleyShare: keep * valley,
    canyonShare: keep * canyon * lifted.plateauShare,
    sinkholeDepthM: keep * sinkhole,
  };
}

/** Metros que o relevo grande soma ao chão (negativo no fundo de dolinas). */
export function sampleMacroRelief(layout: WorldMapLayout, point: PlanarPoint): number {
  return sampleMacroReliefParts(layout, point).heightM;
}

/** Altura do chão antes dos detalhes do bioma: terra e mar mais o relevo grande. */
export function sampleMacroHeight(layout: WorldMapLayout, point: PlanarPoint): number {
  return sampleNaturalHeight(layout, point) + sampleMacroRelief(layout, point);
}
