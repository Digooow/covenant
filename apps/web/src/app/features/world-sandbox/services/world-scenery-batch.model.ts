import { GrowableFloat32 } from './world-float-buffer.util';
import type { SceneryDetail } from './world-scenery-detail.model';
import {
  type FocusPoint,
  type RegionBounds,
  boundsOfBuckets,
  expandTransformBucket,
  placementDetail,
} from './world-scenery-focus';
import {
  type PackedScenery,
  createScratchPlacement,
  forEachPackedPlacement,
} from './world-scenery-pack.model';
import { isCulledMicroProp } from './world-scenery-region-index.util';
import shapesData from './world-scenery-shapes.data.json';
import type { SceneryKind, SceneryPlacement } from './world-scenery.model';

const { treeShape: TREE_SHAPE, rockShape: ROCK_SHAPE } = shapesData;

export const SHADOW_CASTER_RADIUS_M = 60;
const SHADOW_CASTER_RADIUS_SQ = SHADOW_CASTER_RADIUS_M * SHADOW_CASTER_RADIUS_M;
export const SHADOW_ALTITUDE_MAX_M = 70;

export const NATURE_SHADOW_KINDS: ReadonlySet<SceneryKind> = new Set([
  'tree',
  'pine',
  'deadTree',
  'rock',
  'boulder',
  'cactus',
]);

export function shouldCastShadowProxy(
  focus: FocusPoint | null,
  placement: SceneryPlacement,
): boolean {
  if (!NATURE_SHADOW_KINDS.has(placement.kind)) return false;
  if (!focus) return true;
  const dx = placement.x - focus.x;
  const dz = placement.z - focus.z;
  if (dx * dx + dz * dz > SHADOW_CASTER_RADIUS_SQ) {
    return false;
  }
  return focus.y === undefined || Math.abs(focus.y - placement.y) <= SHADOW_ALTITUDE_MAX_M;
}

export interface SceneryTemplateSpec {
  readonly id: number;
  readonly radiusXZ: number;
  readonly minY: number;
  readonly maxY: number;
  readonly heightM: number;
  readonly castsShadow: boolean;
}

export type SceneryKindIdMap = Readonly<Record<SceneryKind, readonly number[]>>;

export type SceneryCatalogSnapshot =
  | {
      readonly kind: 'nature';
      readonly version: number;
      readonly templates: readonly SceneryTemplateSpec[];
      readonly byDetail: Readonly<Record<SceneryDetail, SceneryKindIdMap>>;
      readonly meioMaxRing: number;
      readonly fullDetail: boolean;
      readonly hasShadowProxy: boolean;
    }
  | {
      readonly kind: 'primitive';
      readonly version: number;
      readonly templates: readonly SceneryTemplateSpec[];
      readonly trunkId: number;
      readonly crownIds: readonly number[];
      readonly rockIds: readonly number[];
    };

export interface RawRegionBucket {
  readonly templateId: number;
  readonly castsShadow: boolean;
  readonly matrices: Float32Array;
  readonly count: number;
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
}

export interface RawRegionBatchResult {
  readonly regionKey: string;
  readonly version: number;
  readonly visual: readonly RawRegionBucket[];
  readonly shadow: readonly RawRegionBucket[];
  readonly bounds?: RegionBounds;
  readonly durationMs: number;
}

export interface RegionBatchBuildInput {
  readonly regionKey: string;
  readonly version: number;
  readonly near: boolean;
  readonly focus: FocusPoint | null;
  readonly catalog: SceneryCatalogSnapshot;
  readonly chunks: readonly PackedScenery[];
}

interface RawAccumulator {
  readonly templateId: number;
  readonly spec: SceneryTemplateSpec;
  readonly castsShadow: boolean;
  readonly matrices: GrowableFloat32;
  count: number;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

function pickId(ids: readonly number[], variant: number): number {
  const id = ids[variant % ids.length] ?? ids[0];
  if (id === undefined) throw new Error('Catálogo de cenário vazio.');
  return id;
}

function getRawAccumulator(
  map: Map<number, RawAccumulator>,
  templates: readonly SceneryTemplateSpec[],
  templateId: number,
  castsShadow: boolean,
): RawAccumulator | null {
  const existing = map.get(templateId);
  if (existing) return existing;
  const spec = templates[templateId];
  if (!spec) return null;
  const created: RawAccumulator = {
    templateId,
    spec,
    castsShadow,
    matrices: new GrowableFloat32(256),
    count: 0,
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    minZ: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
    maxZ: Number.NEGATIVE_INFINITY,
  };
  map.set(templateId, created);
  return created;
}

function pushRawTransform(
  bucket: RawAccumulator,
  px: number,
  py: number,
  pz: number,
  scale: number,
  squashY: number,
  yawRad: number,
): void {
  expandTransformBucket(bucket, bucket.spec, { px, py, pz, scale, squashY, yawRad });
}

function accumulateNaturePlacement(
  visual: Map<number, RawAccumulator>,
  shadow: Map<number, RawAccumulator> | null,
  catalog: Extract<SceneryCatalogSnapshot, { readonly kind: 'nature' }>,
  focus: FocusPoint | null,
  placement: SceneryPlacement,
  near: boolean,
): void {
  const meioId = pickId(catalog.byDetail.meio[placement.kind], placement.variant);
  const heightM =
    (catalog.templates[meioId]?.heightM ?? Number.POSITIVE_INFINITY) * placement.scale;
  const detail = placementDetail(
    focus,
    placement,
    near,
    catalog.meioMaxRing,
    catalog.fullDetail,
    heightM,
  );
  const templateId = pickId(catalog.byDetail[detail][placement.kind], placement.variant);
  const casts = NATURE_SHADOW_KINDS.has(placement.kind);
  const bucket = getRawAccumulator(visual, catalog.templates, templateId, casts);
  if (bucket) {
    pushRawTransform(
      bucket,
      placement.x,
      placement.y,
      placement.z,
      placement.scale,
      1,
      placement.yawRad,
    );
  }
  if (!shadow || !shouldCastShadowProxy(focus, placement)) return;
  const shadowId = pickId(catalog.byDetail.longe[placement.kind], placement.variant);
  const shadowBucket = getRawAccumulator(shadow, catalog.templates, shadowId, true);
  if (shadowBucket) {
    pushRawTransform(
      shadowBucket,
      placement.x,
      placement.y,
      placement.z,
      placement.scale,
      1,
      placement.yawRad,
    );
  }
}

function accumulatePrimitivePlacement(
  visual: Map<number, RawAccumulator>,
  catalog: Extract<SceneryCatalogSnapshot, { readonly kind: 'primitive' }>,
  placement: SceneryPlacement,
): void {
  const scale = placement.scale;
  if (placement.kind === 'tree' || placement.kind === 'pine' || placement.kind === 'deadTree') {
    const trunkY = placement.y + (TREE_SHAPE.TRUNK_HEIGHT_M * scale) / 2 - TREE_SHAPE.TRUNK_SINK_M;
    const trunk = getRawAccumulator(visual, catalog.templates, catalog.trunkId, true);
    if (trunk) pushRawTransform(trunk, placement.x, trunkY, placement.z, scale, 1, 0);
    const crownY =
      placement.y +
      (TREE_SHAPE.TRUNK_HEIGHT_M * TREE_SHAPE.CROWN_OVERLAP_FACTOR +
        TREE_SHAPE.CROWN_HEIGHT_M / 2) *
        scale;
    const crownId = pickId(catalog.crownIds, placement.variant);
    const crown = getRawAccumulator(visual, catalog.templates, crownId, true);
    if (crown)
      pushRawTransform(crown, placement.x, crownY, placement.z, scale, 1, placement.yawRad);
    return;
  }
  if (placement.kind === 'rock' || placement.kind === 'boulder') {
    const rockId = pickId(catalog.rockIds, placement.variant);
    const rock = getRawAccumulator(visual, catalog.templates, rockId, true);
    if (rock) {
      pushRawTransform(
        rock,
        placement.x,
        placement.y + ROCK_SHAPE.LIFT_FACTOR * scale,
        placement.z,
        scale,
        ROCK_SHAPE.SQUASH,
        placement.yawRad,
      );
    }
  }
}

function finalizeBuckets(map: Map<number, RawAccumulator>): RawRegionBucket[] {
  const out: RawRegionBucket[] = [];
  for (const bucket of map.values()) {
    if (bucket.count === 0) continue;
    out.push({
      templateId: bucket.templateId,
      castsShadow: bucket.castsShadow,
      matrices: bucket.matrices.toExactFloat32Array(),
      count: bucket.count,
      minX: bucket.minX,
      minY: bucket.minY,
      minZ: bucket.minZ,
      maxX: bucket.maxX,
      maxY: bucket.maxY,
      maxZ: bucket.maxZ,
    });
  }
  return out;
}

/**
 * Monta os buffers `Float32Array` de `thinInstance` (visual + shadow proxy) fora do Babylon.
 * Única fonte de verdade usada pelo pool de Web Workers (`sb-*`) e pelo fallback síncrono.
 */
export function buildRegionBatchBuffers(input: RegionBatchBuildInput): RawRegionBatchResult {
  const startedAt = performance.now();
  const visual = new Map<number, RawAccumulator>();
  const useShadowProxy =
    input.near && input.catalog.kind === 'nature' && input.catalog.hasShadowProxy;
  const shadow = useShadowProxy ? new Map<number, RawAccumulator>() : null;
  const scratch = createScratchPlacement();

  for (const packed of input.chunks) {
    forEachPackedPlacement(packed, scratch, (placement) => {
      if (isCulledMicroProp(input.focus, placement)) return;
      if (input.catalog.kind === 'nature') {
        accumulateNaturePlacement(
          visual,
          shadow,
          input.catalog,
          input.focus,
          placement,
          input.near,
        );
      } else {
        accumulatePrimitivePlacement(visual, input.catalog, placement);
      }
    });
  }

  const visualOut = finalizeBuckets(visual);
  const shadowOut = shadow ? finalizeBuckets(shadow) : [];
  return {
    regionKey: input.regionKey,
    version: input.version,
    visual: visualOut,
    shadow: shadowOut,
    bounds: boundsOfBuckets(visualOut),
    durationMs: performance.now() - startedAt,
  };
}

export function collectRawBatchTransferables(result: RawRegionBatchResult): ArrayBuffer[] {
  const buffers: ArrayBuffer[] = [];
  for (const bucket of result.visual) buffers.push(bucket.matrices.buffer as ArrayBuffer);
  for (const bucket of result.shadow) buffers.push(bucket.matrices.buffer as ArrayBuffer);
  return buffers;
}
