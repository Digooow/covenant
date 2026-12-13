import { Injectable, Optional } from '@nestjs/common';
import {
  type AdminDatabaseQuery,
  type AdminOutboxRetryResponse,
  type AdminUsersQuery,
  type AdminUsersResponse,
  maskEmailForAdmin,
} from '@covenant/shared';
import { Prisma } from '@prisma/client';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { PrismaService } from '../../infra/prisma.service';

const ADMIN_USER_SELECT = {
  id: true,
  username: true,
  email: true,
  role: true,
  emailVerifiedAt: true,
  mfaEnabled: true,
  createdAt: true,
  _count: {
    select: {
      passkeys: true,
      oauthAccounts: true,
      characters: true,
    },
  },
} as const satisfies Prisma.AccountSelect;

const ADMIN_OUTBOX_SELECT = {
  id: true,
  aggregateType: true,
  aggregateId: true,
  eventType: true,
  status: true,
  retryCount: true,
  lastError: true,
  createdAt: true,
  processedAt: true,
} as const satisfies Prisma.OutboxEventSelect;

const ADMIN_AUDIT_SELECT = {
  id: true,
  actorAccountId: true,
  actorRole: true,
  action: true,
  resource: true,
  outcome: true,
  traceId: true,
  createdAt: true,
} as const satisfies Prisma.AuditLogSelect;

export interface AdminOverviewStats {
  readonly accountsTotal: number;
  readonly accountsVerified: number;
  readonly accountsMfa: number;
  readonly accountsPrivileged: number;
  readonly new24h: number;
  readonly new7d: number;
  readonly new30d: number;
  readonly charactersTotal: number;
  readonly booksTotal: number;
  readonly devkitThreadsTotal: number;
  readonly outboxPending: number;
  readonly outboxPublished: number;
  readonly outboxFailed: number;
  readonly dailySignups: ReadonlyArray<{
    readonly day: string;
    readonly count: number;
  }>;
}

@Injectable()
export class AdminRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly logger?: StructuredLoggerService,
  ) {}

  findAdminSecurityStatus(
    accountId: string,
  ): Promise<{ readonly role: string; readonly mfaEnabled: boolean } | null> {
    return this.prisma.account.findUnique({
      where: { id: accountId },
      select: { role: true, mfaEnabled: true },
    });
  }

  async getOverviewStats(): Promise<AdminOverviewStats> {
    const now = Date.now();
    const dayAgo = new Date(now - 86_400_000);
    const weekAgo = new Date(now - 7 * 86_400_000);
    const monthAgo = new Date(now - 30 * 86_400_000);

    const [
      accountsTotal,
      accountsVerified,
      accountsMfa,
      accountsPrivileged,
      new24h,
      new7d,
      new30d,
      charactersTotal,
      booksTotal,
      devkitThreadsTotal,
      outboxPending,
      outboxPublished,
      outboxFailed,
      dailySignups,
    ] = await Promise.all([
      this.prisma.account.count(),
      this.prisma.account.count({ where: { emailVerifiedAt: { not: null } } }),
      this.prisma.account.count({ where: { mfaEnabled: true } }),
      this.prisma.account.count({ where: { role: { not: 'PLAYER' } } }),
      this.prisma.account.count({ where: { createdAt: { gte: dayAgo } } }),
      this.prisma.account.count({ where: { createdAt: { gte: weekAgo } } }),
      this.prisma.account.count({ where: { createdAt: { gte: monthAgo } } }),
      this.prisma.character.count(),
      this.prisma.book.count(),
      this.prisma.devkitAgentThread.count(),
      this.prisma.outboxEvent.count({ where: { status: 'PENDING' } }),
      this.prisma.outboxEvent.count({ where: { status: 'PUBLISHED' } }),
      this.prisma.outboxEvent.count({ where: { status: 'FAILED' } }),
      this.fetchDailySignups(),
    ]);

    return {
      accountsTotal,
      accountsVerified,
      accountsMfa,
      accountsPrivileged,
      new24h,
      new7d,
      new30d,
      charactersTotal,
      booksTotal,
      devkitThreadsTotal,
      outboxPending,
      outboxPublished,
      outboxFailed,
      dailySignups,
    };
  }

  async listUsers(query: AdminUsersQuery): Promise<AdminUsersResponse> {
    const roleFilter =
      query.role && query.role !== 'VISITOR' ? query.role : undefined;
    const where: Prisma.AccountWhereInput = {
      ...(roleFilter ? { role: roleFilter } : {}),
      ...(query.verified === 'true' ? { emailVerifiedAt: { not: null } } : {}),
      ...(query.verified === 'false' ? { emailVerifiedAt: null } : {}),
      ...(query.q
        ? { username: { contains: query.q, mode: 'insensitive' } }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.account.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: query.limit,
        skip: query.offset,
        select: ADMIN_USER_SELECT,
      }),
      this.prisma.account.count({ where }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        username: row.username,
        maskedEmail: maskEmailForAdmin(row.email),
        role: row.role,
        emailVerified: row.emailVerifiedAt !== null,
        mfaEnabled: row.mfaEnabled,
        passkeysCount: row._count.passkeys,
        oauthCount: row._count.oauthAccounts,
        charactersCount: row._count.characters,
        createdAt: row.createdAt.toISOString(),
      })),
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  async getDatabaseSummary(query: AdminDatabaseQuery) {
    const outboxWhere: Prisma.OutboxEventWhereInput =
      query.outboxStatus === 'ALL' ? {} : { status: query.outboxStatus };

    const [tables, outboxRows, outboxTotal, auditRows] = await Promise.all([
      this.countSchemaTables(),
      this.prisma.outboxEvent.findMany({
        where: outboxWhere,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: query.limit,
        skip: query.offset,
        select: ADMIN_OUTBOX_SELECT,
      }),
      this.prisma.outboxEvent.count({ where: outboxWhere }),
      this.prisma.auditLog.findMany({
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: query.limit,
        skip: 0,
        select: ADMIN_AUDIT_SELECT,
      }),
    ]);

    return {
      tables,
      outboxItems: outboxRows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
        processedAt: row.processedAt?.toISOString() ?? null,
      })),
      outboxTotal,
      auditLogs: auditRows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
      limit: query.limit,
      offset: query.offset,
    };
  }

  async retryFailedOutboxEvent(
    eventId: string,
  ): Promise<
    | { readonly status: 'not_found' }
    | { readonly status: 'invalid_state'; readonly currentStatus: string }
    | { readonly status: 'applied'; readonly payload: AdminOutboxRetryResponse }
  > {
    const claim = await this.prisma.outboxEvent.updateMany({
      where: { id: eventId, status: 'FAILED' },
      data: { status: 'PENDING', processedAt: null },
    });
    if (claim.count > 0) {
      return {
        status: 'applied',
        payload: { retried: true, eventId, status: 'PENDING' },
      };
    }

    const current = await this.prisma.outboxEvent.findUnique({
      where: { id: eventId },
      select: { status: true },
    });
    if (!current) {
      return { status: 'not_found' };
    }
    return { status: 'invalid_state', currentStatus: current.status };
  }

  private async countSchemaTables() {
    const tableCounters: ReadonlyArray<
      readonly [string, () => Promise<number>]
    > = [
      ['Account', () => this.prisma.account.count()],
      ['RefreshToken', () => this.prisma.refreshToken.count()],
      ['MfaBackupCode', () => this.prisma.mfaBackupCode.count()],
      ['AccountOAuthAccount', () => this.prisma.accountOAuthAccount.count()],
      ['AccountPasskey', () => this.prisma.accountPasskey.count()],
      ['OutboxEvent', () => this.prisma.outboxEvent.count()],
      ['AuditLog', () => this.prisma.auditLog.count()],
      ['Character', () => this.prisma.character.count()],
      ['CharacterAttribute', () => this.prisma.characterAttribute.count()],
      ['Book', () => this.prisma.book.count()],
      ['DevkitAgentThread', () => this.prisma.devkitAgentThread.count()],
      ['DevkitKnowledgeChunk', () => this.prisma.devkitKnowledgeChunk.count()],
    ];

    return Promise.all(
      tableCounters.map(async ([table, counter]) => ({
        table,
        rows: await counter(),
      })),
    );
  }

  private async fetchDailySignups() {
    try {
      const rows = await this.prisma.$queryRaw<
        Array<{ readonly day: Date; readonly total: bigint }>
      >`
        SELECT DATE_TRUNC('day', "createdAt")::date AS day, COUNT(*)::bigint AS total
        FROM "Account"
        WHERE "createdAt" >= NOW() - INTERVAL '14 days'
        GROUP BY 1
        ORDER BY 1 DESC
        LIMIT 14
      `;
      return rows.map((row) => ({
        day:
          row.day instanceof Date
            ? row.day.toISOString().slice(0, 10)
            : String(row.day).slice(0, 10),
        count: Number(row.total),
      }));
    } catch (error) {
      this.logger?.warn(
        {
          event: 'admin.daily_signups_fallback',
          reason: error instanceof Error ? error.name : 'unknown_error',
        },
        'AdminRepository',
      );
      return [];
    }
  }
}
