import { randomUUID } from 'node:crypto';
import type http from 'node:http';
import type { BookDetail } from '@covenant/shared';

const NOW = () => new Date().toISOString();

type WriteJson = (
  res: http.ServerResponse,
  status: number,
  body: unknown,
  headers?: Record<string, string>,
) => void;

type RouteParams = {
  readonly req: http.IncomingMessage;
  readonly res: http.ServerResponse;
  readonly pathname: string;
  readonly searchParams: URLSearchParams;
  readonly books: Map<string, BookDetail>;
  readonly readRequestBody: (req: http.IncomingMessage) => Promise<string>;
  readonly writeJson: WriteJson;
};

const AUDIT_LOGS = Array.from({ length: 25 }, (_, i) => ({
  id: `550e8400-e29b-41d4-a716-${String(i + 1).padStart(12, '0')}`,
  actorAccountId: '550e8400-e29b-41d4-a716-446655440010',
  actorRole: 'ADMIN',
  action: `admin.audit.${i + 1}`,
  resource: 'Account',
  outcome: 'SUCCESS',
  traceId: null,
  createdAt: NOW(),
}));

const OUTBOX_ITEMS = Array.from({ length: 25 }, (_, i) => ({
  id: `660e8400-e29b-41d4-a716-${String(i + 1).padStart(12, '0')}`,
  aggregateType: 'Account',
  aggregateId: `acc-${i + 1}`,
  eventType: `account.outbox.${i + 1}`,
  status: 'PENDING' as const,
  retryCount: 0,
  lastError: null,
  createdAt: NOW(),
  processedAt: null,
}));

const TABLE_NAMES = [
  'Account',
  'RefreshToken',
  'MfaBackupCode',
  'AccountOAuthAccount',
  'AccountPasskey',
  'OutboxEvent',
  'AuditLog',
  'Character',
  'CharacterAttribute',
  'CharacterSkill',
  'InventoryItem',
  'Book',
  'DevkitAgentThread',
  'DevkitKnowledgeChunk',
];

function handleAdminRoute(params: RouteParams): boolean {
  const { req, res, pathname, searchParams, writeJson } = params;
  if (!pathname.startsWith('/api/v1/admin/')) {
    return false;
  }
  const cookie = req.headers.cookie ?? '';
  if (!cookie.includes('covenant_session=e2e-admin-1')) {
    writeJson(res, 403, { message: 'Forbidden' });
    return true;
  }
  if (pathname === '/api/v1/admin/overview') {
    writeJson(res, 200, {
      accounts: {
        total: 3,
        verified: 3,
        mfaEnabled: 1,
        privileged: 1,
        new24h: 1,
        new7d: 2,
        new30d: 3,
      },
      charactersTotal: 2,
      booksTotal: params.books.size,
      devkitThreadsTotal: 1,
      outbox: { pending: 0, published: 2, failed: 0 },
      redis: { available: true, usedMemoryHuman: '2M', dbSize: 10 },
      kafka: { available: true, topicsCount: 3, totalLag: 0 },
      apiUptimeSec: 42,
      error5xxCount: 0,
      dailySignups: [{ day: '2026-12-20', count: 1 }],
    });
    return true;
  }
  if (pathname === '/api/v1/admin/database/summary') {
    const limit = Number(searchParams.get('limit') ?? '20');
    const offset = Number(searchParams.get('offset') ?? '0');
    const auditOffset = Number(searchParams.get('auditOffset') ?? '0');
    writeJson(res, 200, {
      tables: TABLE_NAMES.map((table) => ({ table, rows: 1 })),
      outboxItems: OUTBOX_ITEMS.slice(offset, offset + limit),
      outboxTotal: OUTBOX_ITEMS.length,
      auditLogs: AUDIT_LOGS.slice(auditOffset, auditOffset + limit),
      auditTotal: AUDIT_LOGS.length,
      auditOffset,
      limit,
      offset,
    });
    return true;
  }
  if (pathname === '/api/v1/admin/users') {
    writeJson(res, 200, { items: [], total: 0, limit: 20, offset: 0 });
    return true;
  }
  writeJson(res, 404, { message: 'Not Found' });
  return true;
}

const MODERATION_SEED_ID = '990e8400-e29b-41d4-a716-446655440099';
const seededModerationMaps = new WeakSet<Map<string, BookDetail>>();

function buildBookDetail(
  bookId: string,
  title: string,
  content: string,
  overrides?: Partial<BookDetail>,
): BookDetail {
  const now = NOW();
  return {
    bookId,
    title,
    status: 'DRAFT',
    moderationStatus: 'NOT_SUBMITTED',
    moderationNote: null,
    reportCount: 0,
    excerpt: content.slice(0, 120),
    wordCount: content.trim().split(/\s+/).filter(Boolean).length,
    revision: 1,
    authorCharacterName: null,
    isOwner: true,
    signedAt: null,
    publishedAt: null,
    createdAt: now,
    updatedAt: now,
    content,
    contentSha256: 'a'.repeat(64),
    ...overrides,
  };
}

function ensureModerationSeed(books: Map<string, BookDetail>): void {
  if (seededModerationMaps.has(books)) {
    return;
  }
  seededModerationMaps.add(books);
  if (!books.has(MODERATION_SEED_ID)) {
    books.set(
      MODERATION_SEED_ID,
      buildBookDetail(
        MODERATION_SEED_ID,
        'Crônica da Muralha',
        'Relato extenso das sentinelas do norte aguardando aprovação da moderação.',
        {
          status: 'PUBLISHED',
          moderationStatus: 'PENDING_REVIEW',
          reportCount: 2,
          authorCharacterName: 'Lyra Norte',
          isOwner: false,
          signedAt: NOW(),
        },
      ),
    );
  }
}

const MODERATION_PATCH_MAP = {
  approve: { status: 'PUBLISHED', moderationStatus: 'APPROVED', reportCount: 0 },
  reject: { status: 'PUBLISHED', moderationStatus: 'REJECTED' },
  archive: { status: 'PUBLISHED', moderationStatus: 'ARCHIVED' },
  return_to_draft: { status: 'DRAFT', moderationStatus: 'NOT_SUBMITTED' },
} as const;

function isQueuedForModeration(book: BookDetail): boolean {
  if (book.status !== 'PUBLISHED') {
    return false;
  }
  return (
    book.moderationStatus === 'PENDING_REVIEW' ||
    (book.moderationStatus === 'APPROVED' && book.reportCount > 0)
  );
}

async function applyModerationDecision(params: RouteParams, bookId: string): Promise<void> {
  const { req, res, books, readRequestBody, writeJson } = params;
  const existing = books.get(bookId);
  if (!existing) {
    writeJson(res, 404, { message: 'Livro não encontrado.' });
    return;
  }
  if (existing.status !== 'PUBLISHED') {
    writeJson(res, 409, { message: 'Este livro não está elegível para essa ação.' });
    return;
  }
  const body = JSON.parse((await readRequestBody(req)) || '{}') as {
    action?: keyof typeof MODERATION_PATCH_MAP;
    note?: string;
  };
  const patch = body.action ? MODERATION_PATCH_MAP[body.action] : MODERATION_PATCH_MAP.approve;
  const updated: BookDetail = {
    ...existing,
    ...patch,
    moderationNote: body.note ?? null,
    updatedAt: NOW(),
  };
  books.set(existing.bookId, updated);
  writeJson(res, 200, updated);
}

async function handleBooksModerationRoute(params: RouteParams): Promise<boolean> {
  const { req, res, pathname, searchParams, books, writeJson } = params;
  if (!pathname.startsWith('/api/v1/books/moderation/')) {
    return false;
  }
  const cookie = req.headers.cookie ?? '';
  if (!cookie.includes('covenant_session=e2e-admin-1')) {
    writeJson(res, 403, { message: 'Forbidden' });
    return true;
  }
  if (req.method === 'GET' && pathname === '/api/v1/books/moderation/queue') {
    ensureModerationSeed(books);
    const limit = Number(searchParams.get('limit') ?? '12');
    const offset = Number(searchParams.get('offset') ?? '0');
    const queue = [...books.values()].filter((book) => isQueuedForModeration(book));
    writeJson(res, 200, {
      items: queue.slice(offset, offset + limit),
      total: queue.length,
      limit,
      offset,
    });
    return true;
  }
  const modMatch = /^\/api\/v1\/books\/moderation\/([^/]+)$/.exec(pathname);
  if (req.method === 'POST' && modMatch?.[1]) {
    await applyModerationDecision(params, modMatch[1]);
    return true;
  }
  return false;
}

async function createE2eBookDraft(params: RouteParams): Promise<void> {
  const { req, res, books, readRequestBody, writeJson } = params;
  const body = JSON.parse((await readRequestBody(req)) || '{}') as {
    title?: string;
    content?: string;
  };
  const bookId = randomUUID();
  const created = buildBookDetail(bookId, body.title ?? 'Crônica sem título', body.content ?? '');
  books.set(bookId, created);
  writeJson(res, 201, created);
}

async function handleBooksRoute(params: RouteParams): Promise<boolean> {
  const { req, res, pathname, books, writeJson } = params;
  if (!pathname.startsWith('/api/v1/books')) {
    return false;
  }
  if (await handleBooksModerationRoute(params)) {
    return true;
  }
  if (req.method === 'GET' && (pathname === '/api/v1/books' || pathname === '/api/v1/books/mine')) {
    const isMine = pathname.endsWith('/mine');
    const items = [...books.values()].filter((b) => isMine || b.status === 'PUBLISHED');
    writeJson(res, 200, { items, total: items.length, limit: 20, offset: 0 });
    return true;
  }
  if (req.method === 'POST' && pathname === '/api/v1/books') {
    await createE2eBookDraft(params);
    return true;
  }
  const idMatch = /^\/api\/v1\/books\/([^/]+)$/.exec(pathname);
  if (idMatch?.[1] && req.method === 'GET') {
    const found = books.get(idMatch[1]);
    writeJson(res, found ? 200 : 404, found ?? { message: 'Livro não encontrado.' });
    return true;
  }
  return false;
}

export async function handleE2eAdminAndBooksRoute(params: RouteParams): Promise<boolean> {
  if (handleAdminRoute(params)) {
    return true;
  }
  return handleBooksRoute(params);
}
