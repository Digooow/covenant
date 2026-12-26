import {
  type BuildPlacementState,
  WORLD_BUILDING,
  getWorldMapLayout,
  sampleSurfaceGround,
} from '@covenant/shared';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { WorldSyncService } from '../world/world-sync.service';
import {
  planMaterialDeduction,
  type WorldBuildingRepository,
} from './world-building.repository';
import {
  type BuildingActor,
  WorldBuildingService,
} from './world-building.service';
import type { WorldPlacementStore } from './world-placement.store';

const ADMIN_ID = '110e8400-e29b-41d4-a716-446655440000';
const PLAYER_ID = '220e8400-e29b-41d4-a716-446655440000';
const OTHER_ID = '330e8400-e29b-41d4-a716-446655440000';
const CHARACTER_ID = '440e8400-e29b-41d4-a716-446655440000';
const NOW_MS = 1_700_000_000_000;

const LAYOUT = getWorldMapLayout('atlas');
const ORIGIN_Y = sampleSurfaceGround(LAYOUT, 0, 0);

const ADMIN_ACTOR: BuildingActor = {
  connectionId: 'conn-admin',
  accountId: ADMIN_ID,
  role: 'ADMIN',
};

const PLAYER_ACTOR: BuildingActor = {
  connectionId: 'conn-player',
  accountId: PLAYER_ID,
  role: 'PLAYER',
};

function samplePlacement(
  overrides: Partial<BuildPlacementState> = {},
): BuildPlacementState {
  return {
    placementId: 'pl-1',
    mapId: 'atlas',
    blueprintId: 'casa_basica',
    ownerAccountId: PLAYER_ID,
    mode: 'player',
    snapMode: 'free',
    position: { x: 2, y: ORIGIN_Y, z: 2 },
    yawRad: 0,
    placedAtMs: NOW_MS - 1_000,
    updatedAtMs: NOW_MS - 1_000,
    ...overrides,
  };
}

function createHarness() {
  const worldSync = {
    positionOf: jest.fn().mockReturnValue({
      accountId: PLAYER_ID,
      mapId: 'atlas',
      layout: LAYOUT,
      position: { x: 0, y: ORIGIN_Y, z: 0 },
    }),
  };
  const store = {
    place: jest.fn().mockResolvedValue(true),
    get: jest.fn().mockResolvedValue(null),
    move: jest
      .fn()
      .mockResolvedValue({ status: 'ok', previous: samplePlacement() }),
    remove: jest
      .fn()
      .mockResolvedValue({ status: 'ok', previous: samplePlacement() }),
    listAll: jest.fn().mockResolvedValue([]),
  };
  const repository = {
    loadInventoryContext: jest.fn().mockResolvedValue({
      characterId: CHARACTER_ID,
      inventoryVersion: 3,
      items: [
        { id: 'item-1', itemKey: 'tabua', quantity: 20, slotIndex: 0 },
        { id: 'item-2', itemKey: 'pedra', quantity: 10, slotIndex: 1 },
      ],
      totals: { tabua: 20, pedra: 10 },
    }),
    deductMaterials: jest.fn().mockResolvedValue({
      status: 'ok',
      inventoryVersion: 4,
    }),
  };
  const logger = { emitEvent: jest.fn() };
  const service = new WorldBuildingService(
    worldSync as unknown as WorldSyncService,
    store as unknown as WorldPlacementStore,
    repository as unknown as WorldBuildingRepository,
    logger as unknown as StructuredLoggerService,
  );
  return { service, worldSync, store, repository, logger };
}

describe('WorldBuildingService', () => {
  it('permite que ADMIN use modo criador sem deduzir materiais e demole marco protegido', async () => {
    const { service, store, repository } = createHarness();

    const placed = await service.place(
      ADMIN_ACTOR,
      {
        mapId: 'atlas',
        mode: 'creator',
        blueprintId: 'pedra_cenica',
        snapMode: 'free',
        position: { x: 10, y: ORIGIN_Y + 2, z: 5 },
        yawRad: 0.5,
      },
      NOW_MS,
    );
    expect(placed.kind).toBe('ok');
    expect(repository.loadInventoryContext).not.toHaveBeenCalled();
    expect(repository.deductMaterials).not.toHaveBeenCalled();
    expect(store.place).toHaveBeenCalledTimes(1);

    store.get.mockResolvedValueOnce(
      samplePlacement({
        blueprintId: 'marco_fundador',
        ownerAccountId: OTHER_ID,
        placedAtMs: NOW_MS - 60_000,
      }),
    );
    const removed = await service.remove(
      ADMIN_ACTOR,
      { mapId: 'atlas', placementId: 'pl-1', mode: 'creator' },
      NOW_MS,
    );
    expect(removed.kind).toBe('ok');
    expect(store.remove).toHaveBeenCalledTimes(1);
  });

  it('bloqueia modo criador para PLAYER e exige materiais suficientes no modo jogador', async () => {
    const { service, repository, store } = createHarness();

    const unauthorized = await service.place(
      PLAYER_ACTOR,
      {
        mapId: 'atlas',
        mode: 'creator',
        blueprintId: 'pedra_cenica',
        snapMode: 'free',
        position: { x: 1, y: ORIGIN_Y, z: 1 },
        yawRad: 0,
      },
      NOW_MS,
    );
    expect(unauthorized.kind).toBe('error');
    if (unauthorized.kind === 'error') {
      expect(unauthorized.error.reason).toBe('unauthorized_creator_mode');
    }

    repository.loadInventoryContext.mockResolvedValueOnce({
      characterId: CHARACTER_ID,
      inventoryVersion: 3,
      items: [{ id: 'item-1', itemKey: 'tabua', quantity: 2, slotIndex: 0 }],
      totals: { tabua: 2 },
    });
    const poor = await service.place(
      PLAYER_ACTOR,
      {
        mapId: 'atlas',
        mode: 'player',
        blueprintId: 'casa_basica',
        snapMode: 'free',
        position: { x: 2, y: ORIGIN_Y, z: 2 },
        yawRad: 0,
      },
      NOW_MS,
    );
    expect(poor.kind).toBe('error');
    if (poor.kind === 'error') {
      expect(poor.error.reason).toBe('insufficient_materials');
    }
    expect(store.place).not.toHaveBeenCalled();
  });

  it('deduz materiais atomicamente e faz rollback no Redis em conflito de versão ou erro no DB', async () => {
    const { service, repository, store, logger } = createHarness();

    const okResult = await service.place(
      PLAYER_ACTOR,
      {
        mapId: 'atlas',
        mode: 'player',
        blueprintId: 'casa_basica',
        snapMode: 'free',
        position: { x: 2, y: ORIGIN_Y, z: 2 },
        yawRad: 0,
      },
      NOW_MS,
    );
    expect(okResult.kind).toBe('ok');
    expect(repository.deductMaterials).toHaveBeenCalledTimes(1);

    repository.deductMaterials.mockResolvedValueOnce({ status: 'conflict' });
    const conflictResult = await service.place(
      PLAYER_ACTOR,
      {
        mapId: 'atlas',
        mode: 'player',
        blueprintId: 'casa_basica',
        snapMode: 'free',
        position: { x: 3, y: ORIGIN_Y, z: 3 },
        yawRad: 0,
      },
      NOW_MS,
    );
    expect(conflictResult.kind).toBe('error');
    if (conflictResult.kind === 'error') {
      expect(conflictResult.error.reason).toBe('unavailable');
    }
    expect(store.remove).toHaveBeenCalledTimes(1);

    store.remove.mockRejectedValueOnce(new Error('redis down'));
    repository.deductMaterials.mockRejectedValueOnce(new Error('pg timeout'));
    await expect(
      service.place(
        PLAYER_ACTOR,
        {
          mapId: 'atlas',
          mode: 'player',
          blueprintId: 'casa_basica',
          snapMode: 'free',
          position: { x: 4, y: ORIGIN_Y, z: 4 },
          yawRad: 0,
        },
        NOW_MS,
      ),
    ).rejects.toThrow('pg timeout');
    expect(logger.emitEvent).toHaveBeenCalledWith(
      'error',
      expect.stringContaining('redis down'),
      expect.objectContaining({ errorCode: 'WORLD_BUILD_ROLLBACK_FAILED' }),
    );
  });

  it('rejeita bioma incompatível, colisão e construção em povoado alheio', async () => {
    const { service, store, repository } = createHarness();
    repository.loadInventoryContext.mockResolvedValue({
      characterId: CHARACTER_ID,
      inventoryVersion: 1,
      items: [
        { id: 'i1', itemKey: 'semente_erva', quantity: 5, slotIndex: 0 },
        { id: 'i2', itemKey: 'tabua', quantity: 20, slotIndex: 1 },
        { id: 'i3', itemKey: 'pedra', quantity: 20, slotIndex: 2 },
      ],
      totals: { semente_erva: 5, tabua: 20, pedra: 20 },
    });

    // Praça é `campo`, onde erva_sombra (floresta/bosque/pantano) é inválida.
    const badBiome = await service.place(
      PLAYER_ACTOR,
      {
        mapId: 'atlas',
        mode: 'player',
        blueprintId: 'erva_sombra',
        snapMode: 'free',
        position: { x: 1, y: ORIGIN_Y, z: 1 },
        yawRad: 0,
      },
      NOW_MS,
    );
    expect(badBiome.kind).toBe('error');
    if (badBiome.kind === 'error') {
      expect(badBiome.error.reason).toBe('incompatible_biome');
    }

    store.listAll.mockResolvedValueOnce([
      samplePlacement({
        placementId: 'existing-1',
        blueprintId: 'casa_basica',
        ownerAccountId: PLAYER_ID,
        position: { x: 2, y: ORIGIN_Y, z: 2 },
      }),
    ]);
    const collision = await service.place(
      PLAYER_ACTOR,
      {
        mapId: 'atlas',
        mode: 'player',
        blueprintId: 'casa_basica',
        snapMode: 'free',
        position: { x: 3, y: ORIGIN_Y, z: 2 },
        yawRad: 0,
      },
      NOW_MS,
    );
    expect(collision.kind).toBe('error');
    if (collision.kind === 'error') {
      expect(collision.error.reason).toBe('collision_structure');
    }

    store.listAll.mockResolvedValueOnce([
      samplePlacement({
        placementId: 'marco-other',
        blueprintId: 'marco_fundador',
        ownerAccountId: OTHER_ID,
        position: { x: 20, y: ORIGIN_Y, z: 0 },
      }),
    ]);
    const foreignPlot = await service.place(
      PLAYER_ACTOR,
      {
        mapId: 'atlas',
        mode: 'player',
        blueprintId: 'casa_basica',
        snapMode: 'free',
        position: { x: 2, y: ORIGIN_Y, z: 0 },
        yawRad: 0,
      },
      NOW_MS,
    );
    expect(foreignPlot.kind).toBe('error');
    if (foreignPlot.kind === 'error') {
      expect(foreignPlot.error.reason).toBe('no_plot_permission');
    }
  });

  it('aplica proteção de 24 h em marco_fundador para o próprio dono', async () => {
    const { service, store } = createHarness();
    store.get.mockResolvedValueOnce(
      samplePlacement({
        blueprintId: 'marco_fundador',
        ownerAccountId: PLAYER_ID,
        placedAtMs: NOW_MS - 3_600_000,
      }),
    );
    const blocked = await service.remove(
      PLAYER_ACTOR,
      { mapId: 'atlas', placementId: 'pl-1', mode: 'player' },
      NOW_MS,
    );
    expect(blocked.kind).toBe('error');
    if (blocked.kind === 'error') {
      expect(blocked.error.reason).toBe('demolition_protected');
    }

    store.get.mockResolvedValueOnce(
      samplePlacement({
        blueprintId: 'marco_fundador',
        ownerAccountId: PLAYER_ID,
        placedAtMs: NOW_MS - WORLD_BUILDING.DEMOLITION_PROTECTION_MS - 1,
      }),
    );
    const allowed = await service.remove(
      PLAYER_ACTOR,
      { mapId: 'atlas', placementId: 'pl-1', mode: 'player' },
      NOW_MS,
    );
    expect(allowed.kind).toBe('ok');
  });

  it('planeja dedução determinística de múltiplos stacks por id', () => {
    const plan = planMaterialDeduction(
      [
        { id: 'z-stack', itemKey: 'tabua', quantity: 5, slotIndex: 2 },
        { id: 'a-stack', itemKey: 'tabua', quantity: 4, slotIndex: 0 },
        { id: 'b-stone', itemKey: 'pedra', quantity: 8, slotIndex: 1 },
      ],
      [
        { itemId: 'tabua', qty: 6 },
        { itemId: 'pedra', qty: 8 },
      ],
    );
    expect(plan).toEqual({
      status: 'ok',
      plan: {
        updates: [{ id: 'z-stack', nextQuantity: 3 }],
        deleteIds: ['a-stack', 'b-stone'],
      },
    });
  });
});
