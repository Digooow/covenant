import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { natureCatalogFor } from './world-nature-kit.util';
import type { SceneryDetail } from './world-scenery-detail.model';
import {
  NATURE_SHADOW_KINDS,
  type SceneryCatalogSnapshot,
  type SceneryKindIdMap,
  type SceneryTemplateSpec,
} from './world-scenery-batch.model';
import { SCENERY_KINDS, type SceneryKind } from './world-scenery.model';
import type { PlacementContext } from './world-scenery.view';

export interface ExtractedSceneryCatalog {
  readonly snapshot: SceneryCatalogSnapshot;
  readonly meshes: readonly Mesh[];
}

function measureTemplateSpec(mesh: Mesh, id: number, castsShadow: boolean): SceneryTemplateSpec {
  const box = mesh.getBoundingInfo().boundingBox;
  const radiusXZ = Math.max(
    Math.abs(box.minimum.x),
    Math.abs(box.maximum.x),
    Math.abs(box.minimum.z),
    Math.abs(box.maximum.z),
    0.5,
  );
  const heightM = (box.maximum.y - box.minimum.y) * Math.abs(mesh.scaling.y);
  return {
    id,
    radiusXZ,
    minY: box.minimum.y,
    maxY: Math.max(box.maximum.y, 0.5),
    heightM,
    castsShadow,
  };
}

class TemplateRegistry {
  private readonly ids = new Map<Mesh, number>();
  readonly meshes: Mesh[] = [];
  readonly specs: SceneryTemplateSpec[] = [];

  register(mesh: Mesh, castsShadow: boolean): number {
    const existing = this.ids.get(mesh);
    if (existing !== undefined) return existing;
    const id = this.meshes.length;
    this.ids.set(mesh, id);
    this.meshes.push(mesh);
    this.specs.push(measureTemplateSpec(mesh, id, castsShadow));
    return id;
  }
}

function registerDetailMap(
  registry: TemplateRegistry,
  templatesByKind: Readonly<Record<SceneryKind, readonly Mesh[]>>,
): SceneryKindIdMap {
  const map = {} as Record<SceneryKind, readonly number[]>;
  for (const kind of SCENERY_KINDS) {
    const casts = NATURE_SHADOW_KINDS.has(kind);
    map[kind] = templatesByKind[kind].map((mesh) => registry.register(mesh, casts));
  }
  return map;
}

export function extractSceneryCatalog(
  context: PlacementContext,
  version: number,
): ExtractedSceneryCatalog {
  const registry = new TemplateRegistry();
  if (context.nature) {
    const details: SceneryDetail[] = ['perto', 'meio', 'longe'];
    const byDetail = {} as Record<SceneryDetail, SceneryKindIdMap>;
    for (const detail of details) {
      byDetail[detail] = registerDetailMap(registry, natureCatalogFor(context.nature, detail));
    }
    return {
      meshes: registry.meshes,
      snapshot: {
        kind: 'nature',
        version,
        templates: registry.specs,
        byDetail,
        meioMaxRing: context.nature.meioMaxRing ?? 1,
        fullDetail: context.nature.fullDetail ?? false,
        hasShadowProxy: Boolean(context.nature.lod),
      },
    };
  }
  const { templates } = context;
  const trunkId = registry.register(templates.trunk, true);
  const crownIds = templates.crowns.map((mesh) => registry.register(mesh, true));
  const rockIds = templates.rocks.map((mesh) => registry.register(mesh, true));
  return {
    meshes: registry.meshes,
    snapshot: {
      kind: 'primitive',
      version,
      templates: registry.specs,
      trunkId,
      crownIds,
      rockIds,
    },
  };
}
