import type {
  AdminKafkaSummaryResponse,
  AdminRedisSummaryResponse,
  TelemetrySnapshot,
} from '@covenant/shared';
import {
  buildAdminOverviewPayload,
  toAdminAuditItem,
  toAdminOutboxItem,
  toAdminUserItem,
  toDailySignup,
} from './admin.mapper';
import type { AdminOverviewStats } from './admin.repository';

const CREATED_AT = new Date('2026-12-10T12:00:00.000Z');

describe('admin.mapper', () => {
  it('projects users with a masked email and relation counters', () => {
    const item = toAdminUserItem({
      id: 'acc-1',
      username: 'Viajante',
      email: 'viajante@exemplo.com',
      role: 'PLAYER',
      emailVerifiedAt: null,
      mfaEnabled: true,
      createdAt: CREATED_AT,
      _count: { passkeys: 2, oauthAccounts: 1, characters: 3 },
    });

    expect(item.maskedEmail).not.toContain('viajante@');
    expect(item).toMatchObject({
      emailVerified: false,
      passkeysCount: 2,
      oauthCount: 1,
      charactersCount: 3,
      createdAt: '2026-12-10T12:00:00.000Z',
    });
  });

  it('serializes outbox and audit dates', () => {
    const outbox = toAdminOutboxItem({
      id: 'evt-1',
      aggregateType: 'Account',
      aggregateId: 'acc-1',
      eventType: 'account.registered',
      status: 'PENDING',
      retryCount: 0,
      lastError: null,
      createdAt: CREATED_AT,
      processedAt: null,
    });
    const audit = toAdminAuditItem({
      id: 'aud-1',
      actorAccountId: 'acc-1',
      actorRole: 'ADMIN',
      action: 'admin.users.listed',
      resource: 'Account',
      outcome: 'SUCCESS',
      traceId: null,
      createdAt: CREATED_AT,
    });

    expect(outbox.processedAt).toBeNull();
    expect(outbox.createdAt).toBe('2026-12-10T12:00:00.000Z');
    expect(audit.createdAt).toBe('2026-12-10T12:00:00.000Z');
  });

  it('normalizes daily signup rows from Date or text days', () => {
    expect(toDailySignup({ day: CREATED_AT, total: 4n })).toEqual({
      day: '2026-12-10',
      count: 4,
    });
    expect(toDailySignup({ day: '2026-12-09 00:00:00', total: 1n })).toEqual({
      day: '2026-12-09',
      count: 1,
    });
  });

  it('builds the overview with Kafka lag summed across consumer groups', () => {
    const payload = buildAdminOverviewPayload({
      stats: {
        accountsTotal: 10,
        outboxFailed: 1,
        dailySignups: [],
      } as unknown as AdminOverviewStats,
      redisSummary: {
        available: true,
        usedMemoryHuman: '1M',
        dbSize: 5,
      } as unknown as AdminRedisSummaryResponse,
      kafkaSummary: {
        available: true,
        topics: [{}, {}],
        consumerGroups: [{ totalLag: 3 }, { totalLag: 4 }],
      } as unknown as AdminKafkaSummaryResponse,
      snapshot: { http: { error5xxCount: 2 } } as unknown as TelemetrySnapshot,
      apiUptimeSec: 12.5,
    });

    expect(payload.accounts.total).toBe(10);
    expect(payload.outbox.failed).toBe(1);
    expect(payload.kafka).toEqual({
      available: true,
      topicsCount: 2,
      totalLag: 7,
    });
    expect(payload.error5xxCount).toBe(2);
    expect(payload.apiUptimeSec).toBe(12.5);
  });
});
