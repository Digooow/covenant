import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { natureCatalogFor } from './world-nature-kit.util';
import {
  acquirePooledBatchMesh,
  applyBucketToBatchMesh,
  recycleBatchMesh,
} from './world-scenery-batch-mesh';
import type { FocusPoint } from './world-scenery-focus';
import { type SceneryPlacement, placementSpread } from './world-scenery.model';
import {
  NATURE_SHADOW_KINDS,
  type PlacementContext,
  type ShadowCaster,
  type TemplateAccumulator,
  bucketFor,
  pushInstance,
} from './world-scenery.view';

export const SHADOW_CASTER_RADIUS_M = 60;
export const SHADOW_ALTITUDE_MAX_M = 70;
export const DEFAULT_LAYER_MASK = 0x0fffffff;
export const SHADOW_ONLY_LAYER_MASK = 0;

function pickShadowTemplate(items: readonly Mesh[], variant: number): Mesh | null {
  return items[variant % items.length] ?? items[0] ?? null;
}

export function canUseShadowProxy(context: PlacementContext): boolean {
  return Boolean(context.nature?.lod);
}

export function shouldCastShadowProxy(
  focus: FocusPoint | null,
  placement: SceneryPlacement,
): boolean {
  if (!NATURE_SHADOW_KINDS.has(placement.kind)) return false;
  if (!focus) return true;
  if (Math.hypot(placement.x - focus.x, placement.z - focus.z) > SHADOW_CASTER_RADIUS_M) {
    return false;
  }
  return focus.y === undefined || Math.abs(focus.y - placement.y) <= SHADOW_ALTITUDE_MAX_M;
}

export function accumulateShadowProxy(
  shadowBuckets: Map<Mesh, TemplateAccumulator>,
  context: PlacementContext,
  placement: SceneryPlacement,
): void {
  if (!context.nature) return;
  const template = pickShadowTemplate(
    natureCatalogFor(context.nature, 'longe')[placement.kind],
    placement.variant,
  );
  if (!template) return;
  const bucket = bucketFor(shadowBuckets, template, true);
  const spread = placementSpread(placement);
  const { x, y, z, scale, yawRad } = placement;
  pushInstance(bucket, x, y, z, scale * spread, 1 / spread, yawRad);
}

export function applyShadowProxyMesh(
  mesh: Mesh,
  bucket: TemplateAccumulator,
  cast: ShadowCaster,
): void {
  applyBucketToBatchMesh(mesh, bucket, true, cast);
  mesh.layerMask = SHADOW_ONLY_LAYER_MASK;
}

export function syncRegionShadowProxies(
  context: PlacementContext,
  recycled: Map<Mesh, Mesh[]>,
  regionKey: string,
  shadowMeshes: Map<Mesh, Mesh>,
  shadowBuckets: Map<Mesh, TemplateAccumulator> | null,
): void {
  const activeBuckets = shadowBuckets ?? new Map<Mesh, TemplateAccumulator>();
  for (const [template, mesh] of shadowMeshes) {
    if (activeBuckets.has(template)) continue;
    context.removeShadow?.(mesh);
    recycleBatchMesh(recycled, template, mesh);
    shadowMeshes.delete(template);
  }
  let idx = 0;
  for (const [template, bucket] of activeBuckets) {
    const current = shadowMeshes.get(template);
    if (current) {
      applyShadowProxyMesh(current, bucket, context.cast);
      continue;
    }
    const mesh = acquirePooledBatchMesh(
      recycled,
      template,
      `world-scenery-shadow-${regionKey}-${idx}`,
    );
    idx += 1;
    if (!mesh) continue;
    shadowMeshes.set(template, mesh);
    applyShadowProxyMesh(mesh, bucket, context.cast);
  }
}

export function disposeRegionShadowProxies(
  context: PlacementContext,
  shadowMeshes: Map<Mesh, Mesh>,
): void {
  for (const mesh of shadowMeshes.values()) {
    context.removeShadow?.(mesh);
    mesh.dispose(false, false);
  }
  shadowMeshes.clear();
}

export interface VisualRegionEntry {
  readonly mesh: Mesh;
  castsShadow: boolean;
}

export function syncVisualRegionBuckets(
  context: PlacementContext,
  recycled: Map<Mesh, Mesh[]>,
  regionKey: string,
  visualShadows: boolean,
  entries: Map<Mesh, VisualRegionEntry>,
  buckets: Map<Mesh, TemplateAccumulator>,
): void {
  for (const [template, entry] of entries) {
    if (buckets.has(template)) continue;
    if (entry.castsShadow) {
      context.removeShadow?.(entry.mesh);
      entry.castsShadow = false;
    }
    recycleBatchMesh(recycled, template, entry.mesh);
    entries.delete(template);
  }
  let idx = 0;
  for (const [template, bucket] of buckets) {
    const entry = entries.get(template);
    if (entry) {
      if (entry.castsShadow && !visualShadows) {
        context.removeShadow?.(entry.mesh);
        entry.castsShadow = false;
      }
      applyBucketToBatchMesh(entry.mesh, bucket, false, context.cast);
      continue;
    }
    const mesh = acquirePooledBatchMesh(recycled, template, `world-scenery-${regionKey}-${idx}`);
    idx += 1;
    if (!mesh) continue;
    entries.set(template, { mesh, castsShadow: visualShadows && bucket.castsShadow });
    applyBucketToBatchMesh(mesh, bucket, visualShadows, context.cast);
  }
}
