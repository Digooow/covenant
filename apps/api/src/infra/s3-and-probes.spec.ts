import { createHash } from 'node:crypto';
import { S3Client } from '@aws-sdk/client-s3';
import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { ApiEnvConfig } from '../config/env.schema';
import {
  AppActivityTracker,
  DATABASE_WARM_WINDOW_MS,
} from './app-activity.tracker';
import {
  InfraProbesService,
  KAFKA_DISABLED_PROBE_DETAIL,
  KAFKA_PROBE_CACHE_DOWN_MS,
  KAFKA_PROBE_CACHE_UP_MS,
  POSTGRES_IDLE_PROBE_DETAIL,
} from './infra-probes.service';
import type { KafkaService } from './kafka.service';
import { assertSafeStorageKey } from './object-storage.port';
import type { PrismaService } from './prisma.service';
import type { RedisService } from './redis.service';
import { S3ObjectStorageAdapter } from './s3-object-storage.adapter';

function createS3ConfigMock(
  enabled: boolean,
  kafkaEnabled = true,
): ConfigService<ApiEnvConfig, true> {
  const map: Record<string, unknown> = {
    KAFKA_ENABLED: kafkaEnabled,
    S3_ENABLED: enabled,
    S3_ENDPOINT: 'http://127.0.0.1:9000',
    MINIO_ROOT_USER: 'minioadmin',
    MINIO_ROOT_PASSWORD: 'minioadmin_password',
    S3_BUCKET_ASSETS: 'covenant-assets',
    S3_BUCKET_SAVES: 'covenant-saves',
  };
  return {
    get: jest.fn((key: keyof ApiEnvConfig) => map[key]),
  } as unknown as ConfigService<ApiEnvConfig, true>;
}

function createProbeHarness(
  tracker = new AppActivityTracker(),
  kafkaEnabled = true,
) {
  const $queryRaw = jest.fn().mockResolvedValue([{ '?column?': 1 }]);
  const prisma = {
    $queryRaw,
    $transaction: jest.fn(
      (cb: (tx: { $queryRaw: typeof $queryRaw }) => unknown) =>
        Promise.resolve(cb({ $queryRaw })),
    ),
  };
  const redis = {
    ping: jest.fn().mockResolvedValue('PONG'),
  };
  const kafka = {
    describeCluster: jest.fn().mockResolvedValue(1),
  };
  const storage = {
    isEnabled: jest.fn().mockReturnValue(false),
    verifyBucketsReachable: jest.fn().mockResolvedValue(undefined),
  };
  const probes = new InfraProbesService(
    createS3ConfigMock(false, kafkaEnabled),
    prisma as unknown as PrismaService,
    redis as unknown as RedisService,
    kafka as unknown as KafkaService,
    storage,
    tracker,
  );
  return { probes, prisma, redis, kafka, storage, tracker };
}

describe('S3ObjectStorageAdapter, assertSafeStorageKey & InfraProbesService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('rejects path-traversal or malformed S3 keys and accepts canonical account object paths', () => {
    expect(assertSafeStorageKey('saves/account-1/slot-0.sav')).toBe(
      'saves/account-1/slot-0.sav',
    );
    for (const badKey of [
      '',
      '   ',
      '../secret.txt',
      'saves/../secret.txt',
      '/leading-slash',
      'trailing-slash/',
      'double//slash',
      'win\\slash',
      'bad space.sav',
      'a'.repeat(257),
    ]) {
      expect(() => assertSafeStorageKey(badKey)).toThrow(BadRequestException);
    }
  });

  it('rejects read/write operations when S3 is disabled and executes put/head/delete/bucket checks when enabled', async () => {
    const disabledAdapter = new S3ObjectStorageAdapter(
      createS3ConfigMock(false),
    );
    expect(disabledAdapter.isEnabled()).toBe(false);
    await disabledAdapter.verifyBucketsReachable(['covenant-saves'], 500);
    await expect(
      disabledAdapter.putObject({
        bucket: 'covenant-saves',
        key: 'saves/1.sav',
        body: Buffer.from('abc'),
        contentType: 'application/octet-stream',
      }),
    ).rejects.toThrow(ServiceUnavailableException);

    const adapter = new S3ObjectStorageAdapter(createS3ConfigMock(true));
    expect(adapter.isEnabled()).toBe(true);
    const payload = Buffer.from('covenant-save-state-v1');
    const expectedSha = createHash('sha256').update(payload).digest('hex');

    const sendSpy = jest
      .spyOn(S3Client.prototype, 'send')
      .mockResolvedValueOnce({} as never)
      .mockResolvedValueOnce({
        ContentLength: payload.byteLength,
        ContentType: 'application/octet-stream',
        Metadata: { sha256: expectedSha },
      } as never)
      .mockRejectedValueOnce({ $metadata: { httpStatusCode: 404 } } as never)
      .mockResolvedValueOnce({
        Body: { transformToByteArray: () => Promise.resolve(payload) },
      } as never)
      .mockRejectedValueOnce({ name: 'NoSuchKey' } as never)
      .mockResolvedValueOnce({} as never)
      .mockResolvedValueOnce({} as never);

    const putMeta = await adapter.putObject({
      bucket: 'covenant-saves',
      key: 'saves/account-1/slot-0.sav',
      body: payload,
      contentType: 'application/octet-stream',
    });
    expect(putMeta).toEqual({
      key: 'saves/account-1/slot-0.sav',
      contentLength: payload.byteLength,
      contentType: 'application/octet-stream',
      sha256: expectedSha,
    });

    expect(
      await adapter.headObject('covenant-saves', 'saves/account-1/slot-0.sav'),
    ).toEqual(putMeta);
    expect(
      await adapter.headObject('covenant-saves', 'saves/missing.sav'),
    ).toBeNull();
    expect(
      await adapter.getObject('covenant-saves', 'saves/account-1/slot-0.sav'),
    ).toEqual(payload);
    expect(
      await adapter.getObject('covenant-saves', 'saves/missing.sav'),
    ).toBeNull();

    await adapter.deleteObject('covenant-saves', 'saves/account-1/slot-0.sav');
    await adapter.verifyBucketsReachable(['covenant-assets'], 1000);
    expect(sendSpy).toHaveBeenCalledTimes(7);
    adapter.onModuleDestroy();
  });

  it('probes postgres, redis, kafka, and s3 health independently', async () => {
    const { probes } = createProbeHarness();

    const healthy = await probes.checkAll();
    expect(healthy.postgres.status).toBe('up');
    expect(healthy.redis.status).toBe('up');
    expect(healthy.kafka.status).toBe('up');
    expect(healthy.s3).toEqual({
      status: 'up',
      latencyMs: 0,
      detail: 'disabled',
    });

    const fresh = createProbeHarness();
    fresh.redis.ping.mockResolvedValueOnce('UNEXPECTED');
    fresh.kafka.describeCluster.mockResolvedValueOnce(0);
    fresh.storage.isEnabled.mockReturnValueOnce(true);
    fresh.storage.verifyBucketsReachable.mockRejectedValueOnce(
      new Error('S3 down'),
    );

    const degraded = await fresh.probes.checkAll();
    expect(degraded.redis.status).toBe('down');
    expect(degraded.kafka.status).toBe('down');
    expect(degraded.s3.status).toBe('down');
  });
  it('skips the postgres query while the API is idle so Neon can scale to zero', async () => {
    const tracker = new AppActivityTracker();
    const { probes, prisma } = createProbeHarness(tracker);
    const bootMs = Date.now();
    tracker.markActivity(bootMs);

    expect((await probes.checkPostgres()).status).toBe('up');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);

    tracker.markActivity(bootMs - DATABASE_WARM_WINDOW_MS);
    const idle = await probes.checkPostgres();

    expect(idle).toEqual({
      status: 'up',
      latencyMs: 0,
      detail: POSTGRES_IDLE_PROBE_DETAIL,
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);

    tracker.markActivity();
    await probes.checkPostgres();
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
  });

  it('keeps probing an idle database whose last probe failed, to detect recovery', async () => {
    const tracker = new AppActivityTracker();
    const { probes, prisma } = createProbeHarness(tracker);
    prisma.$transaction.mockRejectedValueOnce(new Error('connection refused'));

    expect((await probes.checkPostgres()).status).toBe('down');

    tracker.markActivity(Date.now() - DATABASE_WARM_WINDOW_MS);
    expect((await probes.checkPostgres()).status).toBe('up');
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
  });

  it('reuses the Kafka probe for a few seconds instead of opening an Admin connection per request', async () => {
    const { probes, kafka } = createProbeHarness();
    const nowMs = Date.now();

    const [first, concurrent] = await Promise.all([
      probes.checkKafka(nowMs),
      probes.checkKafka(nowMs),
    ]);
    expect(first.status).toBe('up');
    expect(concurrent).toBe(first);
    expect(kafka.describeCluster).toHaveBeenCalledTimes(1);

    await probes.checkKafka(nowMs + KAFKA_PROBE_CACHE_UP_MS - 1_000);
    expect(kafka.describeCluster).toHaveBeenCalledTimes(1);

    kafka.describeCluster.mockRejectedValueOnce(new Error('broker gone'));
    const downAt = nowMs + KAFKA_PROBE_CACHE_UP_MS + 1;
    const down = await probes.checkKafka(downAt);
    expect(down.status).toBe('down');
    expect(kafka.describeCluster).toHaveBeenCalledTimes(2);

    const recovered = await probes.checkKafka(
      downAt + KAFKA_PROBE_CACHE_DOWN_MS + 1,
    );
    expect(recovered.status).toBe('up');
    expect(kafka.describeCluster).toHaveBeenCalledTimes(3);
  });

  it('reports Kafka as disabled without opening an Admin connection when KAFKA_ENABLED=false', async () => {
    const { probes, kafka } = createProbeHarness(
      new AppActivityTracker(),
      false,
    );

    await expect(probes.checkKafka()).resolves.toEqual({
      status: 'up',
      latencyMs: 0,
      detail: KAFKA_DISABLED_PROBE_DETAIL,
    });
    expect(kafka.describeCluster).not.toHaveBeenCalled();
  });
});
