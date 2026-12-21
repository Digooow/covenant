import type { AdminDatabaseQuery, AdminUsersQuery } from '@covenant/shared';
import {
  createDeepPrismaMock,
  type DeepPrismaMock,
} from '../../testing/prisma-mock.helper';
import { AdminRepository } from './admin.repository';

const CREATED_AT = new Date('2026-12-01T10:00:00.000Z');

const USER_ROW = {
  id: '6f1c1f3a-7a0e-4a52-9a3e-0b8b2b8f4d11',
  username: 'mara',
  email: 'mara@example.com',
  role: 'ADMIN',
  emailVerifiedAt: CREATED_AT,
  mfaEnabled: true,
  createdAt: CREATED_AT,
  _count: { passkeys: 2, oauthAccounts: 1, characters: 3 },
};

const OUTBOX_ROW = {
  id: 'f0b5d7a2-1c3e-4f6a-8b9c-0d1e2f3a4b5c',
  aggregateType: 'Account',
  aggregateId: 'acc-1',
  eventType: 'account.created',
  status: 'FAILED',
  retryCount: 5,
  lastError: 'timeout',
  createdAt: CREATED_AT,
  processedAt: null,
};

const AUDIT_ROW = {
  id: 'audit-1',
  actorAccountId: 'acc-1',
  actorRole: 'ADMIN',
  action: 'admin.users.list',
  resource: 'Account',
  outcome: 'SUCCESS',
  traceId: 'trace-1',
  createdAt: CREATED_AT,
};

function usersQuery(overrides?: Partial<AdminUsersQuery>): AdminUsersQuery {
  return { limit: 25, offset: 0, verified: 'all', ...overrides };
}

function databaseQuery(
  overrides?: Partial<AdminDatabaseQuery>,
): AdminDatabaseQuery {
  return {
    outboxStatus: 'ALL',
    limit: 10,
    offset: 20,
    auditOffset: 0,
    ...overrides,
  };
}

function createRepository(): {
  readonly prisma: DeepPrismaMock;
  readonly repository: AdminRepository;
} {
  const prisma = createDeepPrismaMock();
  return {
    prisma,
    repository: new AdminRepository(prisma),
  };
}

describe('AdminRepository.findAdminSecurityStatus', () => {
  it('lê só o papel e o MFA da conta', async () => {
    const { prisma, repository } = createRepository();
    prisma.account.findUnique.mockResolvedValue({
      role: 'ADMIN',
      mfaEnabled: false,
    } as never);

    await expect(repository.findAdminSecurityStatus('acc-1')).resolves.toEqual({
      role: 'ADMIN',
      mfaEnabled: false,
    });
    expect(prisma.account.findUnique).toHaveBeenCalledWith({
      where: { id: 'acc-1' },
      select: { role: true, mfaEnabled: true },
    });
  });

  it('devolve null para uma conta que não existe', async () => {
    const { prisma, repository } = createRepository();
    prisma.account.findUnique.mockResolvedValue(null);

    await expect(repository.findAdminSecurityStatus('x')).resolves.toBeNull();
  });
});

describe('AdminRepository.listUsers', () => {
  it('pagina sem filtros, em ordem estável, e mascara o e-mail', async () => {
    const { prisma, repository } = createRepository();
    prisma.account.findMany.mockResolvedValue([USER_ROW] as never);
    prisma.account.count.mockResolvedValue(41);

    const response = await repository.listUsers(usersQuery({ offset: 25 }));

    expect(response).toEqual({
      items: [
        {
          id: USER_ROW.id,
          username: 'mara',
          maskedEmail: 'ma***@example.com',
          role: 'ADMIN',
          emailVerified: true,
          mfaEnabled: true,
          passkeysCount: 2,
          oauthCount: 1,
          charactersCount: 3,
          createdAt: '2026-12-01T10:00:00.000Z',
        },
      ],
      total: 41,
      limit: 25,
      offset: 25,
    });
    expect(prisma.account.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {},
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: 25,
        skip: 25,
      }),
    );
    expect(prisma.account.count).toHaveBeenCalledWith({ where: {} });
  });

  it('combina papel, verificados e busca por nome no mesmo filtro', async () => {
    const { prisma, repository } = createRepository();
    prisma.account.findMany.mockResolvedValue([]);
    prisma.account.count.mockResolvedValue(0);

    await repository.listUsers(
      usersQuery({ role: 'MODERATOR', verified: 'true', q: 'mar' }),
    );

    const expectedWhere = {
      role: 'MODERATOR',
      emailVerifiedAt: { not: null },
      username: { contains: 'mar', mode: 'insensitive' },
    };
    expect(prisma.account.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expectedWhere }),
    );
    expect(prisma.account.count).toHaveBeenCalledWith({
      where: expectedWhere,
    });
  });

  it('filtra não verificados e ignora o papel VISITOR, que não existe no banco', async () => {
    const { prisma, repository } = createRepository();
    prisma.account.findMany.mockResolvedValue([]);
    prisma.account.count.mockResolvedValue(0);

    await repository.listUsers(
      usersQuery({ role: 'VISITOR', verified: 'false' }),
    );

    expect(prisma.account.count).toHaveBeenCalledWith({
      where: { emailVerifiedAt: null },
    });
  });
});

describe('AdminRepository.getDatabaseSummary', () => {
  function mockAllTableCounts(prisma: DeepPrismaMock, rows: number): void {
    for (const delegate of [
      prisma.account,
      prisma.refreshToken,
      prisma.mfaBackupCode,
      prisma.accountOAuthAccount,
      prisma.accountPasskey,
      prisma.auditLog,
      prisma.character,
      prisma.characterAttribute,
      prisma.characterSkill,
      prisma.inventoryItem,
      prisma.book,
      prisma.devkitAgentThread,
      prisma.devkitKnowledgeChunk,
    ]) {
      delegate.count.mockResolvedValue(rows);
    }
  }

  it('conta as 14 tabelas via pg_class.reltuples e lista outbox e auditoria com paginações independentes', async () => {
    const { prisma, repository } = createRepository();
    prisma.$queryRaw.mockResolvedValue([
      { table_name: 'Account', reltuples: 4 },
      { table_name: 'RefreshToken', reltuples: 4 },
      { table_name: 'MfaBackupCode', reltuples: 4 },
      { table_name: 'AccountOAuthAccount', reltuples: 4 },
      { table_name: 'AccountPasskey', reltuples: 4 },
      { table_name: 'OutboxEvent', reltuples: 9 },
      { table_name: 'AuditLog', reltuples: 4 },
      { table_name: 'Character', reltuples: 4 },
      { table_name: 'CharacterAttribute', reltuples: 4 },
      { table_name: 'CharacterSkill', reltuples: 4 },
      { table_name: 'InventoryItem', reltuples: 4 },
      { table_name: 'Book', reltuples: 4 },
      { table_name: 'DevkitAgentThread', reltuples: 4 },
      { table_name: 'DevkitKnowledgeChunk', reltuples: 4 },
    ] as never);
    prisma.outboxEvent.count.mockResolvedValue(9);
    prisma.outboxEvent.findMany.mockResolvedValue([OUTBOX_ROW] as never);
    prisma.auditLog.count.mockResolvedValue(15);
    prisma.auditLog.findMany.mockResolvedValue([AUDIT_ROW] as never);

    const summary = await repository.getDatabaseSummary(
      databaseQuery({ auditOffset: 10 }),
    );

    expect(summary.tables.map((entry) => entry.table)).toEqual([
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
    ]);
    expect(summary.tables.find((t) => t.table === 'OutboxEvent')?.rows).toBe(9);
    expect(summary.tables.find((t) => t.table === 'Book')?.rows).toBe(4);
    expect(prisma.book.count).not.toHaveBeenCalled();
    expect(summary.outboxItems).toEqual([
      {
        ...OUTBOX_ROW,
        createdAt: '2026-12-01T10:00:00.000Z',
        processedAt: null,
      },
    ]);
    expect(summary.outboxTotal).toBe(9);
    expect(summary.auditLogs).toEqual([
      { ...AUDIT_ROW, createdAt: '2026-12-01T10:00:00.000Z' },
    ]);
    expect(summary).toMatchObject({
      limit: 10,
      offset: 20,
      auditTotal: 15,
      auditOffset: 10,
    });
  });

  it('com status ALL não filtra a outbox, pagina pelo offset pedido e recorre a count() quando reltuples < 0', async () => {
    const { prisma, repository } = createRepository();
    prisma.$queryRaw.mockResolvedValue([
      { table_name: 'Book', reltuples: -1 },
    ] as never);
    mockAllTableCounts(prisma, 0);
    prisma.outboxEvent.count.mockResolvedValue(0);
    prisma.outboxEvent.findMany.mockResolvedValue([]);
    prisma.auditLog.findMany.mockResolvedValue([]);

    await repository.getDatabaseSummary(databaseQuery());

    expect(prisma.book.count).toHaveBeenCalled();
    expect(prisma.outboxEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {}, take: 10, skip: 20 }),
    );
    expect(prisma.outboxEvent.count).toHaveBeenCalledWith({ where: {} });
  });

  it('filtra a outbox pelo status e pagina a auditoria com auditOffset independente', async () => {
    const { prisma, repository } = createRepository();
    prisma.$queryRaw.mockResolvedValue([] as never);
    mockAllTableCounts(prisma, 0);
    prisma.outboxEvent.count.mockResolvedValue(0);
    prisma.outboxEvent.findMany.mockResolvedValue([]);
    prisma.auditLog.count.mockResolvedValue(30);
    prisma.auditLog.findMany.mockResolvedValue([]);

    await repository.getDatabaseSummary(
      databaseQuery({ outboxStatus: 'FAILED', auditOffset: 10 }),
    );

    expect(prisma.outboxEvent.count).toHaveBeenCalledWith({
      where: { status: 'FAILED' },
    });
    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: 10,
        skip: 10,
      }),
    );
  });
});

describe('AdminRepository.retryFailedOutboxEvent — quando não aplica', () => {
  it('responde not_found para um evento que não existe', async () => {
    const { prisma, repository } = createRepository();
    prisma.outboxEvent.updateMany.mockResolvedValue({ count: 0 });
    prisma.outboxEvent.findUnique.mockResolvedValue(null);

    await expect(repository.retryFailedOutboxEvent('evt-x')).resolves.toEqual({
      status: 'not_found',
    });
  });

  it('responde invalid_state com o status atual quando o evento não está FAILED', async () => {
    const { prisma, repository } = createRepository();
    prisma.outboxEvent.updateMany.mockResolvedValue({ count: 0 });
    prisma.outboxEvent.findUnique.mockResolvedValue({
      status: 'PUBLISHED',
    } as never);

    await expect(repository.retryFailedOutboxEvent('evt-1')).resolves.toEqual({
      status: 'invalid_state',
      currentStatus: 'PUBLISHED',
    });
    expect(prisma.outboxEvent.findUnique).toHaveBeenCalledWith({
      where: { id: 'evt-1' },
      select: { status: true },
    });
  });
});
