import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  ADMIN_REDIS_ALLOWED_PREFIXES,
  type AdminDatabaseQuery,
  type AdminDatabaseSummaryResponse,
  AdminDatabaseSummaryResponseSchema,
  type AdminKafkaSummaryResponse,
  AdminKafkaSummaryResponseSchema,
  type AdminOutboxRetryResponse,
  type AdminOverviewResponse,
  AdminOverviewResponseSchema,
  type AdminRedisPurgeInput,
  type AdminRedisPurgeResponse,
  type AdminRedisQuery,
  type AdminRedisSummaryResponse,
  AdminRedisSummaryResponseSchema,
  type AdminTelemetryResponse,
  AdminTelemetryResponseSchema,
  type AdminUsersQuery,
  type AdminUsersResponse,
  AdminUsersResponseSchema,
  KAFKA_TOPICS,
  type ReadinessResponse,
  ReadinessResponseSchema,
} from '@covenant/shared';
import type { AuthenticatedAccount } from '../../common/decorators/current-account.decorator';
import { AuditTrailService } from '../../common/telemetry/audit-trail.service';
import {
  TELEMETRY_METRICS_PORT,
  type TelemetryMetricsPort,
} from '../../common/telemetry/telemetry.port';
import { InfraProbesService } from '../../infra/infra-probes.service';
import { KafkaService } from '../../infra/kafka.service';
import { RedisService } from '../../infra/redis.service';
import { AdminRepository } from './admin.repository';

const REDIS_SUMMARY_CACHE_TTL_MS = 30_000;
const KAFKA_SUMMARY_TIMEOUT_MS = 3_000;

interface CachedRedisEntry {
  readonly expiresAt: number;
  readonly payload: AdminRedisSummaryResponse;
}

@Injectable()
export class AdminService {
  private readonly redisSummaryCache = new Map<string, CachedRedisEntry>();

  constructor(
    private readonly adminRepository: AdminRepository,
    private readonly redis: RedisService,
    private readonly kafka: KafkaService,
    private readonly probes: InfraProbesService,
    @Inject(TELEMETRY_METRICS_PORT)
    private readonly telemetry: TelemetryMetricsPort,
    @Optional() private readonly auditTrail?: AuditTrailService,
  ) {}

  async getOverview(): Promise<AdminOverviewResponse> {
    const [stats, redisSummary, kafkaSummary] = await Promise.all([
      this.adminRepository.getOverviewStats(),
      this.readRedisSummarySafe({ prefix: 'covenant:', limit: 1 }),
      this.readKafkaSummarySafe(),
    ]);
    const snapshot = this.telemetry.getSnapshot();

    return AdminOverviewResponseSchema.parse({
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
      apiUptimeSec: Number(process.uptime().toFixed(2)),
      error5xxCount: snapshot.http.error5xxCount,
      dailySignups: stats.dailySignups,
    });
  }

  async listUsers(
    actor: AuthenticatedAccount,
    query: AdminUsersQuery,
    traceId: string | null,
  ): Promise<AdminUsersResponse> {
    const result = await this.adminRepository.listUsers(query);
    await this.recordAudit(actor, 'admin.users.listed', 'Account', traceId, {
      limit: query.limit,
      offset: query.offset,
    });
    return AdminUsersResponseSchema.parse(result);
  }

  async getDatabaseSummary(
    actor: AuthenticatedAccount,
    query: AdminDatabaseQuery,
    traceId: string | null,
  ): Promise<AdminDatabaseSummaryResponse> {
    const result = await this.adminRepository.getDatabaseSummary(query);
    await this.recordAudit(
      actor,
      'admin.database.viewed',
      'DatabaseSummary',
      traceId,
      { outboxStatus: query.outboxStatus },
    );
    return AdminDatabaseSummaryResponseSchema.parse(result);
  }

  async retryOutboxEvent(
    actor: AuthenticatedAccount,
    eventId: string,
    traceId: string | null,
  ): Promise<AdminOutboxRetryResponse> {
    const result = await this.adminRepository.retryFailedOutboxEvent(eventId);
    if (result.status === 'not_found') {
      throw new NotFoundException('Evento Outbox não encontrado.');
    }
    if (result.status === 'invalid_state') {
      throw new ConflictException(
        `Somente eventos FAILED podem ser reprocessados (status atual: ${result.currentStatus}).`,
      );
    }

    await this.recordAudit(
      actor,
      'admin.outbox.retried',
      `OutboxEvent:${eventId}`,
      traceId,
    );
    return result.payload;
  }

  async getRedisSummary(
    actor: AuthenticatedAccount,
    query: AdminRedisQuery,
    traceId: string | null,
  ): Promise<AdminRedisSummaryResponse> {
    const summary = await this.readRedisSummarySafe(query);
    await this.recordAudit(actor, 'admin.redis.viewed', query.prefix, traceId);
    return AdminRedisSummaryResponseSchema.parse(summary);
  }

  async purgeRedisCache(
    actor: AuthenticatedAccount,
    input: AdminRedisPurgeInput,
    traceId: string | null,
  ): Promise<AdminRedisPurgeResponse> {
    const unlinkedCount = await this.redis.unlinkCachePrefix(input.prefix);
    this.redisSummaryCache.clear();
    await this.recordAudit(
      actor,
      'admin.redis.cache.purged',
      input.prefix,
      traceId,
      { unlinkedCount },
    );
    return { unlinkedCount, prefix: input.prefix };
  }

  async getKafkaSummary(
    actor: AuthenticatedAccount,
    traceId: string | null,
  ): Promise<AdminKafkaSummaryResponse> {
    const summary = await this.readKafkaSummarySafe();
    await this.recordAudit(
      actor,
      'admin.kafka.viewed',
      'KafkaCluster',
      traceId,
    );
    return AdminKafkaSummaryResponseSchema.parse(summary);
  }

  async getTelemetry(
    actor: AuthenticatedAccount,
    traceId: string | null,
  ): Promise<AdminTelemetryResponse> {
    const snapshot = this.telemetry.getSnapshot();
    const readiness = await this.readReadinessSafe();
    await this.recordAudit(
      actor,
      'admin.telemetry.viewed',
      'TelemetrySnapshot',
      traceId,
    );
    return AdminTelemetryResponseSchema.parse({
      snapshot,
      readiness,
      probesAvailable: readiness !== null,
    });
  }

  private async readReadinessSafe(): Promise<ReadinessResponse | null> {
    try {
      const dependencies = await this.probes.checkAll();
      const depList = [
        dependencies.postgres,
        dependencies.redis,
        dependencies.kafka,
        dependencies.s3,
      ];
      const allUp = depList.every((dep) => dep.status === 'up');
      return ReadinessResponseSchema.parse({
        status: allUp ? 'ok' : 'degraded',
        service: 'covenant-api',
        timestamp: new Date().toISOString(),
        uptimeSec: Math.round(process.uptime() * 100) / 100,
        dependencies,
      });
    } catch {
      return null;
    }
  }

  private async readRedisSummarySafe(
    query: AdminRedisQuery,
  ): Promise<AdminRedisSummaryResponse> {
    const cacheKey = `${query.prefix}:${query.limit}`;
    const cached = this.redisSummaryCache.get(cacheKey);
    const isFresh = (cached?.expiresAt ?? 0) > Date.now();
    if (cached && isFresh) {
      return cached.payload;
    }

    try {
      const payload = await this.redis.inspectAdminSummary(
        ADMIN_REDIS_ALLOWED_PREFIXES,
        query,
      );
      this.redisSummaryCache.set(cacheKey, {
        expiresAt: Date.now() + REDIS_SUMMARY_CACHE_TTL_MS,
        payload,
      });
      return payload;
    } catch {
      return {
        available: false,
        usedMemoryHuman: '0B',
        dbSize: 0,
        hitRatio: 0,
        namespaces: ADMIN_REDIS_ALLOWED_PREFIXES.map((prefix) => ({
          prefix,
          keysCount: 0,
          sensitive:
            prefix === 'session:' ||
            prefix === 'otp:' ||
            prefix === 'throttle:',
        })),
        sampleKeys: [],
        cachedAt: new Date().toISOString(),
      };
    }
  }

  private async readKafkaSummarySafe(): Promise<AdminKafkaSummaryResponse> {
    try {
      return await this.kafka.inspectAdminSummary(KAFKA_SUMMARY_TIMEOUT_MS);
    } catch {
      return {
        available: false,
        topics: [],
        consumerGroups: [],
        dlqTopic: KAFKA_TOPICS.DLQ,
        dlqEstimatedCount: 0,
        checkedAt: new Date().toISOString(),
      };
    }
  }

  private async recordAudit(
    actor: AuthenticatedAccount,
    action: string,
    resource: string,
    traceId: string | null,
    metadata?: Record<string, string | number | boolean>,
  ): Promise<void> {
    await this.auditTrail?.record({
      actorAccountId: actor.accountId,
      actorRole: actor.role,
      action,
      resource,
      outcome: 'SUCCESS',
      traceId,
      metadata,
    });
  }
}
