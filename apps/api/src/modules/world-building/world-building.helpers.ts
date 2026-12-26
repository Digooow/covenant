import { randomUUID } from 'node:crypto';
import {
  type AccountRole,
  type BlueprintId,
  type BuildErrorCode,
  type BuildErrorEvent,
  type BuildMode,
  type BuildPlaceIntent,
  type BuildPlacementState,
  type BuildSnapMode,
  type BuildStateEvent,
  type MaterialCost,
  type RuleBiome,
  WORLD_BLUEPRINT_CATALOG,
  type WorldBlueprintDef,
  type WorldMapId,
  type WorldMapLayout,
  type WorldVector3,
  canPlaceBlueprint,
  dominantBiome,
  formatUnknownError,
  sampleBiomeWeights,
  sampleSurfaceGround,
  snapPlacementPosition,
} from '@covenant/shared';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type {
  BuildingInventoryContext,
  WorldBuildingRepository,
} from './world-building.repository';
import {
  type WorldPlacementStore,
  extractSettlementZones,
  filterNearbyPlacements,
} from './world-placement.store';

const SLOPE_PROBE_STEP_M = 1;
const DEG_PER_RAD = 180 / Math.PI;

export const MAX_BLUEPRINT_RADIUS_M = Math.max(
  ...Object.values(WORLD_BLUEPRINT_CATALOG).map((entry) => entry.radiusM),
);

const ERROR_MESSAGES: Readonly<Record<BuildErrorCode, string>> = {
  unauthorized_creator_mode: 'Modo criador restrito a administradores.',
  unknown_blueprint: 'Projeto de construção desconhecido.',
  creator_only_blueprint: 'Este item só pode ser colocado no modo criador.',
  out_of_bounds: 'Posição fora dos limites do mapa.',
  too_far: 'Aproxime-se para construir neste local.',
  incompatible_biome: 'Este bioma não aceita esta construção ou cultivo.',
  slope_too_steep: 'Terreno inclinado demais para este projeto.',
  collision_structure: 'Espaço ocupado por outra construção.',
  collision_actor: 'Espaço ocupado por outro personagem.',
  insufficient_materials: 'Materiais insuficientes na mochila.',
  no_plot_permission: 'Sem permissão para construir neste povoado.',
  not_owner: 'Apenas o dono pode alterar esta construção.',
  demolition_protected: 'Marco de povoado protegido por 24 horas.',
  invalid_request: 'Pedido de construção inválido.',
  rate_limited: 'Muitas ações de construção seguidas. Aguarde.',
  not_found: 'Construção não encontrada.',
  unavailable: 'Construção indisponível no momento. Tente novamente.',
};

export interface BuildingActor {
  readonly connectionId: string;
  readonly accountId: string;
  readonly role: AccountRole;
}

export type BuildingActionResult =
  | { readonly kind: 'ok'; readonly event: BuildStateEvent }
  | { readonly kind: 'error'; readonly error: BuildErrorEvent };

export interface ResolvedBuildTarget {
  readonly position: WorldVector3;
  readonly biome: RuleBiome;
  readonly slopeDeg: number;
}

export function buildErrorEvent(
  reason: BuildErrorCode,
  nowMs: number,
  extra?: {
    readonly placementId?: string;
    readonly blueprintId?: BlueprintId;
  },
): BuildErrorEvent {
  return {
    reason,
    message: ERROR_MESSAGES[reason],
    serverTimeMs: nowMs,
    ...(extra?.placementId ? { placementId: extra.placementId } : {}),
    ...(extra?.blueprintId ? { blueprintId: extra.blueprintId } : {}),
  };
}

export function failBuild(
  reason: BuildErrorCode,
  nowMs: number,
  extra?: {
    readonly placementId?: string;
    readonly blueprintId?: BlueprintId;
  },
): Extract<BuildingActionResult, { readonly kind: 'error' }> {
  return { kind: 'error', error: buildErrorEvent(reason, nowMs, extra) };
}

export function mapPlacementStoreError(
  status: 'not_found' | 'not_owner' | 'conflict',
): BuildErrorCode {
  return status === 'conflict' ? 'unavailable' : status;
}

export function estimateSlopeDeg(
  layout: WorldMapLayout,
  x: number,
  z: number,
): number {
  const hX1 = sampleSurfaceGround(layout, x + SLOPE_PROBE_STEP_M, z);
  const hX0 = sampleSurfaceGround(layout, x - SLOPE_PROBE_STEP_M, z);
  const hZ1 = sampleSurfaceGround(layout, x, z + SLOPE_PROBE_STEP_M);
  const hZ0 = sampleSurfaceGround(layout, x, z - SLOPE_PROBE_STEP_M);
  const dx = (hX1 - hX0) / (2 * SLOPE_PROBE_STEP_M);
  const dz = (hZ1 - hZ0) / (2 * SLOPE_PROBE_STEP_M);
  return Math.atan(Math.hypot(dx, dz)) * DEG_PER_RAD;
}

export function resolveBuildTarget(
  layout: WorldMapLayout,
  rawPosition: WorldVector3,
  snapMode: BuildSnapMode,
  mode: BuildMode,
): ResolvedBuildTarget {
  const snapped = snapPlacementPosition(layout, rawPosition, snapMode);
  const groundY = sampleSurfaceGround(layout, snapped.x, snapped.z);
  const position: WorldVector3 =
    mode === 'creator' ? snapped : { x: snapped.x, y: groundY, z: snapped.z };
  const biome = dominantBiome(sampleBiomeWeights(layout, position));
  const slopeDeg = estimateSlopeDeg(layout, position.x, position.z);
  return { position, biome, slopeDeg };
}

export function coveredCostInventory(
  costs: readonly MaterialCost[],
): Record<string, number> {
  const covered: Record<string, number> = {};
  for (const cost of costs) {
    covered[cost.itemId] = cost.qty;
  }
  return covered;
}

export function toStructureFootprints(
  placements: readonly BuildPlacementState[],
) {
  return placements.map((entry) => ({
    id: entry.placementId,
    x: entry.position.x,
    z: entry.position.z,
    radiusM: WORLD_BLUEPRINT_CATALOG[entry.blueprintId].radiusM,
  }));
}

export async function evaluatePlacementRules(input: {
  readonly store: WorldPlacementStore;
  readonly layout: WorldMapLayout;
  readonly mapId: WorldMapId;
  readonly actor: BuildingActor;
  readonly mode: BuildMode;
  readonly blueprintId: BlueprintId;
  readonly blueprint: WorldBlueprintDef;
  readonly target: ResolvedBuildTarget;
  readonly playerPosition: WorldVector3;
  readonly inventory: Readonly<Record<string, number>>;
  readonly ignoreStructureId?: string;
}) {
  const all = await input.store.listAll(input.mapId);
  const radius = input.blueprint.radiusM + MAX_BLUEPRINT_RADIUS_M;
  const nearby = filterNearbyPlacements(
    input.layout,
    all,
    input.target.position,
    radius,
  );
  return canPlaceBlueprint({
    layout: input.layout,
    mode: input.mode,
    role: input.actor.role,
    actorAccountId: input.actor.accountId,
    blueprintId: input.blueprintId,
    position: input.target.position,
    playerPosition: input.playerPosition,
    biome: input.target.biome,
    slopeDeg: input.target.slopeDeg,
    existingStructures: toStructureFootprints(nearby),
    actors: [],
    inventory: input.inventory,
    settlements: extractSettlementZones(all),
    ignoreStructureId: input.ignoreStructureId,
  });
}

async function rollbackPlacementSafe(
  store: WorldPlacementStore,
  logger: StructuredLoggerService,
  state: BuildPlacementState,
  context: string,
): Promise<void> {
  try {
    await store.remove({
      mapId: state.mapId,
      placementId: state.placementId,
      actorAccountId: state.ownerAccountId,
      isAdmin: true,
      expectedUpdatedAtMs: state.updatedAtMs,
    });
  } catch (error) {
    const msg = `Falha ao reverter construção ${state.placementId}: ${formatUnknownError(error)}`;
    logger.emitEvent('error', msg, {
      context,
      errorCode: 'WORLD_BUILD_ROLLBACK_FAILED',
    });
  }
}

async function deductMaterialsOrRollback(
  deps: {
    readonly store: WorldPlacementStore;
    readonly repository: WorldBuildingRepository;
    readonly logger: StructuredLoggerService;
    readonly context: string;
  },
  state: BuildPlacementState,
  inv: BuildingInventoryContext | null,
  blueprint: WorldBlueprintDef,
  nowMs: number,
): Promise<BuildingActionResult | null> {
  const extra = { blueprintId: state.blueprintId };
  const rollback = () =>
    rollbackPlacementSafe(deps.store, deps.logger, state, deps.context);
  if (!inv) {
    await rollback();
    return failBuild('insufficient_materials', nowMs, extra);
  }
  try {
    const res = await deps.repository.deductMaterials({
      characterId: inv.characterId,
      expectedVersion: inv.inventoryVersion,
      items: inv.items,
      costs: blueprint.materialCosts,
    });
    if (res.status === 'ok') return null;
    await rollback();
    const reason =
      res.status === 'insufficient' ? 'insufficient_materials' : 'unavailable';
    return failBuild(reason, nowMs, extra);
  } catch (error) {
    await rollback();
    throw error;
  }
}

export async function commitPlacementWithRollback(input: {
  readonly store: WorldPlacementStore;
  readonly repository: WorldBuildingRepository;
  readonly logger: StructuredLoggerService;
  readonly context: string;
  readonly actor: BuildingActor;
  readonly intent: BuildPlaceIntent;
  readonly blueprint: WorldBlueprintDef;
  readonly position: WorldVector3;
  readonly inv: BuildingInventoryContext | null;
  readonly nowMs: number;
}): Promise<BuildingActionResult> {
  const { actor, intent, blueprint, position, inv, nowMs } = input;
  const state: BuildPlacementState = {
    placementId: randomUUID(),
    mapId: intent.mapId,
    blueprintId: intent.blueprintId,
    ownerAccountId: actor.accountId,
    mode: intent.mode,
    snapMode: intent.snapMode,
    position,
    yawRad: intent.yawRad,
    placedAtMs: nowMs,
    updatedAtMs: nowMs,
  };
  if (!(await input.store.place(state))) {
    return failBuild('unavailable', nowMs, { blueprintId: intent.blueprintId });
  }
  if (intent.mode === 'player' && blueprint.materialCosts.length > 0) {
    const failure = await deductMaterialsOrRollback(
      input,
      state,
      inv,
      blueprint,
      nowMs,
    );
    if (failure) return failure;
  }
  return {
    kind: 'ok',
    event: {
      action: 'placed',
      mapId: state.mapId,
      placementId: state.placementId,
      placement: state,
      serverTimeMs: nowMs,
    },
  };
}
