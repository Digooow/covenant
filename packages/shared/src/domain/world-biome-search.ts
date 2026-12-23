import { type WorldBiome, sampleBiomeWeights } from './world-biome-field';
import { type PlanarPoint } from './world-hex-grid';
import { type WorldMapLayout, worldPeriod } from './world-map-layout';
import { sampleNaturalHeight } from './world-terrain-field';

/**
 * Procura o lugar mais perto de `near` onde um bioma domina de verdade (com folga em volta).
 * Serve aos testes e às ferramentas do criador ("me leve a um deserto"), já que os biomas
 * saem do clima e do relevo e não ficam em posições fixas.
 */
export const BIOME_SEARCH = {
  STEP_M: 40,
  MARGIN_M: 24,
  MIN_SHARE: 0.6,
  MIN_LAND_M: 0.5,
} as const;

export interface BiomeSearchOptions {
  readonly near?: PlanarPoint;
  readonly maxRadiusM?: number;
  /** Peso mínimo do bioma no ponto e nas quatro pontas da folga. */
  readonly minShare?: number;
  /** Folga em volta do ponto onde o bioma também precisa dominar. */
  readonly marginM?: number;
}

function dominates(
  layout: WorldMapLayout,
  point: PlanarPoint,
  biome: WorldBiome,
  minShare: number,
  margin: number,
): boolean {
  if (sampleNaturalHeight(layout, point) < layout.waterLevelM + BIOME_SEARCH.MIN_LAND_M) {
    return false;
  }
  const probes = [
    point,
    { x: point.x + margin, z: point.z },
    { x: point.x - margin, z: point.z },
    { x: point.x, z: point.z + margin },
    { x: point.x, z: point.z - margin },
  ];
  return probes.every(
    (probe) => sampleBiomeWeights(layout, probe)[biome] >= BIOME_SEARCH.MIN_SHARE,
  );
}

function* squareRing(center: PlanarPoint, ring: number, step: number): Generator<PlanarPoint> {
  if (ring === 0) {
    yield center;
    return;
  }
  for (let k = -ring; k < ring; k += 1) {
    yield { x: center.x + k * step, z: center.z - ring * step };
    yield { x: center.x + ring * step, z: center.z + k * step };
    yield { x: center.x - k * step, z: center.z + ring * step };
    yield { x: center.x - ring * step, z: center.z - k * step };
  }
}

/** Ponto mais perto (em anéis quadrados) onde `biome` domina, ou `null` se não houver. */
export function findBiomeSite(
  layout: WorldMapLayout,
  biome: WorldBiome,
  options: BiomeSearchOptions = {},
): PlanarPoint | null {
  const near = options.near ?? { x: 0, z: 0 };
  const period = worldPeriod(layout);
  const limit = options.maxRadiusM ?? Math.max(period.x, period.z) / 2;
  const minShare = options.minShare ?? BIOME_SEARCH.MIN_SHARE;
  const margin = options.marginM ?? BIOME_SEARCH.MARGIN_M;
  const rings = Math.ceil(limit / BIOME_SEARCH.STEP_M);
  for (let ring = 0; ring <= rings; ring += 1) {
    for (const point of squareRing(near, ring, BIOME_SEARCH.STEP_M)) {
      if (dominates(layout, point, biome, minShare, margin)) return point;
    }
  }
  return null;
}
