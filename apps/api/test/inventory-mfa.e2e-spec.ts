import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  CharacterInventoryResponseSchema,
  CharacterSkillsResponseSchema,
  SecurityOverviewResponseSchema,
  TotpSetupResponseSchema,
} from '@covenant/shared';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApiApp } from '../src/app.setup';
import { InfraProbesService } from '../src/infra/infra-probes.service';
import { KafkaService } from '../src/infra/kafka.service';
import { PrismaService } from '../src/infra/prisma.service';
import { RedisService } from '../src/infra/redis.service';
import { SessionService } from '../src/modules/auth/session.service';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440100';
const CHARACTER_ID = '550e8400-e29b-41d4-a716-446655440101';
const ORIGIN = 'http://localhost:4200';

describe('Inventory & MFA API (e2e)', () => {
  let app: INestApplication<App>;
  const sessionStore = new Map<string, string>();
  const stringStore = new Map<string, string>();
  const inventoryRows: Array<Record<string, unknown>> = [];
  let starterGrantedAt: Date | null = null;
  let inventoryVersion = 0;

  beforeAll(async () => {
    const txStub = {
      character: {
        updateMany: jest.fn(
          ({ data }: { data: { starterKitGrantedAt: Date } }) => {
            if (starterGrantedAt) return Promise.resolve({ count: 0 });
            starterGrantedAt = data.starterKitGrantedAt;
            inventoryVersion += 1;
            return Promise.resolve({ count: 1 });
          },
        ),
        findUnique: jest.fn(() => Promise.resolve({ inventoryVersion })),
      },
      inventoryItem: {
        createMany: jest.fn(
          ({ data }: { data: Array<Record<string, unknown>> }) => {
            for (const row of data)
              inventoryRows.push({ id: randomUUID(), ...row });
            return Promise.resolve({ count: data.length });
          },
        ),
      },
    };

    const prismaStub = {
      $connect: jest.fn(),
      $disconnect: jest.fn(),
      $transaction: jest.fn((cb: (tx: typeof txStub) => unknown) =>
        Promise.resolve(cb(txStub)),
      ),
      account: {
        findUnique: jest.fn(({ where }: { where: { id: string } }) =>
          Promise.resolve(
            where.id === ACCOUNT_ID
              ? {
                  id: ACCOUNT_ID,
                  email: 'kael@covenant.local',
                  username: 'Kael',
                  mfaEnabled: false,
                  oauthAccounts: [],
                  passkeys: [],
                }
              : null,
          ),
        ),
      },
      character: {
        findFirst: jest.fn(
          ({ where }: { where: { id: string; accountId: string } }) =>
            Promise.resolve(
              where.id === CHARACTER_ID && where.accountId === ACCOUNT_ID
                ? {
                    id: CHARACTER_ID,
                    originKey: 'settler',
                    inventoryVersion,
                    starterKitGrantedAt: starterGrantedAt,
                  }
                : null,
            ),
        ),
      },
      inventoryItem: {
        findMany: jest.fn(() => Promise.resolve(inventoryRows)),
      },
      characterSkill: {
        findMany: jest.fn(() => Promise.resolve([])),
      },
    };

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prismaStub)
      .overrideProvider(RedisService)
      .useValue({
        ping: jest.fn().mockResolvedValue('PONG'),
        getString: jest.fn((k: string) =>
          Promise.resolve(stringStore.get(k) ?? sessionStore.get(k) ?? null),
        ),
        setStringEx: jest.fn((k: string, _ttl: number, v: string) => {
          stringStore.set(k, v);
          sessionStore.set(k, v);
          return Promise.resolve();
        }),
        getJson: jest.fn((k: string) => {
          const raw = sessionStore.get(k);
          return Promise.resolve(raw ? (JSON.parse(raw) as unknown) : null);
        }),
        setJsonEx: jest.fn((k: string, _ttl: number, v: unknown) => {
          sessionStore.set(k, JSON.stringify(v));
          return Promise.resolve();
        }),
        delKeys: jest.fn().mockResolvedValue(1),
        addToSetWithTtl: jest.fn().mockResolvedValue(undefined),
        removeSetMembers: jest.fn().mockResolvedValue(undefined),
        getSetMembers: jest.fn().mockResolvedValue([]),
        incrementThrottle: jest.fn().mockResolvedValue({
          totalHits: 1,
          timeToExpire: 60,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      })
      .overrideProvider(KafkaService)
      .useValue({ describeCluster: jest.fn().mockResolvedValue(1) })
      .overrideProvider(InfraProbesService)
      .useValue({ checkAll: jest.fn() })
      .compile();

    app = moduleRef.createNestApplication();
    configureApiApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves starter inventory, skills, security overview, and TOTP setup for an authenticated account', async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/characters/${CHARACTER_ID}/inventory`)
      .expect(401);

    const sessions = app.get(SessionService);
    const session = await sessions.createSession({
      accountId: ACCOUNT_ID,
      username: 'Kael',
      role: 'PLAYER',
      familyId: '550e8400-e29b-41d4-a716-446655440199',
      state: 'AUTHENTICATED',
      mfaMethods: [],
    });
    const cookie = `covenant_session=${session.rawSid}`;

    const invRes = await request(app.getHttpServer())
      .get(`/api/v1/characters/${CHARACTER_ID}/inventory`)
      .set('Cookie', cookie)
      .expect(200);
    const inventory = CharacterInventoryResponseSchema.parse(invRes.body);
    expect(inventory.items.length).toBeGreaterThan(0);

    const skillsRes = await request(app.getHttpServer())
      .get(`/api/v1/characters/${CHARACTER_ID}/skills`)
      .set('Cookie', cookie)
      .expect(200);
    const skills = CharacterSkillsResponseSchema.parse(skillsRes.body);
    expect(skills.characterId).toBe(CHARACTER_ID);

    const secRes = await request(app.getHttpServer())
      .get('/api/v1/auth/security/overview')
      .set('Cookie', cookie)
      .expect(200);
    const overview = SecurityOverviewResponseSchema.parse(secRes.body);
    expect(overview.mfaEnabled).toBe(false);

    const setupRes = await request(app.getHttpServer())
      .post('/api/v1/auth/mfa/totp/setup')
      .set('Origin', ORIGIN)
      .set('Cookie', cookie)
      .expect(201);
    const setup = TotpSetupResponseSchema.parse(setupRes.body);
    expect(setup.otpauthUri).toContain('otpauth://totp/');
  });
});
