import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout } from './world-map-layout';
import {
  type MacroReliefParts,
  sampleMacroHeight,
  sampleMacroReliefParts,
} from './world-macro-relief';
import { sampleLandness } from './world-terrain-field';

/**
 * Forma do terreno num ponto (doc 37 §5), antes do bioma: a tarefa de coerência de biomas lê
 * isto para pôr pedreira na serra, pântano na baixada e deserto no planalto seco.
 */
export const LANDFORMS = [
  'mar',
  'costa',
  'planicie',
  'colinas',
  'serra',
  'planalto',
  'vale',
  'canion',
  'dolina',
] as const;
export type LandformKind = (typeof LANDFORMS)[number];

export const LANDFORM_RULES = {
  COAST_SHORE: 0.5,
  SINKHOLE_M: 2,
  CANYON_SHARE: 0.3,
  VALLEY_SHARE: 0.5,
  RANGE_SHARE: 0.3,
  PLATEAU_SHARE: 0.5,
  HILLS_M: 25,
  SLOPE_PROBE_M: 4,
} as const;

export interface Landform {
  readonly kind: LandformKind;
  /** Altura antes dos detalhes do bioma (m). */
  readonly heightM: number;
  /** Inclinação (subida por metro andado; 1 = 45°). */
  readonly slope: number;
  readonly parts: MacroReliefParts;
}

type LandformTest = readonly [kind: LandformKind, test: (parts: MacroReliefParts) => boolean];

const LANDFORM_TESTS: readonly LandformTest[] = [
  ['costa', (parts) => parts.shore < LANDFORM_RULES.COAST_SHORE],
  ['dolina', (parts) => parts.sinkholeDepthM > LANDFORM_RULES.SINKHOLE_M],
  ['canion', (parts) => parts.canyonShare > LANDFORM_RULES.CANYON_SHARE],
  ['vale', (parts) => parts.valleyShare > LANDFORM_RULES.VALLEY_SHARE],
  ['serra', (parts) => parts.rangeShare > LANDFORM_RULES.RANGE_SHARE],
  ['planalto', (parts) => parts.plateauShare > LANDFORM_RULES.PLATEAU_SHARE],
  ['colinas', (parts) => parts.heightM > LANDFORM_RULES.HILLS_M],
];

function slopeAt(layout: WorldMapLayout, point: PlanarPoint): number {
  const probe = LANDFORM_RULES.SLOPE_PROBE_M;
  const east = sampleMacroHeight(layout, { x: point.x + probe, z: point.z });
  const west = sampleMacroHeight(layout, { x: point.x - probe, z: point.z });
  const north = sampleMacroHeight(layout, { x: point.x, z: point.z + probe });
  const south = sampleMacroHeight(layout, { x: point.x, z: point.z - probe });
  return Math.hypot(east - west, north - south) / (2 * probe);
}

export function sampleLandform(layout: WorldMapLayout, point: PlanarPoint): Landform {
  const parts = sampleMacroReliefParts(layout, point);
  const heightM = sampleMacroHeight(layout, point);
  const slope = slopeAt(layout, point);
  if (sampleLandness(layout, point) < 0) return { kind: 'mar', heightM, slope, parts };
  const match = LANDFORM_TESTS.find(([, test]) => test(parts));
  return { kind: match ? match[0] : 'planicie', heightM, slope, parts };
}
