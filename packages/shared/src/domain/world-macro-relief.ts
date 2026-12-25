import { type PlanarPoint } from './world-hex-grid';
import { MACRO_RELIEF } from './world-macro-relief.config';
import {
  broadField,
  clamp01,
  insideCourse,
  valleyProfile,
  octaves,
  parallelCrests,
  planetSpan,
  ridgedMultifractal,
  sinkholeDepth,
  smoothstep,
  steppedDepth,
  warped,
} from './world-macro-relief.shapes';
import { type WorldMapLayout, wrappedPlanarDelta } from './world-map-layout';
import { periodicValueNoise } from './world-periodic-noise';
import { TECTONICS, plateBoundaryAt, tectonicPoint } from './world-tectonics';
import { sampleLandness, sampleNaturalHeight, worldSpawnSite } from './world-terrain-field';

export { ridgeShape, steppedDepth } from './world-macro-relief.shapes';
/**
 * Relevo grande do planeta (doc 37 §5 e coerência §12): cordilheiras contínuas nas bordas de
 * placas que se chocam, serras antigas e gastas nas bordas velhas, vales em fenda onde as placas
 * se afastam, planaltos e cânions no seco, vales de rio cortando as serras. Não depende do bioma:
 * vem antes dele. Tamanhos horizontais em fração da volta norte–sul do planeta (`_SHARE`);
 * alturas em metros.
 */
export { MACRO_RELIEF } from './world-macro-relief.config';

function spawnCalm(layout: WorldMapLayout, point: PlanarPoint): number {
  const { INNER_M, OUTER_M } = MACRO_RELIEF.SPAWN_CALM;
  const delta = wrappedPlanarDelta(layout, worldSpawnSite(layout).center, point);
  return smoothstep(INNER_M, OUTER_M, Math.hypot(delta.x, delta.z));
}

interface ReliefLift {
  readonly lift: number;
  readonly rangeShare: number;
  readonly foothillShare: number;
  readonly plateauShare: number;
}

/** Cordilheira jovem: alta, contínua ao longo da borda onde as placas se chocam. */
function youngRange(layout: WorldMapLayout, point: PlanarPoint, shaped: PlanarPoint) {
  const { RANGE } = MACRO_RELIEF;
  const planet = planetSpan(layout);
  const boundary = plateBoundaryAt(layout, shaped, TECTONICS.YOUNG);
  const push = smoothstep(RANGE.CONVERGE_START, RANGE.CONVERGE_FULL, boundary.convergence);
  const belt = 1 - smoothstep(0, RANGE.BELT_SHARE * planet, boundary.edgeM);
  const share = push * belt;
  if (share <= 0) return { height: 0, share: 0, push, boundary };
  const crest =
    ridgedMultifractal(layout, point) *
    (1 - RANGE.PARALLEL.MIX + RANGE.PARALLEL.MIX * parallelCrests(layout, point, boundary.edgeM));
  const height = share ** RANGE.MASK_POWER * (RANGE.BASE_SHARE + (1 - RANGE.BASE_SHARE) * crest);
  return { height: height * RANGE.PEAK_M, share, push, boundary };
}

/** Serra antiga: mais baixa e arredondada, nas bordas de placas velhas. */
function oldRange(layout: WorldMapLayout, point: PlanarPoint, shaped: PlanarPoint) {
  const { OLD_RANGE, RANGE } = MACRO_RELIEF;
  const boundary = plateBoundaryAt(layout, shaped, TECTONICS.OLD);
  const push = smoothstep(OLD_RANGE.CONVERGE_START, RANGE.CONVERGE_FULL, boundary.convergence);
  const belt = 1 - smoothstep(0, OLD_RANGE.BELT_SHARE * planetSpan(layout), boundary.edgeM);
  const share = push * belt;
  if (share <= 0) return { height: 0, share: 0 };
  const rounded = Math.sqrt(ridgedMultifractal(layout, point, 1, OLD_RANGE.OCTAVES));
  const height = share ** OLD_RANGE.MASK_POWER * (0.3 + 0.7 * rounded) * OLD_RANGE.PEAK_M;
  return { height, share };
}

/** Vale em fenda onde as placas se afastam, com as bordas levantadas. */
function riftOffset(layout: WorldMapLayout, edgeM: number, convergence: number): number {
  const { RIFT } = MACRO_RELIEF;
  const pull = smoothstep(-RIFT.DIVERGE_START, -RIFT.DIVERGE_FULL, -convergence);
  if (pull <= 0) return 0;
  const planet = planetSpan(layout);
  const halfWidth = RIFT.HALF_WIDTH_SHARE * planet;
  const floor = 1 - smoothstep(halfWidth, halfWidth + RIFT.WALL_SHARE * planet, edgeM);
  const shoulder = 1 - smoothstep(halfWidth, RIFT.SHOULDER_SHARE * planet, edgeM);
  return pull * (shoulder * RIFT.SHOULDER_M * (1 - floor) - floor * RIFT.DEPTH_M);
}

function plateauLift(
  layout: WorldMapLayout,
  point: PlanarPoint,
  shaped: PlanarPoint,
  range: number,
) {
  const { PLATEAU, FIELDS } = MACRO_RELIEF;
  const planet = planetSpan(layout);
  const aridity = broadField(layout, shaped, FIELDS.ARIDITY);
  const dryness = smoothstep(PLATEAU.ARIDITY_START, PLATEAU.ARIDITY_FULL, aridity) * (1 - range);
  if (dryness <= 0) return { height: 0, share: 0 };
  const mesa = smoothstep(
    PLATEAU.START,
    PLATEAU.START + PLATEAU.EDGE,
    periodicValueNoise(layout, shaped, PLATEAU.CELL_SHARE * planet, PLATEAU.SALT),
  );
  const share = dryness * mesa;
  const top = periodicValueNoise(layout, point, PLATEAU.TOP_CELL_SHARE * planet, PLATEAU.TOP_SALT);
  return { height: share * (PLATEAU.LEVEL_M + top * PLATEAU.TOP_M), share };
}

function liftAt(layout: WorldMapLayout, point: PlanarPoint, shaped: PlanarPoint): ReliefLift {
  const { FOOTHILLS } = MACRO_RELIEF;
  const plates = tectonicPoint(layout, shaped);
  const young = youngRange(layout, point, plates);
  const old = oldRange(layout, point, plates);
  const rangeShare = Math.max(young.share, old.share * 0.7);
  const reach = 1 - smoothstep(0, FOOTHILLS.BAND_SHARE * planetSpan(layout), young.boundary.edgeM);
  const foothillShare = clamp01(Math.max(reach * young.push, old.share));
  const hills = octaves(layout, shaped, FOOTHILLS.OCTAVES);
  const foothills = hills * (foothillShare * FOOTHILLS.AMPLITUDE_M + FOOTHILLS.LOWLAND_M);
  const rift = riftOffset(layout, young.boundary.edgeM, young.boundary.convergence);
  const plateau = plateauLift(layout, point, shaped, rangeShare);
  const lift = Math.max(young.height, old.height) + foothills + rift + plateau.height;
  return { lift, rangeShare, foothillShare, plateauShare: plateau.share };
}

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

type ValleySpec = typeof MACRO_RELIEF.VALLEY & { readonly WALL_M: number };

const VALLEY_SPECS = new WeakMap<WorldMapLayout, ValleySpec>();

function valleySpecFor(layout: WorldMapLayout): ValleySpec {
  const cached = VALLEY_SPECS.get(layout);
  if (cached) return cached;
  const spec: ValleySpec = {
    ...MACRO_RELIEF.VALLEY,
    WALL_M: MACRO_RELIEF.VALLEY.WALL_SHARE * planetSpan(layout),
  };
  VALLEY_SPECS.set(layout, spec);
  return spec;
}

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
  const valley = valleyProfile(layout, point, valleySpecFor(layout));
  const raised =
    lifted.lift > 0 ? lifted.lift * (1 - valley * (1 - VALLEY.FLOOR_SHARE)) : lifted.lift;
  const mesa = smoothstep(CANYON.MESA_START, CANYON.MESA_FULL, lifted.plateauShare);
  const canyon = mesa > 0 ? insideCourse(layout, point, CANYON) : 0;
  const cut = canyon > 0 ? steppedDepth(canyon * CANYON.DEPTH_M * mesa) : 0;
  const sinkhole = sinkholeDepth(layout, point, lifted.foothillShare);
  return {
    heightM: keep * (raised - cut - sinkhole),
    shore,
    rangeShare: keep * lifted.rangeShare,
    plateauShare: keep * lifted.plateauShare,
    valleyShare: keep * valley,
    canyonShare: keep * canyon * mesa,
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
