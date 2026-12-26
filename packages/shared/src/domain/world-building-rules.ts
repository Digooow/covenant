import type { AccountRole } from '../schemas/rbac.schemas';
import { WORLD_SYNC_LIMITS, type WorldVector3 } from '../schemas/world-sync.schemas';
import type { RuleBiome } from './world-biome-rules';
import { type PlanarPoint, hexAt, hexCenter } from './world-hex-grid';
import {
  type WorldMapLayout,
  worldPeriod,
  wrapPosition,
  wrappedPlanarDelta,
} from './world-map-layout';

/** Constantes autoritativas de construção, plantio e povoados (`MEL-35`). */
export const WORLD_BUILDING = {
  MAX_PLACE_DISTANCE_M: 24,
  MAX_SLOPE_DEG: 30,
  SUBHEX_DIVISIONS: 4,
  SETTLEMENT_BASE_RADIUS_M: 40,
  DEMOLITION_PROTECTION_MS: 86_400_000,
} as const;

export const BUILD_MODES = ['creator', 'player'] as const;
export type BuildMode = (typeof BUILD_MODES)[number];
export const BUILD_SNAP_MODES = ['hex', 'subhex', 'free'] as const;
export type BuildSnapMode = (typeof BUILD_SNAP_MODES)[number];
export const BLUEPRINT_CATEGORIES = ['scenery', 'crop', 'structure', 'settlement'] as const;
export type BlueprintCategory = (typeof BLUEPRINT_CATEGORIES)[number];

export interface MaterialCost {
  readonly itemId: string;
  readonly qty: number;
}

const CROP_GRAIN_BIOMES: readonly RuleBiome[] = ['campo', 'campoFlorido', 'planicie', 'capimAlto'];
const CROP_HERB_BIOMES: readonly RuleBiome[] = [
  'floresta',
  'bosque',
  'pantano',
  'selva',
  'araucaria',
];
const MIN_MS = 60_000;

type BpRow = readonly [
  id: BlueprintId,
  category: BlueprintCategory,
  label: string,
  radiusM: number,
  maxSlopeDeg: number,
  allowedBiomes: readonly RuleBiome[] | null,
  growthDurationMs: number,
  rawCosts: string,
];

export const BLUEPRINT_IDS = [
  'pedra_cenica',
  'ruina_arco',
  'estrada_pedra',
  'trigo_alvor',
  'erva_sombra',
  'cerca_madeira',
  'casa_basica',
  'oficina_forja',
  'ponte_madeira',
  'muralha_pedra',
  'marco_fundador',
] as const;
export type BlueprintId = (typeof BLUEPRINT_IDS)[number];

export interface WorldBlueprintDef {
  readonly id: BlueprintId;
  readonly category: BlueprintCategory;
  readonly label: string;
  readonly radiusM: number;
  readonly maxSlopeDeg: number;
  readonly allowedBiomes: readonly RuleBiome[] | null;
  readonly growthDurationMs: number;
  readonly materialCosts: readonly MaterialCost[];
  readonly creatorOnly: boolean;
}

const BP_ROWS: readonly BpRow[] = [
  ['pedra_cenica', 'scenery', 'Pedra Cênica', 2.2, 60, null, 0, ''],
  ['ruina_arco', 'scenery', 'Arco em Ruínas', 3.5, 45, null, 0, ''],
  ['estrada_pedra', 'scenery', 'Estrada de Pedra', 2.5, 35, null, 0, ''],
  [
    'trigo_alvor',
    'crop',
    'Trigo de Alvor',
    0.9,
    18,
    CROP_GRAIN_BIOMES,
    10 * MIN_MS,
    'fibra_capim:2',
  ],
  ['erva_sombra', 'crop', 'Erva Sombra', 0.8, 22, CROP_HERB_BIOMES, 15 * MIN_MS, 'semente_erva:1'],
  ['cerca_madeira', 'structure', 'Cerca', 1.2, 28, null, 0, 'tabua:2,corda:1'],
  ['casa_basica', 'structure', 'Casa Básica', 4.5, 18, null, 0, 'tabua:12,pedra:8'],
  ['oficina_forja', 'structure', 'Forja', 3.8, 18, null, 0, 'pedra:16,lingote_ferro:4,tabua:6'],
  ['ponte_madeira', 'structure', 'Ponte', 3, 30, null, 0, 'tabua:10,corda:4'],
  ['muralha_pedra', 'structure', 'Muralha', 2.6, 30, null, 0, 'pedra:14,argila:4'],
  ['marco_fundador', 'settlement', 'Marco', 1.6, 20, null, 0, 'pedra:10,tabua:6,lingote_bronze:2'],
];

function parseCosts(raw: string): readonly MaterialCost[] {
  if (!raw) return [];
  return raw.split(',').map((entry) => {
    const [itemId = '', qty = '0'] = entry.split(':');
    return { itemId, qty: Number.parseInt(qty, 10) };
  });
}

export const WORLD_BLUEPRINT_CATALOG: Readonly<Record<BlueprintId, WorldBlueprintDef>> =
  Object.fromEntries(
    BP_ROWS.map(([id, category, label, radiusM, maxSlopeDeg, allowedBiomes, growth, costs]) => [
      id,
      {
        id,
        category,
        label,
        radiusM,
        maxSlopeDeg,
        allowedBiomes,
        growthDurationMs: growth,
        materialCosts: parseCosts(costs),
        creatorOnly: category === 'scenery',
      },
    ]),
  ) as Record<BlueprintId, WorldBlueprintDef>;

const BLUEPRINT_ID_SET: ReadonlySet<string> = new Set(BLUEPRINT_IDS);

export function isBlueprintId(value: string): value is BlueprintId {
  return BLUEPRINT_ID_SET.has(value);
}

export const BUILDING_REJECT_REASONS = [
  'unauthorized_creator_mode',
  'unknown_blueprint',
  'creator_only_blueprint',
  'out_of_bounds',
  'too_far',
  'incompatible_biome',
  'slope_too_steep',
  'collision_structure',
  'collision_actor',
  'insufficient_materials',
  'no_plot_permission',
  'not_owner',
  'demolition_protected',
] as const;
export type BuildingRejectReason = (typeof BUILDING_REJECT_REASONS)[number];

export type BuildingDecision =
  { readonly allowed: true } | { readonly allowed: false; readonly reason: BuildingRejectReason };

export interface ActorFootprint extends PlanarPoint {
  readonly radiusM: number;
}
export interface ExistingStructureFootprint extends ActorFootprint {
  readonly id?: string;
}
export interface SettlementZone extends PlanarPoint {
  readonly ownerAccountId: string;
  readonly radiusM?: number;
  readonly trustedAccountIds?: readonly string[];
}

export interface CanPlaceBlueprintInput {
  readonly layout: WorldMapLayout;
  readonly mode: BuildMode;
  readonly role: AccountRole;
  readonly actorAccountId: string;
  readonly blueprintId: BlueprintId;
  readonly position: WorldVector3;
  readonly playerPosition: WorldVector3;
  readonly biome: RuleBiome;
  readonly slopeDeg: number;
  readonly existingStructures: readonly ExistingStructureFootprint[];
  readonly actors: readonly ActorFootprint[];
  readonly inventory: Readonly<Record<string, number>>;
  readonly settlements?: readonly SettlementZone[];
  readonly hasPlotPermission?: boolean;
  readonly ignoreStructureId?: string;
}

export interface CanDemolishPlacementInput {
  readonly role: AccountRole;
  readonly actorAccountId: string;
  readonly ownerAccountId: string;
  readonly blueprintId: BlueprintId;
  readonly placedAtMs: number;
  readonly nowMs: number;
  readonly protectionMs?: number;
}

export interface CropGrowthProgress {
  readonly progress: number;
  readonly isMature: boolean;
}

const ALLOWED: BuildingDecision = { allowed: true };
const deny = (reason: BuildingRejectReason): BuildingDecision => ({ allowed: false, reason });

function planarDist(layout: WorldMapLayout, from: PlanarPoint, to: PlanarPoint): number {
  const d = wrappedPlanarDelta(layout, from, to);
  return Math.hypot(d.x, d.z);
}

function isWithinMapBounds(layout: WorldMapLayout, pos: WorldVector3): boolean {
  if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z)) return false;
  if (
    pos.y < WORLD_SYNC_LIMITS.WORLD_MIN_ALTITUDE_M ||
    pos.y > WORLD_SYNC_LIMITS.WORLD_MAX_ALTITUDE_M
  ) {
    return false;
  }
  const period = worldPeriod(layout);
  const halfX = Math.min(WORLD_SYNC_LIMITS.WORLD_HALF_EXTENT_M, period.x / 2);
  const halfZ = Math.min(WORLD_SYNC_LIMITS.WORLD_HALF_EXTENT_M, period.z / 2);
  return Math.abs(pos.x) <= halfX && Math.abs(pos.z) <= halfZ;
}

/** Alinha a posição de colocação à grade hexagonal, sub-hexagonal ou posição livre envolvida. */
export function snapPlacementPosition(
  layout: WorldMapLayout,
  rawPos: WorldVector3,
  snapMode: BuildSnapMode,
): WorldVector3 {
  const wrapped = wrapPosition(layout, rawPos);
  if (snapMode === 'free') return wrapped;
  const radius =
    snapMode === 'hex' ? layout.hexRadiusM : layout.hexRadiusM / WORLD_BUILDING.SUBHEX_DIVISIONS;
  const cell = hexAt(radius, wrapped.x, wrapped.z);
  const center = hexCenter(radius, cell.col, cell.row);
  return wrapPosition(layout, { x: center.x, y: wrapped.y, z: center.z });
}

function hasCollision(input: CanPlaceBlueprintInput, radiusM: number): BuildingRejectReason | null {
  const hitStructure = input.existingStructures.some(
    (s) =>
      (input.ignoreStructureId === undefined || s.id !== input.ignoreStructureId) &&
      planarDist(input.layout, input.position, s) < radiusM + s.radiusM,
  );
  if (hitStructure) return 'collision_structure';
  const hitActor = input.actors.some(
    (a) => planarDist(input.layout, input.position, a) < radiusM + a.radiusM,
  );
  return hitActor ? 'collision_actor' : null;
}

function lacksPlotPermission(input: CanPlaceBlueprintInput): boolean {
  return (input.settlements ?? []).some((zone) => {
    if (zone.ownerAccountId === input.actorAccountId) return false;
    const radius = zone.radiusM ?? WORLD_BUILDING.SETTLEMENT_BASE_RADIUS_M;
    if (planarDist(input.layout, input.position, zone) > radius) return false;
    if (input.hasPlotPermission === true) return false;
    return !(zone.trustedAccountIds?.includes(input.actorAccountId) ?? false);
  });
}

function validatePlayer(input: CanPlaceBlueprintInput, bp: WorldBlueprintDef): BuildingDecision {
  if (bp.creatorOnly) return deny('creator_only_blueprint');
  if (!isWithinMapBounds(input.layout, input.position)) return deny('out_of_bounds');
  if (
    planarDist(input.layout, input.playerPosition, input.position) >
    WORLD_BUILDING.MAX_PLACE_DISTANCE_M
  ) {
    return deny('too_far');
  }
  if (bp.allowedBiomes !== null && !bp.allowedBiomes.includes(input.biome)) {
    return deny('incompatible_biome');
  }
  const slopeMax = Math.min(bp.maxSlopeDeg, WORLD_BUILDING.MAX_SLOPE_DEG);
  if (!Number.isFinite(input.slopeDeg) || input.slopeDeg < 0 || input.slopeDeg > slopeMax) {
    return deny('slope_too_steep');
  }
  const collision = hasCollision(input, bp.radiusM);
  if (collision) return deny(collision);
  if (lacksPlotPermission(input)) return deny('no_plot_permission');
  const affordable = bp.materialCosts.every(
    ({ itemId, qty }) => (input.inventory[itemId] ?? 0) >= qty,
  );
  return affordable ? ALLOWED : deny('insufficient_materials');
}

/** Valida se um blueprint pode ser colocado no modo criador ou jogador. */
export function canPlaceBlueprint(input: CanPlaceBlueprintInput): BuildingDecision {
  if (!isBlueprintId(input.blueprintId)) return deny('unknown_blueprint');
  if (input.mode === 'creator') {
    if (input.role !== 'ADMIN') return deny('unauthorized_creator_mode');
    return isWithinMapBounds(input.layout, input.position) ? ALLOWED : deny('out_of_bounds');
  }
  return validatePlayer(input, WORLD_BLUEPRINT_CATALOG[input.blueprintId]);
}

/** Valida permissão de demolição respeitando a janela de proteção de marcos de povoado. */
export function canDemolishPlacement(input: CanDemolishPlacementInput): BuildingDecision {
  if (!isBlueprintId(input.blueprintId)) return deny('unknown_blueprint');
  if (input.role === 'ADMIN') return ALLOWED;
  if (input.actorAccountId !== input.ownerAccountId) return deny('not_owner');
  if (WORLD_BLUEPRINT_CATALOG[input.blueprintId].category === 'settlement') {
    const protectionMs = input.protectionMs ?? WORLD_BUILDING.DEMOLITION_PROTECTION_MS;
    if (input.nowMs - input.placedAtMs < protectionMs) return deny('demolition_protected');
  }
  return ALLOWED;
}

/** Calcula o progresso normalizado `[0, 1]` de crescimento de uma plantação. */
export function cropGrowthProgress(
  plantedAtMs: number,
  nowMs: number,
  growthDurationMs: number,
): CropGrowthProgress {
  if (
    !Number.isFinite(plantedAtMs) ||
    !Number.isFinite(nowMs) ||
    !Number.isFinite(growthDurationMs)
  ) {
    return { progress: 0, isMature: false };
  }
  if (growthDurationMs <= 0) return { progress: 1, isMature: true };
  const progress = Math.min(1, Math.max(0, (nowMs - plantedAtMs) / growthDurationMs));
  return { progress, isMature: progress >= 1 };
}
