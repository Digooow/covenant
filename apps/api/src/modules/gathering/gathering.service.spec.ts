import {
  gatherChunkForPosition,
  gatherNodesInChunk,
  getWorldMapLayout,
  worldSpawnSite,
} from '@covenant/shared';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { PrismaService } from '../../infra/prisma.service';
import type { WorldSyncService } from '../world/world-sync.service';
import {
  type GatherClaimResult,
  type GatheringNodeStore,
  hmacGatherRollUnit,
} from './gathering-node.store';
import { GatheringService } from './gathering.service';

const LAYOUT = getWorldMapLayout('atlas');
const SPAWN = worldSpawnSite(LAYOUT).center;
const CHUNK = gatherChunkForPosition(SPAWN.x, SPAWN.z);
const TEST_NODE = gatherNodesInChunk(LAYOUT, CHUNK.cx, CHUNK.cz)[0]!;

const ACC_1 = '550e8400-e29b-41d4-a716-446655440001';
const ACC_2 = '550e8400-e29b-41d4-a716-446655440002';
const CHAR_1 = '660e8400-e29b-41d4-a716-446655440001';
const CHAR_2 = '660e8400-e29b-41d4-a716-446655440002';
const ACTOR_1 = { connectionId: 'sock-1', accountId: ACC_1 };
const ACTOR_2 = { connectionId: 'sock-2', accountId: ACC_2 };

function baseCharacterRow(
  overrides?: Partial<{
    staminaCurrent: number;
    inventoryVersion: number;
    inventoryItems: unknown[];
  }>,
) {
  return {
    inventoryVersion: overrides?.inventoryVersion ?? 1,
    staminaCurrent: overrides?.staminaCurrent ?? 100,
    attributes: {
      physique: 5,
      dexterity: 5,
      stamina: 5,
      magic: 5,
      perception: 5,
      willpower: 5,
      handling: 5,
    },
    skills: [],
    inventoryItems: overrides?.inventoryItems ?? [
      {
        itemKey: 'rustic_multitool',
        quantity: 1,
        quality: 50,
        durability: 50,
        slotIndex: 0,
        creatorCharacterId: null,
      },
    ],
  };
}

function createHarness() {
  let lock: {
    accountId: string;
    characterId: string;
    expiresAtMs: number;
  } | null = null;
  let epoch = 0;
  let depletedUntilMs = 0;

  const worldSync = {
    positionOf: jest.fn(
      (connId: string): ReturnType<WorldSyncService['positionOf']> => ({
        accountId: connId === 'sock-1' ? ACC_1 : ACC_2,
        mapId: 'atlas' as const,
        layout: LAYOUT,
        position: { ...TEST_NODE.position },
      }),
    ),
  };

  const nodeStore = {
    claim: jest.fn(
      (input: {
        accountId: string;
        characterId: string;
        nowMs: number;
        durationMs: number;
      }): Promise<GatherClaimResult> => {
        if (depletedUntilMs > input.nowMs) {
          return Promise.resolve({
            status: 'depleted',
            respawnAtMs: depletedUntilMs,
          });
        }
        if (
          lock &&
          lock.expiresAtMs > input.nowMs &&
          (lock.accountId !== input.accountId ||
            lock.characterId !== input.characterId)
        ) {
          return Promise.resolve({
            status: 'busy',
            expiresAtMs: lock.expiresAtMs,
          });
        }
        lock = {
          accountId: input.accountId,
          characterId: input.characterId,
          expiresAtMs: input.nowMs + input.durationMs + 2_000,
        };
        return Promise.resolve({ status: 'claimed', epoch });
      },
    ),
    complete: jest.fn(
      (input: {
        accountId: string;
        characterId: string;
        nowMs: number;
        respawnAtMs: number;
      }) => {
        if (
          lock?.accountId !== input.accountId ||
          lock.characterId !== input.characterId ||
          lock.expiresAtMs <= input.nowMs
        ) {
          return Promise.resolve({ status: 'lock_lost' as const });
        }
        lock = null;
        depletedUntilMs = input.respawnAtMs;
        epoch += 1;
        return Promise.resolve({
          status: 'completed' as const,
          nextEpoch: epoch,
        });
      },
    ),
    release: jest.fn((input: { accountId: string; characterId: string }) => {
      if (
        lock?.accountId === input.accountId &&
        lock.characterId === input.characterId
      ) {
        lock = null;
        return Promise.resolve(true);
      }
      return Promise.resolve(false);
    }),
    getNodeState: jest.fn(() =>
      Promise.resolve({
        depletedUntilMs,
        epoch,
        lockAccountId: lock?.accountId ?? null,
        lockCharacterId: lock?.characterId ?? null,
        lockExpiresAtMs: lock?.expiresAtMs ?? 0,
      }),
    ),
    rollUnit: jest.fn(() => 0.1),
  };

  const tx = {
    character: {
      findFirst: jest.fn().mockResolvedValue(baseCharacterRow()),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    inventoryItem: {
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      createMany: jest.fn().mockResolvedValue({ count: 2 }),
    },
    $executeRaw: jest.fn().mockResolvedValue(2),
  };
  const prisma = {
    ...tx,
    $transaction: jest.fn((cb: (client: typeof tx) => Promise<unknown>) =>
      cb(tx),
    ),
  };

  const logger = { emitEvent: jest.fn() };
  const service = new GatheringService(
    worldSync as unknown as WorldSyncService,
    nodeStore as unknown as GatheringNodeStore,
    prisma as unknown as PrismaService,
    logger as unknown as StructuredLoggerService,
  );

  return { service, worldSync, nodeStore, prisma, logger };
}

describe('GatheringService', () => {
  it('corrida Promise.all entre 2 jogadores concede o lock a apenas 1 e retorna busy ao outro', async () => {
    const { service } = createHarness();
    const [first, second] = await Promise.all([
      service.start(
        ACTOR_1,
        { characterId: CHAR_1, nodeId: TEST_NODE.nodeId },
        1_000,
      ),
      service.start(
        ACTOR_2,
        { characterId: CHAR_2, nodeId: TEST_NODE.nodeId },
        1_000,
      ),
    ]);

    const outcomes = [first, second];
    const okCount = outcomes.filter((r) => r.kind === 'ok').length;
    const busyCount = outcomes.filter(
      (r) => r.kind === 'error' && r.error.code === 'busy',
    ).length;
    expect(okCount).toBe(1);
    expect(busyCount).toBe(1);
  });

  it('conclui coleta com material, qualidade, XP em cascata e esgotamento do nó', async () => {
    const { service, nodeStore, prisma } = createHarness();
    const req = { characterId: CHAR_1, nodeId: TEST_NODE.nodeId };
    const started = await service.start(ACTOR_1, req, 1_000);
    expect(started.kind).toBe('ok');

    const completed = await service.complete(ACTOR_1, req, 5_000);
    expect(completed.kind).toBe('ok');
    if (completed.kind !== 'ok') return;
    expect(completed.value.done.itemId).toBe(TEST_NODE.itemId);
    expect(completed.value.done.rarity).toBe('comum');
    expect(completed.value.done.quality).toBeGreaterThanOrEqual(1);
    expect(completed.value.done.skillGains.length).toBeGreaterThanOrEqual(1);
    expect(completed.value.done.skillGains[0]?.skillId).toBe(TEST_NODE.skillId);
    expect(completed.value.resourceState.available).toBe(false);
    expect(completed.value.resourceState.respawnAtMs).toBeGreaterThan(5_000);
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    expect(nodeStore.complete).toHaveBeenCalledTimes(1);
  });

  it('recusa fora do alcance, fora do mundo, nó inválido, stamina insuficiente e ferramenta inadequada', async () => {
    const { service, worldSync, prisma, nodeStore } = createHarness();
    const req = { characterId: CHAR_1, nodeId: TEST_NODE.nodeId };

    worldSync.positionOf.mockReturnValueOnce(null);
    await expect(service.start(ACTOR_1, req, 1_000)).resolves.toMatchObject({
      error: { code: 'not_in_world' },
    });

    await expect(
      service.start(ACTOR_1, { characterId: CHAR_1, nodeId: 'bad' }, 1_000),
    ).resolves.toMatchObject({ error: { code: 'unknown_node' } });

    worldSync.positionOf.mockReturnValueOnce({
      accountId: ACC_1,
      mapId: 'atlas',
      layout: LAYOUT,
      position: { x: TEST_NODE.position.x + 10, y: 0, z: TEST_NODE.position.z },
    });
    await expect(service.start(ACTOR_1, req, 1_000)).resolves.toMatchObject({
      error: { code: 'too_far' },
    });

    prisma.character.findFirst.mockResolvedValueOnce(
      baseCharacterRow({ staminaCurrent: 0 }),
    );
    await expect(service.start(ACTOR_1, req, 1_000)).resolves.toMatchObject({
      error: { code: 'insufficient_stamina' },
    });
    expect(nodeStore.release).toHaveBeenCalled();

    nodeStore.rollUnit.mockReturnValueOnce(0.9999);
    await expect(service.start(ACTOR_1, req, 1_000)).resolves.toMatchObject({
      error: { code: 'tool_required' },
    });
  });

  it('libera o lock em falha transitória de banco e em conflito otimista', async () => {
    const { service, nodeStore, prisma } = createHarness();
    const req = { characterId: CHAR_1, nodeId: TEST_NODE.nodeId };

    await service.start(ACTOR_1, req, 1_000);
    prisma.$transaction.mockRejectedValueOnce(new Error('pg timeout'));
    await expect(service.complete(ACTOR_1, req, 2_000)).rejects.toThrow(
      'pg timeout',
    );
    expect(nodeStore.release).toHaveBeenCalledWith({
      nodeId: TEST_NODE.nodeId,
      accountId: ACC_1,
      characterId: CHAR_1,
    });

    await service.start(ACTOR_1, req, 3_000);
    prisma.character.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.complete(ACTOR_1, req, 4_000)).resolves.toMatchObject({
      error: { code: 'conflict' },
    });
    expect(nodeStore.release).toHaveBeenCalledTimes(2);
  });

  it('cancela e libera o lock do jogador dono', async () => {
    const { service, nodeStore } = createHarness();
    const req = { characterId: CHAR_1, nodeId: TEST_NODE.nodeId };
    await service.start(ACTOR_1, req, 1_000);
    await expect(service.cancel(ACTOR_1, req)).resolves.toEqual({
      nodeId: TEST_NODE.nodeId,
      cancelled: true,
    });
    expect(nodeStore.release).toHaveBeenCalledWith({
      nodeId: TEST_NODE.nodeId,
      accountId: ACC_1,
      characterId: CHAR_1,
    });
  });

  it('alterar o segredo do servidor altera o resultado HMAC da raridade', () => {
    const diffs = Array.from({ length: 20 }, (_, epoch) => {
      const a = hmacGatherRollUnit('secret-alpha', TEST_NODE.nodeId, epoch);
      const b = hmacGatherRollUnit('secret-beta', TEST_NODE.nodeId, epoch);
      return a !== b;
    });
    expect(diffs.every(Boolean)).toBe(true);
  });
});
