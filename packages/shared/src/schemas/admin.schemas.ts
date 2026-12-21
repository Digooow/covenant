import * as z from 'zod';
import { ReadinessResponseSchema, TelemetrySnapshotSchema } from './health.schemas';
import { AccountRoleSchema } from './rbac.schemas';

export const ADMIN_MAX_PAGE_LIMIT = 50;
export const ADMIN_DEFAULT_PAGE_LIMIT = 20;

export const ADMIN_REDIS_ALLOWED_PREFIXES = [
  'sess:',
  'account_sessions:',
  'rl:',
  'otp:',
  'idemp:',
  'world:',
  'ai:devkit:',
] as const;

export const ADMIN_REDIS_PURGEABLE_PREFIXES = ['world:presence:', 'world:last-position:'] as const;

export type AdminRedisPurgeablePrefix = (typeof ADMIN_REDIS_PURGEABLE_PREFIXES)[number];

export const ADMIN_MAX_OFFSET = 10_000;

export const AdminUsersQuerySchema = z
  .object({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(ADMIN_MAX_PAGE_LIMIT)
      .default(ADMIN_DEFAULT_PAGE_LIMIT),
    offset: z.coerce.number().int().min(0).max(ADMIN_MAX_OFFSET).default(0),
    q: z.string().trim().max(64).optional(),
    role: AccountRoleSchema.optional(),
    verified: z.enum(['all', 'true', 'false']).default('all'),
  })
  .strict();

export type AdminUsersQuery = z.infer<typeof AdminUsersQuerySchema>;

export const AdminUserRowSchema = z.object({
  id: z.uuid(),
  username: z.string().min(1),
  maskedEmail: z.string().min(3),
  role: AccountRoleSchema,
  emailVerified: z.boolean(),
  mfaEnabled: z.boolean(),
  passkeysCount: z.number().int().nonnegative(),
  oauthCount: z.number().int().nonnegative(),
  charactersCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
});

export type AdminUserRow = z.infer<typeof AdminUserRowSchema>;

export const AdminUsersResponseSchema = z.object({
  items: z.array(AdminUserRowSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});

export type AdminUsersResponse = z.infer<typeof AdminUsersResponseSchema>;

export const AdminOutboxStatusFilterSchema = z.enum(['ALL', 'PENDING', 'PUBLISHED', 'FAILED']);
export type AdminOutboxStatusFilter = z.infer<typeof AdminOutboxStatusFilterSchema>;

export const AdminDatabaseQuerySchema = z
  .object({
    outboxStatus: AdminOutboxStatusFilterSchema.default('ALL'),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(ADMIN_MAX_PAGE_LIMIT)
      .default(ADMIN_DEFAULT_PAGE_LIMIT),
    offset: z.coerce.number().int().min(0).max(ADMIN_MAX_OFFSET).default(0),
    auditOffset: z.coerce.number().int().min(0).max(ADMIN_MAX_OFFSET).default(0),
  })
  .strict();

export type AdminDatabaseQuery = z.infer<typeof AdminDatabaseQuerySchema>;

export const AdminDatabaseTableCountSchema = z.object({
  table: z.string().min(1),
  rows: z.number().int().nonnegative(),
});

export const AdminOutboxItemSchema = z.object({
  id: z.uuid(),
  aggregateType: z.string().min(1),
  aggregateId: z.string().min(1),
  eventType: z.string().min(1),
  status: z.enum(['PENDING', 'PUBLISHED', 'FAILED']),
  retryCount: z.number().int().nonnegative(),
  lastError: z.string().nullable(),
  createdAt: z.iso.datetime(),
  processedAt: z.iso.datetime().nullable(),
});

export type AdminOutboxItem = z.infer<typeof AdminOutboxItemSchema>;

export const AdminAuditLogItemSchema = z.object({
  id: z.uuid(),
  actorAccountId: z.uuid().nullable(),
  actorRole: z.string().min(1),
  action: z.string().min(1),
  resource: z.string().min(1),
  outcome: z.string().min(1),
  traceId: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

export type AdminAuditLogItem = z.infer<typeof AdminAuditLogItemSchema>;

export const AdminDatabaseSummaryResponseSchema = z.object({
  tables: z.array(AdminDatabaseTableCountSchema),
  outboxItems: z.array(AdminOutboxItemSchema),
  outboxTotal: z.number().int().nonnegative(),
  auditLogs: z.array(AdminAuditLogItemSchema),
  auditTotal: z.number().int().nonnegative().default(0),
  auditOffset: z.number().int().nonnegative().default(0),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});

export type AdminDatabaseSummaryResponse = z.infer<typeof AdminDatabaseSummaryResponseSchema>;

export const AdminOutboxRetryResponseSchema = z.object({
  retried: z.literal(true),
  eventId: z.uuid(),
  status: z.literal('PENDING'),
});

export type AdminOutboxRetryResponse = z.infer<typeof AdminOutboxRetryResponseSchema>;

export const AdminRedisQuerySchema = z
  .object({
    prefix: z.enum(ADMIN_REDIS_ALLOWED_PREFIXES).default('world:'),
    limit: z.coerce.number().int().min(1).max(ADMIN_MAX_PAGE_LIMIT).default(25),
  })
  .strict();

export type AdminRedisQuery = z.infer<typeof AdminRedisQuerySchema>;

export const AdminRedisNamespaceCountSchema = z.object({
  prefix: z.string().min(1),
  keysCount: z.number().int().nonnegative(),
  sensitive: z.boolean(),
  truncated: z.boolean().optional(),
});

export const AdminRedisSampleKeySchema = z.object({
  key: z.string().min(1),
  ttlSec: z.number().int(),
});

export const AdminRedisSummaryResponseSchema = z.object({
  available: z.boolean(),
  usedMemoryHuman: z.string(),
  dbSize: z.number().int().nonnegative(),
  hitRatio: z.number().min(0).max(1),
  namespaces: z.array(AdminRedisNamespaceCountSchema),
  sampleKeys: z.array(AdminRedisSampleKeySchema),
  cachedAt: z.iso.datetime(),
});

export type AdminRedisSummaryResponse = z.infer<typeof AdminRedisSummaryResponseSchema>;

export const AdminRedisPurgeInputSchema = z
  .object({
    confirm: z.literal(true),
    prefix: z.enum(ADMIN_REDIS_PURGEABLE_PREFIXES),
  })
  .strict();

export type AdminRedisPurgeInput = z.infer<typeof AdminRedisPurgeInputSchema>;

export const AdminRedisPurgeResponseSchema = z.object({
  unlinkedCount: z.number().int().nonnegative(),
  prefix: z.string().min(1),
});

export type AdminRedisPurgeResponse = z.infer<typeof AdminRedisPurgeResponseSchema>;

export const AdminKafkaTopicSchema = z.object({
  topic: z.string().min(1),
  partitionsCount: z.number().int().nonnegative(),
  highWatermarkTotal: z.number().int().nonnegative(),
});

export const AdminKafkaGroupLagSchema = z.object({
  groupId: z.string().min(1),
  totalLag: z.number().int().nonnegative(),
});

export const AdminKafkaSummaryResponseSchema = z.object({
  available: z.boolean(),
  topics: z.array(AdminKafkaTopicSchema),
  consumerGroups: z.array(AdminKafkaGroupLagSchema),
  dlqTopic: z.string().min(1),
  dlqEstimatedCount: z.number().int().nonnegative(),
  checkedAt: z.iso.datetime(),
});

export type AdminKafkaSummaryResponse = z.infer<typeof AdminKafkaSummaryResponseSchema>;

export const AdminDailySignupSchema = z.object({
  day: z.string().min(1),
  count: z.number().int().nonnegative(),
});

export const AdminOverviewResponseSchema = z.object({
  accounts: z.object({
    total: z.number().int().nonnegative(),
    verified: z.number().int().nonnegative(),
    mfaEnabled: z.number().int().nonnegative(),
    privileged: z.number().int().nonnegative(),
    new24h: z.number().int().nonnegative(),
    new7d: z.number().int().nonnegative(),
    new30d: z.number().int().nonnegative(),
  }),
  charactersTotal: z.number().int().nonnegative(),
  booksTotal: z.number().int().nonnegative(),
  devkitThreadsTotal: z.number().int().nonnegative(),
  outbox: z.object({
    pending: z.number().int().nonnegative(),
    published: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
  }),
  redis: z.object({
    available: z.boolean(),
    usedMemoryHuman: z.string(),
    dbSize: z.number().int().nonnegative(),
  }),
  kafka: z.object({
    available: z.boolean(),
    topicsCount: z.number().int().nonnegative(),
    totalLag: z.number().int().nonnegative(),
  }),
  apiUptimeSec: z.number().nonnegative(),
  error5xxCount: z.number().int().nonnegative(),
  dailySignups: z.array(AdminDailySignupSchema),
});

export type AdminOverviewResponse = z.infer<typeof AdminOverviewResponseSchema>;

export const AdminTelemetryResponseSchema = z.object({
  snapshot: TelemetrySnapshotSchema,
  readiness: ReadinessResponseSchema.nullable(),
  probesAvailable: z.boolean(),
});

export type AdminTelemetryResponse = z.infer<typeof AdminTelemetryResponseSchema>;

export function maskEmailForAdmin(email: string): string {
  const trimmed = email.trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0) {
    return '***';
  }
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  const visibleLocal = local.length <= 2 ? local.charAt(0) : local.slice(0, 2);
  return `${visibleLocal}***@${domain}`;
}
