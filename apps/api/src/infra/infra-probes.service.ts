import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type DependencyStatus,
  HEALTH_PROBE_TIMEOUT_MS,
  POSTGRES_PROBE_TIMEOUT_MS,
} from '@covenant/shared';
import type { ApiEnvConfig } from '../config/env.schema';
import { AppActivityTracker } from './app-activity.tracker';
import { KafkaService } from './kafka.service';
import {
  OBJECT_STORAGE_PORT,
  type ObjectStoragePort,
} from './object-storage.port';
import { PrismaService } from './prisma.service';
import { RedisService } from './redis.service';

/**
 * Banco em repouso (scale-to-zero do Neon): sem tráfego real recente, a sonda
 * repete o último resultado saudável em vez de acordar o compute a cada visita
 * de um monitor externo.
 */
export const POSTGRES_IDLE_PROBE_DETAIL = 'idle: scale-to-zero, last probe up';

/**
 * Cada sonda do Kafka abre uma conexão Admin nova (TCP, TLS e SASL) e o
 * /health/ready é público. O resultado fica guardado por alguns segundos;
 * uma queda expira antes, para a volta do broker aparecer logo.
 */
export const KAFKA_PROBE_CACHE_UP_MS = 15_000;
export const KAFKA_PROBE_CACHE_DOWN_MS = 5_000;
export const KAFKA_DISABLED_PROBE_DETAIL = 'disabled: in-process delivery';

interface CachedProbe {
  readonly status: DependencyStatus;
  readonly expiresAtMs: number;
}

export interface ReadinessChecks {
  readonly postgres: DependencyStatus;
  readonly redis: DependencyStatus;
  readonly kafka: DependencyStatus;
  readonly s3: DependencyStatus;
}

@Injectable()
export class InfraProbesService {
  private readonly assetsBucket: string;
  private readonly savesBucket: string;
  private readonly kafkaEnabled: boolean;
  private lastPostgresStatus: DependencyStatus | null = null;
  private kafkaCache: CachedProbe | null = null;
  private kafkaInFlight: Promise<DependencyStatus> | null = null;

  constructor(
    config: ConfigService<ApiEnvConfig, true>,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly kafka: KafkaService,
    @Inject(OBJECT_STORAGE_PORT)
    private readonly objectStorage: ObjectStoragePort,
    private readonly activity: AppActivityTracker,
  ) {
    this.assetsBucket = config.get('S3_BUCKET_ASSETS', { infer: true });
    this.savesBucket = config.get('S3_BUCKET_SAVES', { infer: true });
    this.kafkaEnabled = config.get('KAFKA_ENABLED', { infer: true });
  }

  async checkAll(): Promise<ReadinessChecks> {
    const [postgres, redis, kafka, s3] = await Promise.all([
      this.checkPostgres(),
      this.checkRedis(),
      this.checkKafka(),
      this.checkS3(),
    ]);

    return { postgres, redis, kafka, s3 };
  }

  async checkPostgres(): Promise<DependencyStatus> {
    const lastKnownUp = this.lastPostgresStatus?.status === 'up';
    if (lastKnownUp && !this.activity.isWarm()) {
      return { status: 'up', latencyMs: 0, detail: POSTGRES_IDLE_PROBE_DETAIL };
    }
    const result = await this.measureProbe(
      'PostgreSQL unreachable',
      async () => {
        await this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('statement_timeout', ${String(POSTGRES_PROBE_TIMEOUT_MS)}, true)`;
          await tx.$queryRaw`SELECT 1`;
        });
      },
      POSTGRES_PROBE_TIMEOUT_MS,
    );
    this.lastPostgresStatus = result;
    return result;
  }

  checkRedis(): Promise<DependencyStatus> {
    return this.measureProbe('Redis unreachable', async () => {
      const pong = await this.redis.ping();
      if (pong !== 'PONG') {
        throw new Error(`Unexpected PING reply: ${pong}`);
      }
    });
  }

  checkKafka(nowMs: number = Date.now()): Promise<DependencyStatus> {
    if (!this.kafkaEnabled) {
      return Promise.resolve({
        status: 'up',
        latencyMs: 0,
        detail: KAFKA_DISABLED_PROBE_DETAIL,
      });
    }
    if (this.kafkaCache && this.kafkaCache.expiresAtMs > nowMs) {
      return Promise.resolve(this.kafkaCache.status);
    }
    this.kafkaInFlight ??= this.probeKafka(nowMs).finally(() => {
      this.kafkaInFlight = null;
    });
    return this.kafkaInFlight;
  }

  private async probeKafka(nowMs: number): Promise<DependencyStatus> {
    const status = await this.measureProbe(
      'Kafka broker unreachable',
      async () => {
        const brokersCount = await this.kafka.describeCluster();
        if (brokersCount === 0) {
          throw new Error('Zero active brokers reported by cluster');
        }
      },
    );
    const ttlMs =
      status.status === 'up'
        ? KAFKA_PROBE_CACHE_UP_MS
        : KAFKA_PROBE_CACHE_DOWN_MS;
    this.kafkaCache = { status, expiresAtMs: nowMs + ttlMs };
    return status;
  }

  checkS3(): Promise<DependencyStatus> {
    if (!this.objectStorage.isEnabled()) {
      return Promise.resolve({
        status: 'up',
        latencyMs: 0,
        detail: 'disabled',
      });
    }

    return this.measureProbe('S3 object storage unreachable', () =>
      this.objectStorage.verifyBucketsReachable(
        [this.assetsBucket, this.savesBucket],
        HEALTH_PROBE_TIMEOUT_MS,
      ),
    );
  }

  private async measureProbe(
    fallbackDetail: string,
    probeFn: (signal: AbortSignal) => Promise<void>,
    timeoutMs: number = HEALTH_PROBE_TIMEOUT_MS + 100,
  ): Promise<DependencyStatus> {
    const start = performance.now();
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        probeFn(controller.signal),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error(fallbackDetail));
          }, timeoutMs);
        }),
      ]);
      return {
        status: 'up',
        latencyMs: Math.max(0, Math.round(performance.now() - start)),
      };
    } catch {
      return {
        status: 'down',
        latencyMs: Math.max(0, Math.round(performance.now() - start)),
        detail: fallbackDetail,
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
