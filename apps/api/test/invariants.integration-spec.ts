import { randomUUID } from 'node:crypto';
import { ConflictException, INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { buildStarterInventory } from '@covenant/shared';
import { DevkitThreadStatus, InventoryContainer } from '@prisma/client';
import * as z from 'zod';
import { AppModule } from '../src/app.module';
import { configureApiApp } from '../src/app.setup';
import { StructuredLoggerService } from '../src/common/telemetry/structured-logger.service';
import { type ApiEnvConfig, validateApiEnv } from '../src/config/env.schema';
import { KafkaService } from '../src/infra/kafka.service';
import { PrismaService } from '../src/infra/prisma.service';
import { idempotencyLockKey } from '../src/infra/redis-counters.util';
import { RedisService } from '../src/infra/redis.service';
import { AdminRepository } from '../src/modules/admin/admin.repository';
import {
  accountSessionsKey,
  sessionKey,
} from '../src/modules/auth/session-index.util';
import { SessionService } from '../src/modules/auth/session.service';
import { DevkitThreadRepository } from '../src/modules/devkit-agent/devkit-thread.repository';
import {
  BaseIdempotentKafkaConsumer,
  KAFKA_MAX_PROCESS_ATTEMPTS,
} from '../src/modules/events/base-idempotent-kafka.consumer';
import { InventoryRepository } from '../src/modules/inventory/inventory.repository';
import {
  type IntegrationBackingServicesHandle,
  startIntegrationBackingServices,
} from './integration-containers.helper';

jest.setTimeout(120_000);

const PoisonPillSchema = z.object({
  eventId: z.string().min(1),
  traceId: z.string().nullable(),
});
type PoisonPillEvent = z.infer<typeof PoisonPillSchema>;

class AlwaysFailingConsumer extends BaseIdempotentKafkaConsumer<PoisonPillEvent> {
  processCalls = 0;

  constructor(
    kafka: KafkaService,
    redis: RedisService,
    config: ConfigService<ApiEnvConfig, true>,
    logger: StructuredLoggerService,
    consumerGroupId: string,
  ) {
    super(kafka, redis, config, logger, {
      consumerGroupId,
      topic: 'covenant.test.poison-pill',
      contextName: AlwaysFailingConsumer.name,
      schema: PoisonPillSchema,
      duplicateLogPrefix: 'Duplicate poison pill test event',
    });
  }

  protected processEvent(): Promise<void> {
    this.processCalls += 1;
    return Promise.reject(new Error('transient-poison-pill-failure'));
  }
}

describe('MEL-55 / MEL-54 Real Backing Services Invariants', () => {
  let backingHandle: IntegrationBackingServicesHandle | null = null;
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let kafka: KafkaService;
  let config: ConfigService<ApiEnvConfig, true>;
  let logger: StructuredLoggerService;
  let inventoryRepository: InventoryRepository;
  let sessionService: SessionService;
  let devkitThreadRepository: DevkitThreadRepository;
  let adminRepository: AdminRepository;

  const suffix = randomUUID().slice(0, 8);
  const accountEmail = `invariants-${suffix}@covenant.local`;
  const accountUsername = `Inv_${suffix}`;
  let accountId = '';
  let characterId = '';
  const createdRedisKeys: string[] = [];

  beforeAll(async () => {
    backingHandle = await startIntegrationBackingServices();

    const runtimeConfig = new ConfigService<ApiEnvConfig, true>(
      validateApiEnv(process.env),
    );
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue(runtimeConfig)
      .compile();

    app = moduleRef.createNestApplication({ bodyParser: false });
    configureApiApp(app);
    await app.init();

    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    kafka = app.get(KafkaService);
    config = app.get(ConfigService);
    logger = app.get(StructuredLoggerService);
    inventoryRepository = app.get(InventoryRepository);
    sessionService = app.get(SessionService);
    devkitThreadRepository = new DevkitThreadRepository(prisma);
    adminRepository = app.get(AdminRepository);

    const account = await prisma.account.create({
      data: {
        username: accountUsername,
        email: accountEmail,
        passwordHash: 'argon2-test-placeholder',
        emailVerifiedAt: new Date(),
      },
      select: { id: true },
    });
    accountId = account.id;

    const character = await prisma.character.create({
      data: {
        accountId,
        name: `Hero_${suffix}`,
        normalizedName: `hero_${suffix}`.toLowerCase(),
        originKey: 'settler',
        appearance: {
          bodyModel: 'male',
          skinTone: 'ochre',
          hairStyle: 'short',
          hairColor: 'obsidian',
          outfitStyle: 'tunic',
          outfitColor: 'slate',
        },
        hpCurrent: 100,
        staminaCurrent: 100,
        manaCurrent: 50,
      },
      select: { id: true },
    });
    characterId = character.id;
  });

  afterAll(async () => {
    if (redis && createdRedisKeys.length > 0) {
      await redis.delKeys(...createdRedisKeys).catch(() => undefined);
    }
    if (prisma && accountId) {
      await prisma.account
        .delete({ where: { id: accountId } })
        .catch(() => undefined);
    }
    if (app) {
      await app.close();
    }
    if (backingHandle) {
      await backingHandle.stop();
    }
  });

  it('grants starter kit exactly once under concurrent calls and returns real inventoryVersion to both callers', async () => {
    const entries = buildStarterInventory('settler');
    const results = await Promise.all([
      inventoryRepository.grantStarterKitOnce(characterId, entries),
      inventoryRepository.grantStarterKitOnce(characterId, entries),
    ]);

    expect(results.filter((item) => item.granted)).toHaveLength(1);
    expect(results.filter((item) => !item.granted)).toHaveLength(1);
    expect(results.every((item) => item.version === 1)).toBe(true);

    const persisted = await prisma.inventoryItem.findMany({
      where: { characterId },
    });
    expect(persisted).toHaveLength(entries.length);
  });

  it('enforces PostgreSQL CHECK and UNIQUE(characterId, equippedSlot) constraints on InventoryItem', async () => {
    const invalidCases = [
      {
        label: 'InventoryItem_quantity_positive_chk',
        values: { quantity: 0, quality: 25, durability: 10, slotIndex: 20 },
      },
      {
        label: 'InventoryItem_quantity_positive_chk',
        values: { quantity: -1, quality: 25, durability: 10, slotIndex: 21 },
      },
      {
        label: 'InventoryItem_quality_range_chk',
        values: { quantity: 1, quality: 0, durability: 10, slotIndex: 22 },
      },
      {
        label: 'InventoryItem_quality_range_chk',
        values: { quantity: 1, quality: 101, durability: 10, slotIndex: 23 },
      },
      {
        label: 'InventoryItem_durability_nonnegative_chk',
        values: { quantity: 1, quality: 25, durability: -1, slotIndex: 24 },
      },
      {
        label: 'InventoryItem_slotIndex_nonnegative_chk',
        values: { quantity: 1, quality: 25, durability: 10, slotIndex: -1 },
      },
    ];

    const rejected = await Promise.allSettled(
      invalidCases.map(({ values }) =>
        prisma.inventoryItem.create({
          data: {
            characterId,
            container: InventoryContainer.BACKPACK,
            itemKey: 'test_item',
            ...values,
          },
        }),
      ),
    );
    rejected.forEach((outcome, index) => {
      expect(outcome.status).toBe('rejected');
      const reason =
        outcome.status === 'rejected' ? String(outcome.reason) : '';
      expect(reason).toContain(invalidCases[index]?.label ?? '');
    });

    const nullSlotA = await prisma.inventoryItem.create({
      data: {
        characterId,
        container: InventoryContainer.PLAZA_CHEST,
        itemKey: 'chest_a',
        quantity: 1,
        quality: 1,
        durability: null,
        slotIndex: 0,
        equippedSlot: null,
      },
    });
    const nullSlotB = await prisma.inventoryItem.create({
      data: {
        characterId,
        container: InventoryContainer.PLAZA_CHEST,
        itemKey: 'chest_b',
        quantity: 1,
        quality: 100,
        durability: 0,
        slotIndex: 1,
        equippedSlot: null,
      },
    });
    expect(nullSlotA.id).not.toBe(nullSlotB.id);

    await prisma.inventoryItem.create({
      data: {
        characterId,
        container: InventoryContainer.PLAZA_CHEST,
        itemKey: 'sword_a',
        quantity: 1,
        quality: 50,
        durability: 10,
        slotIndex: 2,
        equippedSlot: 'mainHand',
      },
    });

    await expect(
      prisma.inventoryItem.create({
        data: {
          characterId,
          container: InventoryContainer.PLAZA_CHEST,
          itemKey: 'sword_b',
          quantity: 1,
          quality: 50,
          durability: 10,
          slotIndex: 3,
          equippedSlot: 'mainHand',
        },
      }),
    ).rejects.toThrow();
  });

  it('promotes an MFA_PENDING session atomically in real Redis Lua under concurrent calls', async () => {
    const familyId = randomUUID();
    const { rawSid, session } = await sessionService.createSession({
      accountId,
      username: accountUsername,
      familyId,
      state: 'MFA_PENDING',
      mfaMethods: ['totp'],
    });
    const indexKey = accountSessionsKey(accountId);
    createdRedisKeys.push(indexKey, sessionKey(session.sidHash));

    await expect(
      sessionService.promoteVerifiedSession(rawSid, randomUUID()),
    ).resolves.toBeNull();
    expect(await sessionService.getSessionByRawSid(rawSid)).toMatchObject({
      state: 'MFA_PENDING',
    });

    const attempts = await Promise.all([
      sessionService.promoteVerifiedSession(rawSid, accountId),
      sessionService.promoteVerifiedSession(rawSid, accountId),
    ]);

    const winners = attempts.filter((entry) => entry !== null);
    const losers = attempts.filter((entry) => entry === null);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);

    const winner = winners[0];
    if (!winner) {
      throw new Error('Expected one winning session promotion.');
    }
    createdRedisKeys.push(sessionKey(winner.sidHash));

    expect(winner.state).toBe('AUTHENTICATED');
    expect(winner.rawSid).toBeDefined();
    expect(await sessionService.getSessionByRawSid(rawSid)).toBeNull();
    expect(
      await sessionService.getSessionByRawSid(winner.rawSid),
    ).toMatchObject({
      accountId,
      sidHash: winner.sidHash,
      state: 'AUTHENTICATED',
    });

    const members = await redis.getSetMembers(indexKey);
    expect(members).toContain(winner.sidHash);
    expect(members).not.toContain(session.sidHash);
  });

  it('fences DevkitThreadRepository updates and releases with claimToken and claimExpiresAt', async () => {
    const thread = await devkitThreadRepository.createThread({
      accountId,
      title: 'Concurrency Fencing Test',
      provider: 'deterministic-fallback',
      modelName: 'gemini-2.5-flash',
      initialMessages: [],
    });

    const claims = await Promise.all([
      devkitThreadRepository.claimThreadForTurn({
        accountId,
        threadId: thread.id,
        expectedStatuses: [DevkitThreadStatus.IDLE],
        expectedUpdatedAt: thread.updatedAt,
      }),
      devkitThreadRepository.claimThreadForTurn({
        accountId,
        threadId: thread.id,
        expectedStatuses: [DevkitThreadStatus.IDLE],
        expectedUpdatedAt: thread.updatedAt,
      }),
    ]);

    const winners = claims.filter((entry) => entry !== null);
    expect(winners).toHaveLength(1);
    const firstClaim = winners[0];
    if (!firstClaim) {
      throw new Error('Expected one winning thread claim.');
    }

    const wrongToken = randomUUID();
    await devkitThreadRepository.releaseThreadClaim({
      accountId,
      threadId: thread.id,
      claimToken: wrongToken,
    });
    await expect(
      devkitThreadRepository.updateThreadState({
        accountId,
        threadId: thread.id,
        claimToken: wrongToken,
        status: DevkitThreadStatus.COMPLETED,
        provider: 'deterministic-fallback',
        modelName: 'gemini-2.5-flash',
        lastNode: 'verify',
        totalTokensUsed: 10,
        pendingApproval: null,
        messages: [],
      }),
    ).rejects.toThrow(ConflictException);

    await prisma.devkitAgentThread.update({
      where: { id: thread.id },
      data: { claimExpiresAt: new Date(Date.now() - 10_000) },
    });
    const staleRow = await devkitThreadRepository.findOwnedThread(
      accountId,
      thread.id,
    );
    if (!staleRow) {
      throw new Error('Expected thread to exist after lease expiration.');
    }

    const takeoverClaim = await devkitThreadRepository.claimThreadForTurn({
      accountId,
      threadId: thread.id,
      expectedStatuses: [DevkitThreadStatus.IDLE],
      expectedUpdatedAt: staleRow.updatedAt,
    });
    expect(takeoverClaim).not.toBeNull();
    if (!takeoverClaim) {
      throw new Error('Expected takeover claim to succeed.');
    }

    await expect(
      devkitThreadRepository.updateThreadState({
        accountId,
        threadId: thread.id,
        claimToken: firstClaim.claimToken,
        status: DevkitThreadStatus.FAILED,
        provider: 'deterministic-fallback',
        modelName: 'gemini-2.5-flash',
        lastNode: 'stale-write',
        totalTokensUsed: 99,
        pendingApproval: null,
        messages: [],
      }),
    ).rejects.toThrow(ConflictException);

    const committed = await devkitThreadRepository.updateThreadState({
      accountId,
      threadId: thread.id,
      claimToken: takeoverClaim.claimToken,
      status: DevkitThreadStatus.COMPLETED,
      provider: 'deterministic-fallback',
      modelName: 'gemini-2.5-flash',
      lastNode: 'done',
      totalTokensUsed: 42,
      pendingApproval: null,
      messages: [],
    });
    expect(committed.status).toBe(DevkitThreadStatus.COMPLETED);
    expect(committed.totalTokensUsed).toBe(42);
  });

  it('routes a poison-pill Kafka event to DLQ after max attempts using real Redis locks and counters', async () => {
    const groupId = `inv-poison-${suffix}`;
    const eventId = `evt-${suffix}`;
    const raw = JSON.stringify({ eventId, traceId: null });
    const consumer = new AlwaysFailingConsumer(
      kafka,
      redis,
      config,
      logger,
      groupId,
    );
    createdRedisKeys.push(
      `kafka_attempts:${groupId}:${eventId}`,
      idempotencyLockKey(groupId, eventId),
    );

    const runAttempt = () =>
      consumer.handleRawMessage('covenant.test.poison-pill', raw);

    await expect(runAttempt()).rejects.toThrow('transient-poison-pill-failure');
    await expect(runAttempt()).rejects.toThrow('transient-poison-pill-failure');
    await expect(runAttempt()).rejects.toThrow('transient-poison-pill-failure');
    await expect(runAttempt()).rejects.toThrow('transient-poison-pill-failure');
    await expect(runAttempt()).resolves.toBe('dlq');
    await expect(runAttempt()).resolves.toBe('duplicate');
    expect(consumer.processCalls).toBe(KAFKA_MAX_PROCESS_ATTEMPTS);
  });

  it('counts all 14 Prisma schema tables including CharacterSkill and InventoryItem in AdminRepository', async () => {
    const summary = await adminRepository.getDatabaseSummary({
      outboxStatus: 'ALL',
      limit: 10,
      offset: 0,
      auditOffset: 0,
    });
    const names = summary.tables.map((entry) => entry.table);
    expect(names).toHaveLength(14);
    expect(names).toContain('CharacterSkill');
    expect(names).toContain('InventoryItem');
    expect(summary.tables.find((t) => t.table === 'InventoryItem')?.rows).toBe(
      buildStarterInventory('settler').length + 3,
    );
  });
});
