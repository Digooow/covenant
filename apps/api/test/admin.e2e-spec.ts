import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AdminOverviewResponseSchema,
  AdminRedisPurgeResponseSchema,
  AdminUsersResponseSchema,
} from '@covenant/shared';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApiApp } from '../src/app.setup';
import {
  InfraProbesService,
  type ReadinessChecks,
} from '../src/infra/infra-probes.service';
import { KafkaService } from '../src/infra/kafka.service';
import { PrismaService } from '../src/infra/prisma.service';
import { RedisService } from '../src/infra/redis.service';
import { SessionService } from '../src/modules/auth/session.service';

const ORIGIN = 'http://localhost:4200';
const ADMIN_ID = '550e8400-e29b-41d4-a716-446655440010';
const OUTBOX_FAILED_ID = '550e8400-e29b-41d4-a716-446655440888';

describe('Admin Ops Console API (e2e)', () => {
  let app: INestApplication<App>;
  let adminMfaEnabled = true;
  const sessionStore = new Map<string, string>();
  const auditCreate = jest.fn().mockResolvedValue({});

  beforeAll(async () => {
    const healthyChecks: ReadinessChecks = {
      postgres: { status: 'up', latencyMs: 1 },
      redis: { status: 'up', latencyMs: 1 },
      kafka: { status: 'up', latencyMs: 2 },
      s3: { status: 'up', latencyMs: 3 },
    };

    const prismaStub = {
      $connect: jest.fn(),
      $disconnect: jest.fn(),
      $queryRaw: jest.fn((strings: TemplateStringsArray) => {
        const sql = strings.join(' ');
        if (sql.includes('FILTER')) {
          return Promise.resolve([
            {
              total: 3n,
              verified: 3n,
              mfa: 1n,
              privileged: 2n,
              new24h: 1n,
              new7d: 2n,
              new30d: 3n,
              characters: 2n,
              books: 1n,
              devkit_threads: 1n,
              pending: 0n,
              published: 2n,
              failed: 1n,
            },
          ]);
        }
        return Promise.resolve([]);
      }),
      account: {
        findUnique: jest.fn(({ where }: { where: { id: string } }) =>
          Promise.resolve(
            where.id === ADMIN_ID
              ? { role: 'ADMIN', mfaEnabled: adminMfaEnabled }
              : { role: 'PLAYER', mfaEnabled: false },
          ),
        ),
        count: jest.fn().mockResolvedValue(3),
        findMany: jest.fn().mockResolvedValue([
          {
            id: ADMIN_ID,
            username: 'Warden_Admin',
            email: 'warden@covenant.dev',
            role: 'ADMIN',
            emailVerifiedAt: new Date(),
            mfaEnabled: true,
            createdAt: new Date(),
            _count: { passkeys: 1, oauthAccounts: 0, characters: 2 },
          },
        ]),
      },
      refreshToken: { count: jest.fn().mockResolvedValue(1) },
      mfaBackupCode: { count: jest.fn().mockResolvedValue(4) },
      accountOAuthAccount: { count: jest.fn().mockResolvedValue(0) },
      accountPasskey: { count: jest.fn().mockResolvedValue(1) },
      character: { count: jest.fn().mockResolvedValue(2) },
      characterAttribute: { count: jest.fn().mockResolvedValue(2) },
      book: { count: jest.fn().mockResolvedValue(1) },
      devkitAgentThread: { count: jest.fn().mockResolvedValue(1) },
      devkitKnowledgeChunk: { count: jest.fn().mockResolvedValue(10) },
      outboxEvent: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([
          {
            id: OUTBOX_FAILED_ID,
            aggregateType: 'Account',
            aggregateId: ADMIN_ID,
            eventType: 'covenant.world.events.v1',
            status: 'FAILED',
            retryCount: 3,
            lastError: 'timeout',
            createdAt: new Date(),
            processedAt: new Date(),
          },
        ]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({ status: 'FAILED' }),
      },
      auditLog: {
        count: jest.fn().mockResolvedValue(2),
        findMany: jest.fn().mockResolvedValue([]),
        create: auditCreate,
      },
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaStub)
      .overrideProvider(RedisService)
      .useValue({
        ping: jest.fn().mockResolvedValue('PONG'),
        getString: jest.fn((key: string) =>
          Promise.resolve(sessionStore.get(key) ?? null),
        ),
        setStringEx: jest.fn((key: string, _ttl: number, value: string) => {
          sessionStore.set(key, value);
          return Promise.resolve();
        }),
        delKeys: jest.fn().mockResolvedValue(1),
        addToSetWithTtl: jest.fn().mockResolvedValue(undefined),
        getSetMembers: jest.fn().mockResolvedValue([]),
        removeSetMembers: jest.fn().mockResolvedValue(undefined),
        incrementCounterWithTtl: jest.fn((key: string) => {
          const next = Number(sessionStore.get(key) ?? '0') + 1;
          sessionStore.set(key, String(next));
          return Promise.resolve(next);
        }),
        getJson: jest.fn((key: string) => {
          const raw = sessionStore.get(key);
          return Promise.resolve(raw ? (JSON.parse(raw) as unknown) : null);
        }),
        setJsonEx: jest.fn((key: string, _ttl: number, value: unknown) => {
          sessionStore.set(key, JSON.stringify(value));
          return Promise.resolve();
        }),
        incrementThrottle: jest.fn().mockResolvedValue({
          totalHits: 1,
          timeToExpire: 60,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
        inspectAdminSummary: jest.fn().mockResolvedValue({
          available: true,
          usedMemoryHuman: '2M',
          dbSize: 10,
          hitRatio: 0.9,
          namespaces: [{ prefix: 'world:', keysCount: 4, sensitive: false }],
          sampleKeys: [],
          cachedAt: new Date().toISOString(),
        }),
        unlinkCachePrefix: jest.fn().mockResolvedValue(2),
      })
      .overrideProvider(KafkaService)
      .useValue({
        describeCluster: jest.fn().mockResolvedValue(1),
        inspectAdminSummary: jest.fn().mockResolvedValue({
          available: true,
          topics: [
            {
              topic: 'covenant.world.events.v1',
              partitionsCount: 2,
              highWatermarkTotal: 5,
            },
          ],
          consumerGroups: [{ groupId: 'covenant-world-ticker', totalLag: 0 }],
          dlqTopic: 'covenant.dlq.v1',
          dlqEstimatedCount: 0,
          checkedAt: new Date().toISOString(),
        }),
      })
      .overrideProvider(InfraProbesService)
      .useValue({
        checkAll: jest.fn().mockResolvedValue(healthyChecks),
      })
      .compile();

    app = moduleRef.createNestApplication();
    configureApiApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('blocks anonymous, PLAYER, MODERATOR and ADMIN without MFA, and allows ADMIN with MFA', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/admin/overview')
      .expect(401);

    const sessions = app.get(SessionService);
    const player = await sessions.createSession({
      accountId: '550e8400-e29b-41d4-a716-446655440011',
      username: 'Player_One',
      role: 'PLAYER',
      familyId: '550e8400-e29b-41d4-a716-446655440021',
      state: 'AUTHENTICATED',
      mfaMethods: [],
    });
    const moderator = await sessions.createSession({
      accountId: '550e8400-e29b-41d4-a716-446655440012',
      username: 'Mod_One',
      role: 'MODERATOR',
      familyId: '550e8400-e29b-41d4-a716-446655440022',
      state: 'AUTHENTICATED',
      mfaMethods: [],
    });
    const admin = await sessions.createSession({
      accountId: ADMIN_ID,
      username: 'Warden_Admin',
      role: 'ADMIN',
      familyId: '550e8400-e29b-41d4-a716-446655440023',
      state: 'AUTHENTICATED',
      mfaMethods: ['totp'],
    });

    await request(app.getHttpServer())
      .get('/api/v1/admin/overview')
      .set('Cookie', `covenant_session=${player.rawSid}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/admin/overview')
      .set('Cookie', `covenant_session=${moderator.rawSid}`)
      .expect(403);

    adminMfaEnabled = false;
    await request(app.getHttpServer())
      .get('/api/v1/admin/overview')
      .set('Cookie', `covenant_session=${admin.rawSid}`)
      .expect(403);

    adminMfaEnabled = true;
    const overviewRes = await request(app.getHttpServer())
      .get('/api/v1/admin/overview')
      .set('Cookie', `covenant_session=${admin.rawSid}`)
      .expect(200);
    const overview = AdminOverviewResponseSchema.parse(overviewRes.body);
    expect(overview.accounts.total).toBe(3);

    const usersRes = await request(app.getHttpServer())
      .get('/api/v1/admin/users?limit=10&offset=0')
      .set('Cookie', `covenant_session=${admin.rawSid}`)
      .expect(200);
    const users = AdminUsersResponseSchema.parse(usersRes.body);
    expect(users.items[0]?.maskedEmail).toBe('wa***@covenant.dev');
    expect(
      (usersRes.body as { items: Array<Record<string, unknown>> }).items[0]
        ?.passwordHash,
    ).toBeUndefined();

    await request(app.getHttpServer())
      .post(`/api/v1/admin/database/outbox/${OUTBOX_FAILED_ID}/retry`)
      .set('Origin', ORIGIN)
      .set('Cookie', `covenant_session=${admin.rawSid}`)
      .expect(201);

    await request(app.getHttpServer())
      .delete('/api/v1/admin/redis/cache')
      .set('Origin', ORIGIN)
      .set('Cookie', `covenant_session=${admin.rawSid}`)
      .send({ confirm: true, prefix: 'sess:' })
      .expect(400);

    const purgeRes = await request(app.getHttpServer())
      .delete('/api/v1/admin/redis/cache')
      .set('Origin', ORIGIN)
      .set('Cookie', `covenant_session=${admin.rawSid}`)
      .send({ confirm: true, prefix: 'world:presence:' })
      .expect(200);
    const purge = AdminRedisPurgeResponseSchema.parse(purgeRes.body);
    expect(purge.unlinkedCount).toBe(2);
    expect(auditCreate).toHaveBeenCalled();
  });
});
