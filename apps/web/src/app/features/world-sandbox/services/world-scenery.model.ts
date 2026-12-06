import { type WorldMapLayout, sampleTerrainHeight } from '@covenant/shared';

export type SceneryKind = 'tree' | 'rock';

export interface SceneryPlacement {
  readonly kind: SceneryKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly yawRad: number;
  readonly variant: number;
}

export interface BoundaryPost {
  readonly x: number;
  readonly z: number;
  readonly yawRad: number;
  readonly lengthM: number;
}

export const WORLD_SCENERY_RULES = {
  TREE_COUNT: 72,
  ROCK_COUNT: 36,
  MIN_SPACING_M: 3.2,
  CORE_CLEARANCE_M: 3,
  EDGE_CLEARANCE_M: 3,
  MAX_ATTEMPTS_FACTOR: 30,
  TREE_SCALE_RANGE: [0.8, 1.45],
  ROCK_SCALE_RANGE: [0.55, 1.35],
  VARIANT_COUNT: 2,
  BOUNDARY_SEGMENTS: 48,
} as const;

const SEED_SCALE = 1_000_003;
const TAU = Math.PI * 2;

export function createSeededRandom(seed: number): () => number {
  let state = Math.floor(seed * SEED_SCALE) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function lerp(range: readonly [number, number], t: number): number {
  return range[0] + (range[1] - range[0]) * t;
}

function isFarFromOthers(placed: readonly SceneryPlacement[], x: number, z: number): boolean {
  return placed.every(
    (other) => Math.hypot(other.x - x, other.z - z) >= WORLD_SCENERY_RULES.MIN_SPACING_M,
  );
}

function scaleRangeFor(kind: SceneryKind): readonly [number, number] {
  return kind === 'tree'
    ? WORLD_SCENERY_RULES.TREE_SCALE_RANGE
    : WORLD_SCENERY_RULES.ROCK_SCALE_RANGE;
}

function scatterKind(
  layout: WorldMapLayout,
  random: () => number,
  kind: SceneryKind,
  count: number,
  placed: SceneryPlacement[],
): void {
  const innerRadius = layout.flatCoreRadiusM + WORLD_SCENERY_RULES.CORE_CLEARANCE_M;
  const outerRadius = layout.playableRadiusM - WORLD_SCENERY_RULES.EDGE_CLEARANCE_M;
  const maxAttempts = count * WORLD_SCENERY_RULES.MAX_ATTEMPTS_FACTOR;
  let created = 0;
  for (let attempt = 0; attempt < maxAttempts && created < count; attempt += 1) {
    const angle = random() * TAU;
    const radius = Math.sqrt(lerp([innerRadius ** 2, outerRadius ** 2], random()));
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const y = sampleTerrainHeight(layout, x, z);
    if (y < layout.waterLevelM || !isFarFromOthers(placed, x, z)) continue;
    placed.push({
      kind,
      x,
      y,
      z,
      scale: lerp(scaleRangeFor(kind), random()),
      yawRad: random() * TAU,
      variant: Math.floor(random() * WORLD_SCENERY_RULES.VARIANT_COUNT),
    });
    created += 1;
  }
}

export function generateWorldScenery(layout: WorldMapLayout): readonly SceneryPlacement[] {
  const random = createSeededRandom(layout.terrainSeed);
  const placed: SceneryPlacement[] = [];
  scatterKind(layout, random, 'tree', WORLD_SCENERY_RULES.TREE_COUNT, placed);
  scatterKind(layout, random, 'rock', WORLD_SCENERY_RULES.ROCK_COUNT, placed);
  return placed;
}

export function generateBoundaryPosts(layout: WorldMapLayout): readonly BoundaryPost[] {
  const segments = WORLD_SCENERY_RULES.BOUNDARY_SEGMENTS;
  const lengthM = ((TAU * layout.playableRadiusM) / segments) * 1.08;
  return Array.from({ length: segments }, (_, index) => {
    const angle = (index / segments) * TAU;
    return {
      x: Math.cos(angle) * layout.playableRadiusM,
      z: Math.sin(angle) * layout.playableRadiusM,
      yawRad: -angle,
      lengthM,
    };
  });
}
