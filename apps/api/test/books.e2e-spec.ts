import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApiApp } from '../src/app.setup';
import { InfraProbesService } from '../src/infra/infra-probes.service';
import { KafkaService } from '../src/infra/kafka.service';
import { PrismaService } from '../src/infra/prisma.service';
import { RedisService } from '../src/infra/redis.service';
import { SessionService } from '../src/modules/auth/session.service';
import { BOOK_CONTENT_STORAGE_PORT } from '../src/modules/books/book-content.storage';
import { InMemoryBookContentStorage } from '../src/testing/book-fixtures.helper';

type BookRow = Record<string, unknown> & {
  id: string;
  authorAccountId: string | null;
  status: string;
  moderationStatus: string;
  moderationNote: string | null;
  reportCount: number;
  revision: number;
};

const AUTHOR_ID = '550e8400-e29b-41d4-a716-446655440101';
const READER_ID = '550e8400-e29b-41d4-a716-446655440102';
const MODERATOR_ID = '550e8400-e29b-41d4-a716-446655440103';
const AUTHOR_CHARACTER_ID = '660e8400-e29b-41d4-a716-446655440101';
const ORIGIN = 'http://localhost:4200';

function matchesWhere(row: BookRow, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (key === 'OR') {
      return (expected as Record<string, unknown>[]).some((clause) =>
        matchesWhere(row, clause),
      );
    }
    if (
      expected !== null &&
      typeof expected === 'object' &&
      'gt' in expected &&
      typeof expected.gt === 'number'
    ) {
      return typeof row[key] === 'number' && row[key] > expected.gt;
    }
    return row[key] === expected;
  });
}

function createInMemoryPrismaStub(books: Map<string, BookRow>) {
  const select = (where: Record<string, unknown>) =>
    [...books.values()].filter((row) => matchesWhere(row, where));
  const snapshot = (where: Record<string, unknown>) =>
    select(where).map((row) => ({ ...row }));

  const book = {
    findMany: jest.fn(
      (args: { where: Record<string, unknown>; take: number; skip: number }) =>
        Promise.resolve(
          snapshot(args.where).slice(args.skip, args.skip + args.take),
        ),
    ),
    count: jest.fn((args: { where: Record<string, unknown> }) =>
      Promise.resolve(select(args.where).length),
    ),
    findFirst: jest.fn((args: { where: Record<string, unknown> }) =>
      Promise.resolve(snapshot(args.where)[0] ?? null),
    ),
    findUnique: jest.fn((args: { where: { id: string } }) =>
      Promise.resolve(books.get(args.where.id) ?? null),
    ),
    findUniqueOrThrow: jest.fn((args: { where: { id: string } }) =>
      Promise.resolve(books.get(args.where.id)),
    ),
    create: jest.fn(
      (args: {
        data: Record<string, unknown> & { id: string; authorAccountId: string };
      }) => {
        const now = new Date();
        const row: BookRow = {
          authorCharacterName: null,
          signedAt: null,
          publishedAt: null,
          moderationNote: null,
          reportCount: 0,
          createdAt: now,
          updatedAt: now,
          ...args.data,
          id: args.data.id,
          authorAccountId: args.data.authorAccountId,
          status: 'DRAFT',
          moderationStatus: 'NOT_SUBMITTED',
          revision: 1,
        };
        books.set(row.id, row);
        return Promise.resolve(row);
      },
    ),
    updateMany: jest.fn(
      (args: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        const matched = select(args.where);
        for (const row of matched) {
          const { revision, reportCount, ...rest } = args.data;
          Object.assign(row, rest, { updatedAt: new Date() });
          if (revision) {
            row.revision += 1;
          }
          if (reportCount) {
            row.reportCount += 1;
          }
        }
        return Promise.resolve({ count: matched.length });
      },
    ),
    delete: jest.fn((args: { where: { id: string } }) => {
      books.delete(args.where.id);
      return Promise.resolve();
    }),
  };
  const character = {
    findFirst: jest.fn((args: { where: { id: string; accountId: string } }) =>
      Promise.resolve(
        args.where.id === AUTHOR_CHARACTER_ID &&
          args.where.accountId === AUTHOR_ID
          ? { id: AUTHOR_CHARACTER_ID, name: 'Lyra Norte' }
          : null,
      ),
    ),
  };
  const account = {
    findUnique: jest.fn(() => Promise.resolve({ username: 'kaelnorte' })),
  };
  const outboxEvent = {
    create: jest.fn(() => Promise.resolve({})),
  };
  const client = {
    book,
    character,
    account,
    outboxEvent,
    // Denúncia: uma por pessoa e livro, com o motivo no AuditLog.
    auditLog: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
    },
    $queryRaw: jest.fn(() => Promise.resolve([])),
  };
  return {
    ...client,
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    $transaction: jest.fn((arg: unknown) => {
      if (typeof arg === 'function') {
        return Promise.resolve((arg as (tx: typeof client) => unknown)(client));
      }
      return Promise.all(arg as Promise<unknown>[]);
    }),
  };
}

function createRedisStub(sessionStore: Map<string, string>) {
  return {
    ping: jest.fn().mockResolvedValue('PONG'),
    getString: jest.fn((key: string) =>
      Promise.resolve(sessionStore.get(key) ?? null),
    ),
    setStringEx: jest.fn((key: string, _ttl: number, value: string) => {
      sessionStore.set(key, value);
      return Promise.resolve();
    }),
    setStringNxEx: jest.fn().mockResolvedValue(true),
    delKeys: jest.fn().mockResolvedValue(1),
    consumeString: jest.fn().mockResolvedValue(null),
    consumeJson: jest.fn().mockResolvedValue(null),
    addToSetWithTtl: jest.fn().mockResolvedValue(undefined),
    getSetMembers: jest.fn().mockResolvedValue([]),
    removeSetMembers: jest.fn().mockResolvedValue(undefined),
    getJson: jest.fn((key: string) => {
      const raw = sessionStore.get(key);
      return Promise.resolve(raw ? (JSON.parse(raw) as unknown) : null);
    }),
    setJsonEx: jest.fn((key: string, _ttl: number, value: unknown) => {
      sessionStore.set(key, JSON.stringify(value));
      return Promise.resolve();
    }),
    acquireIdempotencyLock: jest.fn().mockResolvedValue(true),
    markIdempotencyDone: jest.fn().mockResolvedValue(undefined),
    incrementThrottle: jest.fn().mockResolvedValue({
      totalHits: 1,
      timeToExpire: 60,
      isBlocked: false,
      timeToBlockExpire: 0,
    }),
    onModuleDestroy: jest.fn(),
  };
}

describe('Books API (e2e)', () => {
  let app: INestApplication<App>;
  let authorCookie: string;
  let readerCookie: string;
  let moderatorCookie: string;
  const storage = new InMemoryBookContentStorage();
  const books = new Map<string, BookRow>();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(createInMemoryPrismaStub(books))
      .overrideProvider(RedisService)
      .useValue(createRedisStub(new Map()))
      .overrideProvider(KafkaService)
      .useValue({
        onModuleInit: jest.fn(),
        onModuleDestroy: jest.fn(),
        describeCluster: jest.fn().mockResolvedValue(1),
        publish: jest.fn(),
        publishDlq: jest.fn(),
      })
      .overrideProvider(InfraProbesService)
      .useValue({ checkAll: jest.fn(), onModuleDestroy: jest.fn() })
      .overrideProvider(BOOK_CONTENT_STORAGE_PORT)
      .useValue(storage)
      .compile();

    app = moduleRef.createNestApplication({ bodyParser: false });
    configureApiApp(app);
    await app.init();

    const sessions = app.get(SessionService);
    const author = await sessions.createSession({
      accountId: AUTHOR_ID,
      username: 'Cronista',
      familyId: '550e8400-e29b-41d4-a716-446655440201',
      state: 'AUTHENTICATED',
      mfaMethods: [],
    });
    const reader = await sessions.createSession({
      accountId: READER_ID,
      username: 'Leitora',
      familyId: '550e8400-e29b-41d4-a716-446655440202',
      state: 'AUTHENTICATED',
      mfaMethods: [],
    });
    const moderator = await sessions.createSession({
      accountId: MODERATOR_ID,
      username: 'Moderadora',
      role: 'MODERATOR',
      familyId: '550e8400-e29b-41d4-a716-446655440203',
      state: 'AUTHENTICATED',
      mfaMethods: [],
    });
    authorCookie = `covenant_session=${author.rawSid}`;
    readerCookie = `covenant_session=${reader.rawSid}`;
    moderatorCookie = `covenant_session=${moderator.rawSid}`;
  });

  afterAll(async () => {
    await app.close();
  });

  const as = (cookie: string) => ({
    get: (url: string) =>
      request(app.getHttpServer()).get(url).set('Cookie', cookie),
    post: (url: string) =>
      request(app.getHttpServer())
        .post(url)
        .set('Origin', ORIGIN)
        .set('Cookie', cookie),
    put: (url: string) =>
      request(app.getHttpServer())
        .put(url)
        .set('Origin', ORIGIN)
        .set('Cookie', cookie),
  });

  it('requires an authenticated session', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/books');
    expect(response.status).toBe(401);
  });

  it('runs the draft -> sign -> publish lifecycle with privacy until publication', async () => {
    await as(authorCookie)
      .post('/api/v1/books')
      .send({ title: 'x', content: 'curto' })
      .expect(400);

    const created = await as(authorCookie)
      .post('/api/v1/books')
      .send({
        title: 'Crônica do Vale',
        content: 'Era uma vez um vale silencioso.',
      })
      .expect(201);
    const bookId = (created.body as { bookId: string }).bookId;
    expect(storage.objects.size).toBe(1);

    await as(readerCookie).get(`/api/v1/books/${bookId}`).expect(404);

    const updated = await as(authorCookie)
      .put(`/api/v1/books/${bookId}`)
      .send({
        title: 'Crônica do Vale',
        content: 'Era uma vez um vale silencioso e antigo.',
        expectedRevision: 1,
      })
      .expect(200);
    expect(updated.body).toMatchObject({ revision: 2, wordCount: 8 });
    expect(storage.objects.size).toBe(1);

    await as(authorCookie)
      .put(`/api/v1/books/${bookId}`)
      .send({
        title: 'Crônica do Vale',
        content: 'Versão atrasada de outra aba aberta.',
        expectedRevision: 1,
      })
      .expect(409);

    await as(authorCookie).post(`/api/v1/books/${bookId}/publish`).expect(409);
    await as(readerCookie)
      .post(`/api/v1/books/${bookId}/sign`)
      .send({ characterId: AUTHOR_CHARACTER_ID })
      .expect(404);

    const signed = await as(authorCookie)
      .post(`/api/v1/books/${bookId}/sign`)
      .send({ characterId: AUTHOR_CHARACTER_ID })
      .expect(200);
    expect(signed.body).toMatchObject({
      status: 'SIGNED',
      authorCharacterName: 'Lyra Norte',
    });

    const submitted = await as(authorCookie)
      .post(`/api/v1/books/${bookId}/publish`)
      .expect(200);
    expect(submitted.body).toMatchObject({
      status: 'PUBLISHED',
      moderationStatus: 'PENDING_REVIEW',
    });

    // Não aparece na biblioteca nem para outros leitores antes da aprovação da moderação.
    await as(readerCookie)
      .get('/api/v1/books')
      .expect(200)
      .expect((res) => {
        expect(res.body).toMatchObject({ total: 0 });
      });
    await as(readerCookie).get(`/api/v1/books/${bookId}`).expect(404);
    await as(readerCookie).get('/api/v1/books/moderation/queue').expect(403);

    const queue = await as(moderatorCookie)
      .get('/api/v1/books/moderation/queue')
      .expect(200);
    expect(queue.body).toMatchObject({ total: 1 });

    await as(moderatorCookie)
      .post(`/api/v1/books/moderation/${bookId}`)
      .send({ action: 'approve', note: 'Conteúdo adequado.' })
      .expect(200)
      .expect((res) => {
        expect(res.body).toMatchObject({ moderationStatus: 'APPROVED' });
      });

    const library = await as(readerCookie).get('/api/v1/books').expect(200);
    expect(library.body).toMatchObject({ total: 1, limit: 12, offset: 0 });

    const read = await as(readerCookie)
      .get(`/api/v1/books/${bookId}`)
      .expect(200);
    expect(read.body).toMatchObject({
      isOwner: false,
      moderationStatus: 'APPROVED',
      content: 'Era uma vez um vale silencioso e antigo.',
    });

    // Após publicado, o autor não pode editar nem excluir sem autorização da moderação.
    await as(authorCookie)
      .put(`/api/v1/books/${bookId}`)
      .send({
        title: 'Crônica do Vale',
        content: 'Tentativa de alteração após publicação.',
        expectedRevision: 2,
      })
      .expect(409);

    await as(readerCookie)
      .post(`/api/v1/books/${bookId}/report`)
      .send({ reason: 'Revisar possível conteúdo inapropriado.' })
      .expect(200);

    await as(authorCookie)
      .post('/api/v1/books')
      .send({
        title: 'Livro com script',
        content: 'Conteúdo malicioso <script>alert(1)</script> aqui.',
      })
      .expect(400);

    const shelf = await as(readerCookie).get('/api/v1/books/mine').expect(200);
    expect(shelf.body).toMatchObject({ total: 0 });
  });

  it('caps pagination at the DTO edge', async () => {
    const response = await as(readerCookie).get('/api/v1/books?limit=500');
    expect(response.status).toBe(400);
  });
});
