import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import {
  TELEMETRY_METRICS_PORT,
  type TelemetryMetricsPort,
} from '../common/telemetry/telemetry.port';
import type { ApiEnvConfig } from '../config/env.schema';

interface PrismaQueryTelemetryEvent {
  readonly target?: string;
  readonly duration: number;
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor(
    config: ConfigService<ApiEnvConfig, true>,
    @Optional()
    @Inject(TELEMETRY_METRICS_PORT)
    private readonly telemetry?: TelemetryMetricsPort,
  ) {
    const enableQueryEvents =
      config.get('NODE_ENV', { infer: true }) !== 'production' ||
      config.get('PRISMA_QUERY_TELEMETRY', { infer: true });
    super(
      enableQueryEvents
        ? { log: [{ emit: 'event', level: 'query' }] }
        : undefined,
    );
    if (enableQueryEvents) {
      this.$on('query' as never, (event: PrismaQueryTelemetryEvent) => {
        this.telemetry?.recordDatabaseQuery(
          event.target ?? 'prisma',
          event.duration,
        );
      });
    }
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
