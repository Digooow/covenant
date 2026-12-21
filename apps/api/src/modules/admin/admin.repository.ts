import { Injectable, Optional } from '@nestjs/common';
import {
  type AdminDatabaseQuery,
  type AdminOutboxRetryResponse,
  type AdminUsersQuery,
  type AdminUsersResponse,
} from '@covenant/shared';
import type { Prisma } from '@prisma/client';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { PrismaService } from '../../infra/prisma.service';
import {
  ADMIN_AUDIT_SELECT,
  ADMIN_OUTBOX_SELECT,
  ADMIN_USER_SELECT,
  toAdminAuditItem,
  toAdminOutboxItem,
  toAdminUserItem,
  toDailySignup,
} from './admin.mapper';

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

interface OverviewCountRow {
  readonly total: bigint;
  readonly verified: bigint;
  readonly mfa: bigint;
  readonly privileged: bigint;
  readonly new24h: bigint;
  readonly new7d: bigint;
  readonly new30d: bigint;
  readonly characters: bigint;
  readonly books: bigint;
  readonly devkit_threads: bigint;
  readonly pending: bigint;
  readonly published: bigint;
  readonly failed: bigint;
}

function toOverviewCounts(
  row: OverviewCountRow | undefined,
): Omit<AdminOverviewStats, 'dailySignups'> {
  const n = (value: bigint | undefined) => Number(value ?? 0);
  return {
    accountsTotal: n(row?.total),
    accountsVerified: n(row?.verified),
    accountsMfa: n(row?.mfa),
    accountsPrivileged: n(row?.privileged),
    new24h: n(row?.new24h),
    new7d: n(row?.new7d),
    new30d: n(row?.new30d),
    charactersTotal: n(row?.characters),
    booksTotal: n(row?.books),
    devkitThreadsTotal: n(row?.devkit_threads),
    outboxPending: n(row?.pending),
    outboxPublished: n(row?.published),
    outboxFailed: n(row?.failed),
  };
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

  /**
   * Todas as contagens do painel saem de uma única consulta (COUNT ... FILTER),
   * em vez de 13 COUNTs em paralelo disputando o pool de conexões do Neon.
   */
  async getOverviewStats(): Promise<AdminOverviewStats> {
    const now = Date.now();
    const dayAgo = new Date(now - 86_400_000);
    const weekAgo = new Date(now - 7 * 86_400_000);
    const monthAgo = new Date(now - 30 * 86_400_000);

    const [rows, dailySignups] = await Promise.all([
      this.prisma.$queryRaw<OverviewCountRow[]>`
        SELECT
          a.total, a.verified, a.mfa, a.privileged, a.new24h, a.new7d, a.new30d,
          (SELECT COUNT(*) FROM "Character")::bigint AS characters,
          (SELECT COUNT(*) FROM "Book")::bigint AS books,
          (SELECT COUNT(*) FROM "DevkitAgentThread")::bigint AS devkit_threads,
          o.pending, o.published, o.failed
        FROM (
          SELECT
            COUNT(*)::bigint AS total,
            COUNT(*) FILTER (WHERE "emailVerifiedAt" IS NOT NULL)::bigint AS verified,
            COUNT(*) FILTER (WHERE "mfaEnabled")::bigint AS mfa,
            COUNT(*) FILTER (WHERE "role" <> 'PLAYER')::bigint AS privileged,
            COUNT(*) FILTER (WHERE "createdAt" >= ${dayAgo})::bigint AS new24h,
            COUNT(*) FILTER (WHERE "createdAt" >= ${weekAgo})::bigint AS new7d,
            COUNT(*) FILTER (WHERE "createdAt" >= ${monthAgo})::bigint AS new30d
          FROM "Account"
        ) a
        CROSS JOIN (
          SELECT
            COUNT(*) FILTER (WHERE "status" = 'PENDING')::bigint AS pending,
            COUNT(*) FILTER (WHERE "status" = 'PUBLISHED')::bigint AS published,
            COUNT(*) FILTER (WHERE "status" = 'FAILED')::bigint AS failed
          FROM "OutboxEvent"
        ) o
      `,
      this.fetchDailySignups(),
    ]);

    return { ...toOverviewCounts(rows[0]), dailySignups };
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
      items: rows.map((row) => toAdminUserItem(row)),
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
      outboxItems: outboxRows.map((row) => toAdminOutboxItem(row)),
      outboxTotal,
      auditLogs: auditRows.map((row) => toAdminAuditItem(row)),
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
      // Zera as tentativas: com retryCount no máximo, a linha esgotava de novo
      // na primeira falha e o retry manual valia uma tentativa só.
      data: {
        status: 'PENDING',
        processedAt: null,
        retryCount: 0,
        nextRetryAt: null,
        lastError: null,
      },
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
      ['CharacterSkill', () => this.prisma.characterSkill.count()],
      ['InventoryItem', () => this.prisma.inventoryItem.count()],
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
      return rows.map((row) => toDailySignup(row));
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
