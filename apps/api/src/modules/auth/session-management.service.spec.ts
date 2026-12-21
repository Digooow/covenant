import type { ConfigService } from '@nestjs/config';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import {
  AppActivityTracker,
  DATABASE_WARM_WINDOW_MS,
} from '../../infra/app-activity.tracker';
import type { RedisService } from '../../infra/redis.service';
import type { AccountRepository } from './account.repository';
import type { AuthTokenRepository } from './auth-token.repository';
import { SessionManagementService } from './session-management.service';
import type { SessionService } from './session.service';

const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
const BASE_MS = Date.parse('2026-12-21T12:00:00.000Z');

function createService(
  tracker: AppActivityTracker,
  overrides?: {
    readonly setStringNxEx?: jest.Mock;
    readonly delKeys?: jest.Mock;
  },
) {
  const purgeExpiredTokensAndPublishedOutbox = jest
    .fn()
    .mockResolvedValue({ deletedRefreshTokens: 0, deletedOutboxEvents: 0 });
  const setStringNxEx =
    overrides?.setStringNxEx ?? jest.fn().mockResolvedValue(true);
  const delKeys = overrides?.delKeys ?? jest.fn().mockResolvedValue(1);
  const service = new SessionManagementService(
    {} as AccountRepository,
    { purgeExpiredTokensAndPublishedOutbox } as unknown as AuthTokenRepository,
    {} as SessionService,
    { get: jest.fn(() => 'test') } as unknown as ConfigService<
      ApiEnvConfig,
      true
    >,
    new StructuredLoggerService(),
    tracker,
    { setStringNxEx, delKeys } as unknown as RedisService,
  );
  return {
    service,
    purgeExpiredTokensAndPublishedOutbox,
    setStringNxEx,
    delKeys,
  };
}

describe('SessionManagementService scheduled purge', () => {
  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(BASE_MS);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('does not purge before the 6h interval elapses', async () => {
    const tracker = new AppActivityTracker();
    const { service, purgeExpiredTokensAndPublishedOutbox } =
      createService(tracker);
    const nowMs = BASE_MS + SIX_HOURS_MS - 1;
    tracker.markActivity(nowMs);

    await expect(service.runPurgeIfDue(nowMs)).resolves.toBe(false);
    expect(purgeExpiredTokensAndPublishedOutbox).not.toHaveBeenCalled();
  });

  it('defers a due purge while the database sleeps, so it never wakes Neon by itself', async () => {
    const tracker = new AppActivityTracker();
    const { service, purgeExpiredTokensAndPublishedOutbox } =
      createService(tracker);
    const nowMs = BASE_MS + SIX_HOURS_MS;
    tracker.markActivity(nowMs - DATABASE_WARM_WINDOW_MS);

    await expect(service.runPurgeIfDue(nowMs)).resolves.toBe(false);
    expect(purgeExpiredTokensAndPublishedOutbox).not.toHaveBeenCalled();
  });

  it('runs a due purge once the API is active, then waits another interval', async () => {
    const tracker = new AppActivityTracker();
    const { service, purgeExpiredTokensAndPublishedOutbox } =
      createService(tracker);
    const nowMs = BASE_MS + SIX_HOURS_MS;
    tracker.markActivity(nowMs);

    await expect(service.runPurgeIfDue(nowMs)).resolves.toBe(true);
    await expect(service.runPurgeIfDue(nowMs + 1)).resolves.toBe(false);
    expect(purgeExpiredTokensAndPublishedOutbox).toHaveBeenCalledTimes(1);
  });

  it('purges with a 7-day retention cutoff and returns the repository counts', async () => {
    const { service, purgeExpiredTokensAndPublishedOutbox } = createService(
      new AppActivityTracker(),
    );
    purgeExpiredTokensAndPublishedOutbox.mockResolvedValueOnce({
      deletedRefreshTokens: 4,
      deletedOutboxEvents: 7,
    });

    const purged = await service.purgeExpiredTokensAndEvents(
      new Date('2026-11-22T00:00:00.000Z'),
    );

    expect(purged).toEqual({ deletedRefreshTokens: 4, deletedOutboxEvents: 7 });
    expect(purgeExpiredTokensAndPublishedOutbox).toHaveBeenCalledWith(
      new Date('2026-11-15T00:00:00.000Z'),
    );
  });

  it('runs a due purge on only one replica when competing for the Redis lock', async () => {
    let lockHeld = false;
    const setStringNxEx = jest.fn(async () => {
      await Promise.resolve();
      if (lockHeld) return false;
      lockHeld = true;
      return true;
    });
    const tracker = new AppActivityTracker();
    const nowMs = BASE_MS + SIX_HOURS_MS;
    tracker.markActivity(nowMs);
    const replicaA = createService(tracker, { setStringNxEx });
    const replicaB = createService(tracker, { setStringNxEx });

    const outcomes = await Promise.all([
      replicaA.service.runPurgeIfDue(nowMs),
      replicaB.service.runPurgeIfDue(nowMs),
    ]);

    expect(outcomes.filter(Boolean)).toHaveLength(1);
    expect(
      replicaA.purgeExpiredTokensAndPublishedOutbox.mock.calls.length +
        replicaB.purgeExpiredTokensAndPublishedOutbox.mock.calls.length,
    ).toBe(1);
  });

  it('skips purge when Redis lock throws and releases lock when purge fails', async () => {
    const tracker = new AppActivityTracker();
    const nowMs = BASE_MS + SIX_HOURS_MS;
    tracker.markActivity(nowMs);
    const failingLock = createService(tracker, {
      setStringNxEx: jest.fn().mockRejectedValue(new Error('redis down')),
    });
    await expect(failingLock.service.runPurgeIfDue(nowMs)).resolves.toBe(false);
    expect(
      failingLock.purgeExpiredTokensAndPublishedOutbox,
    ).not.toHaveBeenCalled();

    const failingDb = createService(tracker);
    failingDb.purgeExpiredTokensAndPublishedOutbox.mockRejectedValueOnce(
      new Error('db timeout'),
    );
    await expect(failingDb.service.runPurgeIfDue(nowMs)).resolves.toBe(true);
    expect(failingDb.delKeys).toHaveBeenCalledWith(
      'maintenance:session_purge:lock',
    );
  });
});
