import { Global, Module } from '@nestjs/common';
import { CryptoService } from '../common/security/crypto.service';
import { AuditTrailService } from '../common/telemetry/audit-trail.service';
import { OpenTelemetryService } from '../common/telemetry/opentelemetry.service';
import { StructuredLoggerService } from '../common/telemetry/structured-logger.service';
import { TELEMETRY_METRICS_PORT } from '../common/telemetry/telemetry.port';
import { AppActivityTracker } from './app-activity.tracker';
import { InfraProbesService } from './infra-probes.service';
import { KafkaService } from './kafka.service';
import { OBJECT_STORAGE_PORT } from './object-storage.port';
import { OutboxWriteSignal } from './outbox-write.signal';
import { PrismaService } from './prisma.service';
import { RedisService } from './redis.service';
import { S3ObjectStorageAdapter } from './s3-object-storage.adapter';

const INFRA_SERVICES = [
  StructuredLoggerService,
  OpenTelemetryService,
  AuditTrailService,
  CryptoService,
  PrismaService,
  RedisService,
  KafkaService,
  S3ObjectStorageAdapter,
  AppActivityTracker,
  OutboxWriteSignal,
  InfraProbesService,
];

@Global()
@Module({
  providers: [
    ...INFRA_SERVICES,
    { provide: TELEMETRY_METRICS_PORT, useExisting: OpenTelemetryService },
    { provide: OBJECT_STORAGE_PORT, useExisting: S3ObjectStorageAdapter },
  ],
  exports: [...INFRA_SERVICES, TELEMETRY_METRICS_PORT, OBJECT_STORAGE_PORT],
})
export class InfraModule {}
