import { type InventoryEntry, getWorldMapLayout } from '@covenant/shared';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { WorldSyncService } from '../world/world-sync.service';
import type { CraftPendingStore } from './crafting-pending.store';
import type { CraftingRepository } from './crafting.repository';
import { CraftingService } from './crafting.service';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';
const CHARACTER_ID = '660e8400-e29b-41d4-a716-446655440000';
const ACTOR = { connectionId: 'socket-1', accountId: ACCOUNT_ID };
const LAYOUT = getWorldMapLayout('atlas');
const FAR_AWAY = { x: 5_000, y: 0, z: 5_000 };

function entry(
  itemKey: string,
  quantity: number,
  slotIndex: number,
): InventoryEntry {
  return { itemKey, quantity, quality: 40, durability: null, slotIndex };
}

const AXE_MATERIALS = [
  entry('pedra', 2, 0),
  entry('galho', 2, 1),
  entry('corda', 1, 2),
];

function createHarness() {
  const worldSync = {
    positionOf: jest.fn().mockReturnValue({
      accountId: ACCOUNT_ID,
      mapId: 'atlas',
      layout: LAYOUT,
      position: FAR_AWAY,
    }),
  };
  const repository = {
    loadCraftContext: jest.fn().mockResolvedValue({
      inventoryVersion: 3,
      skillRank: 0,
      entries: AXE_MATERIALS,
    }),
    commitCraft: jest.fn().mockResolvedValue({
      status: 'ok',
      inventoryVersion: 4,
      skillGains: [{ skillId: 'smithing', rank: 0, xp: 10, ranksGained: 0 }],
    }),
  };
  const pending = {
    start: jest.fn().mockResolvedValue(true),
    claimReady: jest.fn(),
    restore: jest.fn().mockResolvedValue(undefined),
    cancel: jest.fn().mockResolvedValue(true),
  };
  const logger = { emitEvent: jest.fn() };
  const service = new CraftingService(
    worldSync as unknown as WorldSyncService,
    repository as unknown as CraftingRepository,
    pending as unknown as CraftPendingStore,
    logger as unknown as StructuredLoggerService,
  );
  return { worldSync, repository, pending, logger, service };
}

function pendingAxe(endsAtMs: number) {
  return {
    characterId: CHARACTER_ID,
    recipeId: 'machado_pedra',
    times: 1,
    startedAtMs: 0,
    endsAtMs,
  };
}

describe('CraftingService.start', () => {
  it('guarda a fila com o fim calculado pelo tempo da receita', async () => {
    const { service, pending } = createHarness();
    const result = await service.start(
      ACTOR,
      { characterId: CHARACTER_ID, recipeId: 'machado_pedra', times: 1 },
      1_000,
    );
    expect(result).toEqual({
      kind: 'ok',
      value: {
        recipeId: 'machado_pedra',
        times: 1,
        startedAtMs: 1_000,
        endsAtMs: 7_000,
      },
    });
    expect(pending.start).toHaveBeenCalledWith(
      ACCOUNT_ID,
      expect.objectContaining({ characterId: CHARACTER_ID, endsAtMs: 7_000 }),
      1_000,
    );
  });

  it('recusa receita desconhecida, fora do mundo e longe da forja', async () => {
    const { service, worldSync } = createHarness();
    const request = {
      characterId: CHARACTER_ID,
      recipeId: 'nao_existe',
      times: 1,
    };
    await expect(service.start(ACTOR, request, 0)).resolves.toMatchObject({
      error: { code: 'unknown_recipe' },
    });
    const forge = { ...request, recipeId: 'machado_bronze' };
    await expect(service.start(ACTOR, forge, 0)).resolves.toMatchObject({
      error: { code: 'too_far' },
    });
    worldSync.positionOf.mockReturnValueOnce(null);
    await expect(service.start(ACTOR, forge, 0)).resolves.toMatchObject({
      error: { code: 'not_in_world' },
    });
  });

  it('recusa personagem de outra conta, falta de material e fila ocupada', async () => {
    const { service, repository, pending } = createHarness();
    const request = {
      characterId: CHARACTER_ID,
      recipeId: 'machado_pedra',
      times: 1,
    };
    repository.loadCraftContext.mockResolvedValueOnce(null);
    await expect(service.start(ACTOR, request, 0)).resolves.toMatchObject({
      error: { code: 'character_not_found' },
    });
    await expect(
      service.start(ACTOR, { ...request, times: 2 }, 0),
    ).resolves.toMatchObject({
      error: { code: 'missing_materials' },
    });
    pending.start.mockResolvedValueOnce(false);
    await expect(service.start(ACTOR, request, 0)).resolves.toMatchObject({
      error: { code: 'busy' },
    });
  });
});

describe('CraftingService.collect', () => {
  const request = { characterId: CHARACTER_ID };

  it('cria, assina o machado e grava mochila e XP na versão lida', async () => {
    const { service, pending, repository } = createHarness();
    pending.claimReady.mockResolvedValue({
      status: 'claimed',
      state: pendingAxe(5_000),
    });
    const result = await service.collect(ACTOR, request, 6_000);
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.value.outputs).toHaveLength(1);
    expect(result.value.outputs[0]?.itemKey).toBe('machado_pedra');
    expect(result.value.inventoryVersion).toBe(4);
    const calls = repository.commitCraft.mock.calls as unknown[][];
    const commit = calls[0]?.[0] as {
      expectedVersion: number;
      entries: InventoryEntry[];
      skillShares: { skillId: string }[];
    };
    expect(commit.expectedVersion).toBe(3);
    expect(commit.entries).toEqual([
      expect.objectContaining({
        itemKey: 'machado_pedra',
        creatorCharacterId: CHARACTER_ID,
      }),
    ]);
    expect(commit.skillShares.map((share) => share.skillId)).toEqual([
      'smithing',
      'crafting',
    ]);
    expect(pending.restore).not.toHaveBeenCalled();
  });

  it('sem fila ou fora do prazo responde sem restaurar nem tocar no banco', async () => {
    const { service, pending, repository } = createHarness();
    pending.claimReady.mockResolvedValueOnce({ status: 'missing' });
    await expect(service.collect(ACTOR, request, 0)).resolves.toMatchObject({
      error: { code: 'nothing_pending' },
    });
    pending.claimReady.mockResolvedValueOnce({ status: 'not_ready' });
    await expect(service.collect(ACTOR, request, 4_000)).resolves.toMatchObject(
      {
        error: { code: 'not_ready' },
      },
    );
    expect(pending.restore).not.toHaveBeenCalled();
    expect(repository.loadCraftContext).not.toHaveBeenCalled();
  });

  it('devolve a fila quando houve conflito otimista', async () => {
    const { service, pending, repository } = createHarness();
    pending.claimReady.mockResolvedValue({
      status: 'claimed',
      state: pendingAxe(5_000),
    });
    repository.commitCraft.mockResolvedValueOnce({ status: 'conflict' });
    await expect(service.collect(ACTOR, request, 6_000)).resolves.toMatchObject(
      {
        error: { code: 'conflict' },
      },
    );
    expect(pending.restore).toHaveBeenCalledTimes(1);
  });

  it('devolve a fila e relança erro quando commitCraft falha transitoriamente', async () => {
    const { service, pending, repository } = createHarness();
    const state = pendingAxe(5_000);
    pending.claimReady.mockResolvedValue({ status: 'claimed', state });
    repository.commitCraft.mockRejectedValueOnce(new Error('pg timeout'));
    await expect(service.collect(ACTOR, request, 6_000)).rejects.toThrow(
      'pg timeout',
    );
    expect(pending.restore).toHaveBeenCalledWith(ACCOUNT_ID, state, 6_000);
  });

  it('loga erro estruturado se restaurar a fila também falhar após exceção', async () => {
    const { service, pending, repository, logger } = createHarness();
    pending.claimReady.mockResolvedValue({
      status: 'claimed',
      state: pendingAxe(5_000),
    });
    repository.commitCraft.mockRejectedValueOnce(new Error('pg timeout'));
    pending.restore.mockRejectedValueOnce(new Error('redis down'));
    await expect(service.collect(ACTOR, request, 6_000)).rejects.toThrow(
      'pg timeout',
    );
    expect(logger.emitEvent).toHaveBeenCalledWith(
      'error',
      expect.stringContaining('redis down'),
      expect.objectContaining({ errorCode: 'CRAFT_PENDING_RESTORE_FAILED' }),
    );
  });

  it('descarta a fila quando os materiais sumiram', async () => {
    const { service, pending, repository } = createHarness();
    pending.claimReady.mockResolvedValue({
      status: 'claimed',
      state: pendingAxe(0),
    });
    repository.loadCraftContext.mockResolvedValueOnce({
      inventoryVersion: 3,
      skillRank: 0,
      entries: [entry('pedra', 1, 0)],
    });
    await expect(service.collect(ACTOR, request, 1)).resolves.toMatchObject({
      error: { code: 'missing_materials' },
    });
    expect(pending.restore).not.toHaveBeenCalled();
    expect(repository.commitCraft).not.toHaveBeenCalled();
  });
});

describe('CraftingService.cancel', () => {
  it('cancela a fila do personagem da conta', async () => {
    const { service, pending } = createHarness();
    await expect(
      service.cancel(ACTOR, { characterId: CHARACTER_ID }),
    ).resolves.toBe(true);
    expect(pending.cancel).toHaveBeenCalledWith(ACCOUNT_ID, CHARACTER_ID);
  });
});
