import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { NATURE_KIT_CATALOG, type NatureModel } from '../services/world-nature-kit.catalog';
import { type NatureKit, natureCatalogFor } from '../services/world-nature-kit.util';
import { NATURE_SHADOW_KINDS } from '../services/world-scenery-batch.model';
import { understoryReachM } from '../services/world-scenery-region-index.util';
import { SCENERY_KINDS, type SceneryKind } from '../services/world-scenery.model';
import { isBushShell } from './gpu-bush-shell.util';
import type { GpuDrawSource } from './gpu-scene-pack.util';
import type { GpuSceneTables } from './gpu-cull.pass';
import {
  GPU_LEVEL_RULES,
  type GpuLevelInput,
  type GpuModelSpec,
  levelsByScreenSize,
} from './gpu-level.model';

/** Uma malha da placa: o modelo numa versão, para a tela ou só para a sombra. */
export interface GpuSlot {
  readonly template: Mesh;
  readonly shadowOnly: boolean;
  /** Ordem de desenho: as versões mais cheias estão mais perto. */
  readonly band: number;
}

export interface GpuCatalog extends GpuSceneTables {
  readonly slots: readonly GpuSlot[];
  /** Modelo de cada tipo e variante. */
  readonly modelOf: (kind: SceneryKind, variant: number) => number;
}

/** Cartaz de planta: três fotos cruzadas (6 triângulos). */
const CARD_TRIANGLES = 6;
/** Folga da esfera: vento, inclinação e as folhas, que o shader abre para fora da malha. */
const BOUNDS = { GROW: 1.08, PLANT_PAD_M: 0.3, LEAFY_PAD_M: 1.8 } as const;
const STONES: ReadonlySet<SceneryKind> = new Set(['rock', 'boulder', 'pebbles', 'litter']);
const LAST_BAND = 3;
/** Pela placa o miúdo do chão custa menos: vai uma vez e meia mais longe que nos lotes de sempre. */
const UNDERSTORY_REACH_GAIN = 1.5;

function trianglesOf(mesh: Mesh): number {
  return mesh.subMeshes.reduce((sum, part) => sum + part.indexCount / 3, 0);
}

function boundsOf(meshes: readonly Mesh[], padM: number): { centerY: number; radius: number } {
  let reach = 0.1;
  let top = 0.1;
  let bottom = 0;
  for (const mesh of meshes) {
    const { minimum, maximum } = mesh.getBoundingInfo().boundingBox;
    reach = Math.max(reach, -minimum.x, maximum.x, -minimum.z, maximum.z);
    top = Math.max(top, maximum.y);
    bottom = Math.min(bottom, minimum.y);
  }
  const half = (top - bottom) / 2;
  return {
    centerY: bottom + half,
    radius: Math.hypot(reach * Math.SQRT2, half) * BOUNDS.GROW + padM,
  };
}

/** O `-far` das pedras já é a versão de longe do kit: a segunda cópia seria um desenho à toa. */
function withoutTwins(sorted: readonly Mesh[]): Mesh[] {
  const kept: Mesh[] = [];
  for (const mesh of sorted) {
    const heavier = kept.at(-1);
    const share = heavier ? trianglesOf(mesh) / trianglesOf(heavier) : 0;
    if (share < GPU_LEVEL_RULES.SAME_LEVEL_SHARE) kept.push(mesh);
  }
  return kept;
}

/** A casca leve é lisa e o cartaz é chato: os dois só entram quando não dá para notar. */
function maxPxOf(mesh: Mesh, light: ReadonlySet<Mesh>): number | undefined {
  if (light.has(mesh)) return GPU_LEVEL_RULES.SHELL_MAX_PX;
  const triangles = trianglesOf(mesh);
  if (isBushShell(mesh) && triangles > GPU_LEVEL_RULES.THIN_TRIANGLES) {
    return GPU_LEVEL_RULES.BUSH_SHELL_MAX_PX;
  }
  if (triangles <= CARD_TRIANGLES) return GPU_LEVEL_RULES.CARD_MAX_PX;
  return triangles <= GPU_LEVEL_RULES.THIN_TRIANGLES ? GPU_LEVEL_RULES.THIN_MAX_PX : undefined;
}

class CatalogBuilder {
  readonly slots: GpuSlot[] = [];
  readonly models: GpuModelSpec[] = [];
  private readonly slotOf = new Map<string, number>();
  private readonly modelOfKey = new Map<string, number>();

  constructor(
    private readonly kit: NatureKit,
    private readonly lightLevels: (model: NatureModel) => readonly Mesh[],
  ) {}

  modelFor(kind: SceneryKind, index: number): number {
    const levels = this.levelMeshes(kind, index);
    const key = `${kind}:${levels.map((mesh) => mesh.uniqueId).join(',')}`;
    const known = this.modelOfKey.get(key);
    if (known !== undefined) return known;
    this.models.push(this.specFor(kind, index, levels));
    this.modelOfKey.set(key, this.models.length - 1);
    return this.models.length - 1;
  }

  /** Todas as versões que existem do modelo, sem repetir malha, da mais cheia para a mais leve. */
  private levelMeshes(kind: SceneryKind, index: number): Mesh[] {
    const details = (['perto', 'meio', 'longe'] as const).map(
      (detail) => natureCatalogFor(this.kit, detail)[kind][index],
    );
    const model = this.natureModelOf(kind, index);
    const extras = model ? (this.kit.extraLevels?.get(model) ?? []) : [];
    const light = model ? this.lightLevels(model) : [];
    const meshes = [...details, ...extras, ...light].filter((mesh): mesh is Mesh => Boolean(mesh));
    const sorted = [...new Set(meshes)].sort((a, b) => trianglesOf(b) - trianglesOf(a));
    return withoutTwins(sorted);
  }

  /** Com as árvores de teste geradas por código a lista é outra: elas não têm versões a mais. */
  private natureModelOf(kind: SceneryKind, index: number): NatureModel | undefined {
    const models = NATURE_KIT_CATALOG[kind];
    return models.length === this.kit[kind].length ? models[index] : undefined;
  }

  private specFor(kind: SceneryKind, index: number, meshes: readonly Mesh[]): GpuModelSpec {
    const model = this.natureModelOf(kind, index);
    const light = new Set(model ? this.lightLevels(model) : []);
    const inputs = meshes.map((mesh, level): GpuLevelInput => ({
      slot: this.slotFor(mesh, false, Math.min(level, LAST_BAND)),
      triangles: trianglesOf(mesh),
      maxPx: maxPxOf(mesh, light),
    }));
    const leafy = model?.painted === true;
    const shadow = NATURE_SHADOW_KINDS.has(kind) ? this.kit.lod?.[kind][index] : undefined;
    const { minimum, maximum } = (this.kit[kind][index] as Mesh).getBoundingInfo().boundingBox;
    return {
      levels: levelsByScreenSize(inputs),
      shadowSlot: shadow ? this.slotFor(shadow, true, 0) : null,
      heightM: maximum.y - minimum.y,
      ...boundsOf(meshes, leafy ? BOUNDS.LEAFY_PAD_M : BOUNDS.PLANT_PAD_M),
      maxDistanceM: understoryReachM(kind) * UNDERSTORY_REACH_GAIN,
      minPx: STONES.has(kind) ? GPU_LEVEL_RULES.STONE_MIN_PX : 0,
    };
  }

  private slotFor(template: Mesh, shadowOnly: boolean, band: number): number {
    const key = `${template.uniqueId}:${shadowOnly}`;
    const known = this.slotOf.get(key);
    if (known !== undefined) return known;
    this.slots.push({ template, shadowOnly, band });
    this.slotOf.set(key, this.slots.length - 1);
    return this.slots.length - 1;
  }
}

function drawsOf(slots: readonly GpuSlot[]): GpuDrawSource[] {
  return slots.flatMap(({ template }, slot) =>
    template.subMeshes.map((part) => ({
      slot,
      indexCount: part.indexCount,
      firstIndex: part.indexStart,
    })),
  );
}

/** Modelos, versões e malhas que a placa conhece, a partir do kit de natureza do jogo. */
export function buildGpuCatalog(
  kit: NatureKit,
  lightLevels: (model: NatureModel) => readonly Mesh[],
): GpuCatalog {
  const builder = new CatalogBuilder(kit, lightLevels);
  const byKind = new Map(
    SCENERY_KINDS.map((kind) => [kind, kit[kind].map((_, index) => builder.modelFor(kind, index))]),
  );
  return {
    slots: builder.slots,
    slotCount: builder.slots.length,
    models: builder.models,
    draws: drawsOf(builder.slots),
    modelOf: (kind, variant) => {
      const models = byKind.get(kind) ?? [];
      return models[variant % models.length] ?? 0;
    },
  };
}
