import '@babylonjs/core/Meshes/thinInstanceMesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { CreateIcoSphere } from '@babylonjs/core/Meshes/Builders/icoSphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import { color3FromHexInt } from '../../../core/engine-ports/babylon-stage.util';
import { attachPlanetCurvature } from './world-curvature.model';
import { GrowableFloat32 } from './world-float-buffer.util';
import { natureCatalogFor } from './world-nature-kit.util';
import type { NatureKit } from './world-nature-kit.view';
import type { SceneryDetail } from './world-scenery-detail.model';
import { type FocusPoint, placementDetail } from './world-scenery-focus';
import { WORLD_FULL_DETAIL } from './world-full-detail.model';
import { type SceneryKind, type SceneryPlacement } from './world-scenery.model';
import shapesData from './world-scenery-shapes.data.json';

/** Árvore e pedra de primitivas, usadas enquanto o kit de natureza carrega. */
const { treeShape: TREE_SHAPE, rockShape: ROCK_SHAPE, colors: SCENERY_COLORS } = shapesData;
const SPECULAR_MATTE = SCENERY_COLORS.SPECULAR_MATTE;
/** Plantas miúdas que só aparecem nos pedaços perto. */

export function flatMaterial(scene: Scene, name: string, hex: number): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = color3FromHexInt(hex);
  material.specularColor = color3FromHexInt(SPECULAR_MATTE);
  attachPlanetCurvature(material);
  return material;
}

function hiddenTemplate(mesh: Mesh, material: StandardMaterial): Mesh {
  mesh.material = material;
  mesh.isVisible = false;
  mesh.setEnabled(false);
  mesh.isPickable = false;
  return mesh;
}

export interface SceneryTemplates {
  readonly trunk: Mesh;
  readonly crowns: readonly Mesh[];
  readonly rocks: readonly Mesh[];
}

export function disposeSceneryTemplates(templates: SceneryTemplates): void {
  if (!templates.trunk.isDisposed()) templates.trunk.dispose(false, true);
  for (const mesh of templates.crowns) if (!mesh.isDisposed()) mesh.dispose(false, true);
  for (const mesh of templates.rocks) if (!mesh.isDisposed()) mesh.dispose(false, true);
}

export function createSceneryTemplates(scene: Scene): SceneryTemplates {
  const trunk = CreateCylinder(
    'world-tree-trunk',
    {
      height: TREE_SHAPE.TRUNK_HEIGHT_M,
      diameterTop: TREE_SHAPE.TRUNK_TOP_DIAMETER_M,
      diameterBottom: TREE_SHAPE.TRUNK_BOTTOM_DIAMETER_M,
      tessellation: 8,
    },
    scene,
  );
  const crownMesh = (name: string) => {
    const crown = CreateIcoSphere(
      name,
      { radius: TREE_SHAPE.CROWN_RADIUS_M, subdivisions: 1, flat: true },
      scene,
    );
    crown.scaling.y = TREE_SHAPE.CROWN_STRETCH;
    crown.bakeCurrentTransformIntoVertices();
    return crown;
  };
  const rockMesh = (name: string) =>
    CreateIcoSphere(name, { radius: ROCK_SHAPE.RADIUS_M, subdivisions: 1 }, scene);
  return {
    trunk: hiddenTemplate(trunk, flatMaterial(scene, 'world-trunk-mat', SCENERY_COLORS.TRUNK)),
    crowns: [
      hiddenTemplate(
        crownMesh('world-crown-0'),
        flatMaterial(scene, 'world-crown-0-mat', SCENERY_COLORS.CROWN_DEEP),
      ),
      hiddenTemplate(
        crownMesh('world-crown-1'),
        flatMaterial(scene, 'world-crown-1-mat', SCENERY_COLORS.CROWN_FRESH),
      ),
    ],
    rocks: [
      hiddenTemplate(
        rockMesh('world-rock-0'),
        flatMaterial(scene, 'world-rock-0-mat', SCENERY_COLORS.ROCK_GREY),
      ),
      hiddenTemplate(
        rockMesh('world-rock-1'),
        flatMaterial(scene, 'world-rock-1-mat', SCENERY_COLORS.ROCK_WARM),
      ),
    ],
  };
}

function pick<T>(items: readonly T[], variant: number): T {
  const item = items[variant % items.length] ?? items[0];
  if (item === undefined) throw new Error('Catálogo de cenário vazio.');
  return item;
}

const TEMPLATE_HEIGHT_M = new WeakMap<Mesh, number>();

function templateHeightM(template: Mesh): number {
  const cached = TEMPLATE_HEIGHT_M.get(template);
  if (cached !== undefined) return cached;
  const box = template.getBoundingInfo().boundingBox;
  const height = (box.maximum.y - box.minimum.y) * Math.abs(template.scaling.y);
  TEMPLATE_HEIGHT_M.set(template, height);
  return height;
}

/** Altura da planta na cena (modelo × escala); sem o kit da natureza, conta como árvore. */
function placementHeightM(context: PlacementContext, placement: SceneryPlacement): number {
  if (!context.nature) return Number.POSITIVE_INFINITY;
  const models = natureCatalogFor(context.nature, 'meio')[placement.kind];
  return templateHeightM(pick(models, placement.variant)) * placement.scale;
}

/** Versão da planta pela distância até o herói e pelo tamanho dela na tela. */
export function placementDetailFor(
  context: PlacementContext,
  focus: FocusPoint | null,
  placement: SceneryPlacement,
  near: boolean,
): SceneryDetail {
  const meioMaxRing = context.nature?.meioMaxRing ?? 1;
  const heightM = placementHeightM(context, placement);
  return placementDetail(focus, placement, near, meioMaxRing, WORLD_FULL_DETAIL, heightM);
}

export type ShadowCaster = (mesh: AbstractMesh) => void;
export type ShadowRemover = (mesh: AbstractMesh) => void;

export interface PlacementContext {
  readonly scene: Scene;
  readonly templates: SceneryTemplates;
  readonly cast: ShadowCaster;
  readonly removeShadow?: ShadowRemover;
  nature: NatureKit | null;
}

const NATURE_SHADOW_KINDS: ReadonlySet<SceneryKind> = new Set([
  'tree',
  'pine',
  'deadTree',
  'rock',
  'boulder',
  'cactus',
]);

interface TemplateBounds {
  readonly radiusXZ: number;
  readonly minY: number;
  readonly maxY: number;
}

const TEMPLATE_BOUNDS_CACHE = new WeakMap<Mesh, TemplateBounds>();

function boundsForTemplate(template: Mesh): TemplateBounds {
  const cached = TEMPLATE_BOUNDS_CACHE.get(template);
  if (cached) return cached;
  const box = template.getBoundingInfo().boundingBox;
  const radiusXZ = Math.max(
    Math.abs(box.minimum.x),
    Math.abs(box.maximum.x),
    Math.abs(box.minimum.z),
    Math.abs(box.maximum.z),
    0.5,
  );
  const entry: TemplateBounds = {
    radiusXZ,
    minY: box.minimum.y,
    maxY: Math.max(box.maximum.y, 0.5),
  };
  TEMPLATE_BOUNDS_CACHE.set(template, entry);
  return entry;
}

export interface TemplateAccumulator {
  readonly template: Mesh;
  readonly bounds: TemplateBounds;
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

function pushInstance(
  bucket: TemplateAccumulator,
  pos: readonly [number, number, number],
  scale: readonly [number, number, number],
  yawRad: number,
): void {
  const c = Math.cos(yawRad);
  const s = Math.sin(yawRad);
  const [sx, sy, sz] = scale;
  const [px, py, pz] = pos;
  bucket.matrices.pushTransformY(px, py, pz, c, s, sx, sy);
  const padXZ = bucket.bounds.radiusXZ * Math.max(sx, sz);
  const loY = py + bucket.bounds.minY * sy;
  const hiY = py + bucket.bounds.maxY * sy;
  if (px - padXZ < bucket.minX) bucket.minX = px - padXZ;
  if (px + padXZ > bucket.maxX) bucket.maxX = px + padXZ;
  if (loY < bucket.minY) bucket.minY = loY;
  if (hiY > bucket.maxY) bucket.maxY = hiY;
  if (pz - padXZ < bucket.minZ) bucket.minZ = pz - padXZ;
  if (pz + padXZ > bucket.maxZ) bucket.maxZ = pz + padXZ;
  bucket.count += 1;
}

function bucketFor(
  buckets: Map<Mesh, TemplateAccumulator>,
  template: Mesh,
  castsShadow: boolean,
): TemplateAccumulator {
  const existing = buckets.get(template);
  if (existing) return existing;
  const created: TemplateAccumulator = {
    template,
    bounds: boundsForTemplate(template),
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
  buckets.set(template, created);
  return created;
}

export interface PlacementLevel {
  readonly detail: SceneryDetail;
  readonly near: boolean;
}

export function accumulatePlacement(
  buckets: Map<Mesh, TemplateAccumulator>,
  context: PlacementContext,
  placement: SceneryPlacement,
  level: PlacementLevel,
): void {
  if (context.nature) {
    const catalog = natureCatalogFor(context.nature, level.detail);
    const template = pick(catalog[placement.kind], placement.variant);
    const bucket = bucketFor(buckets, template, NATURE_SHADOW_KINDS.has(placement.kind));
    pushInstance(
      bucket,
      [placement.x, placement.y, placement.z],
      [placement.scale, placement.scale, placement.scale],
      placement.yawRad,
    );
    return;
  }
  const { templates } = context;
  if (placement.kind === 'tree' || placement.kind === 'pine' || placement.kind === 'deadTree') {
    const trunkY =
      placement.y + (TREE_SHAPE.TRUNK_HEIGHT_M * placement.scale) / 2 - TREE_SHAPE.TRUNK_SINK_M;
    pushInstance(
      bucketFor(buckets, templates.trunk, true),
      [placement.x, trunkY, placement.z],
      [placement.scale, placement.scale, placement.scale],
      0,
    );
    const crownY =
      placement.y +
      (TREE_SHAPE.TRUNK_HEIGHT_M * TREE_SHAPE.CROWN_OVERLAP_FACTOR +
        TREE_SHAPE.CROWN_HEIGHT_M / 2) *
        placement.scale;
    pushInstance(
      bucketFor(buckets, pick(templates.crowns, placement.variant), true),
      [placement.x, crownY, placement.z],
      [placement.scale, placement.scale, placement.scale],
      placement.yawRad,
    );
    return;
  }
  if (placement.kind === 'rock' || placement.kind === 'boulder') {
    pushInstance(
      bucketFor(buckets, pick(templates.rocks, placement.variant), true),
      [placement.x, placement.y + ROCK_SHAPE.LIFT_FACTOR * placement.scale, placement.z],
      [placement.scale, placement.scale * ROCK_SHAPE.SQUASH, placement.scale],
      placement.yawRad,
    );
  }
}
