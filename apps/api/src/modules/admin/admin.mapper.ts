import {
  type AdminKafkaSummaryResponse,
  type AdminRedisSummaryResponse,
  type TelemetrySnapshot,
  maskEmailForAdmin,
} from '@covenant/shared';
import type { Prisma } from '@prisma/client';
import type { AdminOverviewStats } from './admin.repository';

export const ADMIN_USER_SELECT = {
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

export const ADMIN_OUTBOX_SELECT = {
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

export const ADMIN_AUDIT_SELECT = {
  id: true,
  actorAccountId: true,
  actorRole: true,
  action: true,
  resource: true,
  outcome: true,
  traceId: true,
  createdAt: true,
} as const satisfies Prisma.AuditLogSelect;

type AdminUserRow = Prisma.AccountGetPayload<{
  select: typeof ADMIN_USER_SELECT;
}>;
type AdminOutboxRow = Prisma.OutboxEventGetPayload<{
  select: typeof ADMIN_OUTBOX_SELECT;
}>;
type AdminAuditRow = Prisma.AuditLogGetPayload<{
  select: typeof ADMIN_AUDIT_SELECT;
}>;

export function toAdminUserItem(row: AdminUserRow) {
  return {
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
  };
}

export function toAdminOutboxItem(row: AdminOutboxRow) {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    processedAt: row.processedAt?.toISOString() ?? null,
  };
}

export function toAdminAuditItem(row: AdminAuditRow) {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export function toDailySignup(row: {
  readonly day: Date | string;
  readonly total: bigint;
}): { readonly day: string; readonly count: number } {
  const day =
    row.day instanceof Date
      ? row.day.toISOString().slice(0, 10)
      : String(row.day).slice(0, 10);
  return { day, count: Number(row.total) };
}

export interface OverviewCountRow {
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

export function toOverviewCounts(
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

export function buildAdminOverviewPayload(params: {
  readonly stats: AdminOverviewStats;
  readonly redisSummary: AdminRedisSummaryResponse;
  readonly kafkaSummary: AdminKafkaSummaryResponse;
  readonly snapshot: TelemetrySnapshot;
  readonly apiUptimeSec: number;
}) {
  const { stats, redisSummary, kafkaSummary, snapshot } = params;
  return {
    accounts: {
      total: stats.accountsTotal,
      verified: stats.accountsVerified,
      mfaEnabled: stats.accountsMfa,
      privileged: stats.accountsPrivileged,
      new24h: stats.new24h,
      new7d: stats.new7d,
      new30d: stats.new30d,
    },
    charactersTotal: stats.charactersTotal,
    booksTotal: stats.booksTotal,
    devkitThreadsTotal: stats.devkitThreadsTotal,
    outbox: {
      pending: stats.outboxPending,
      published: stats.outboxPublished,
      failed: stats.outboxFailed,
    },
    redis: {
      available: redisSummary.available,
      usedMemoryHuman: redisSummary.usedMemoryHuman,
      dbSize: redisSummary.dbSize,
    },
    kafka: {
      available: kafkaSummary.available,
      topicsCount: kafkaSummary.topics.length,
      totalLag: kafkaSummary.consumerGroups.reduce(
        (acc, group) => acc + group.totalLag,
        0,
      ),
    },
    apiUptimeSec: params.apiUptimeSec,
    error5xxCount: snapshot.http.error5xxCount,
    dailySignups: stats.dailySignups,
  };
}
