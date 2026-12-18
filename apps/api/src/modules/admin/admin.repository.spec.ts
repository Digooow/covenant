import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { PrismaService } from '../../infra/prisma.service';
import { AdminRepository } from './admin.repository';

const COUNT_ROW = {
  total: 40n,
  verified: 31n,
  mfa: 7n,
  privileged: 3n,
  new24h: 2n,
  new7d: 9n,
  new30d: 20n,
  characters: 55n,
  books: 12n,
  devkit_threads: 4n,
  pending: 1n,
  published: 300n,
  failed: 2n,
};

function sqlOf(call: readonly unknown[] | undefined): string {
  return (call?.[0] as TemplateStringsArray).join('?');
}

describe('AdminRepository.getOverviewStats', () => {
  it('reads every counter from one query and maps the daily signups', async () => {
    const $queryRaw = jest.fn((strings: TemplateStringsArray) =>
      Promise.resolve(
        strings.join('?').includes('DATE_TRUNC')
          ? [{ day: new Date('2026-12-17T00:00:00Z'), total: 5n }]
          : [COUNT_ROW],
      ),
    );
    const count = jest.fn();
    const repository = new AdminRepository({
      $queryRaw,
      account: { count },
      outboxEvent: { count },
    } as unknown as PrismaService);

    const stats = await repository.getOverviewStats();

    expect(stats).toEqual({
      accountsTotal: 40,
      accountsVerified: 31,
      accountsMfa: 7,
      accountsPrivileged: 3,
      new24h: 2,
      new7d: 9,
      new30d: 20,
      charactersTotal: 55,
      booksTotal: 12,
      devkitThreadsTotal: 4,
      outboxPending: 1,
      outboxPublished: 300,
      outboxFailed: 2,
      dailySignups: [{ day: '2026-12-17', count: 5 }],
    });
    expect($queryRaw).toHaveBeenCalledTimes(2);
    expect(count).not.toHaveBeenCalled();
    expect(sqlOf($queryRaw.mock.calls[0])).toContain('FILTER');
  });

  it('keeps the counters and logs when the daily signups query fails', async () => {
    const $queryRaw = jest.fn((strings: TemplateStringsArray) =>
      strings.join('?').includes('DATE_TRUNC')
        ? Promise.reject(new TypeError('boom'))
        : Promise.resolve([COUNT_ROW]),
    );
    const logger = { warn: jest.fn() };
    const repository = new AdminRepository(
      { $queryRaw } as unknown as PrismaService,
      logger as unknown as StructuredLoggerService,
    );

    const stats = await repository.getOverviewStats();

    expect(stats.accountsTotal).toBe(40);
    expect(stats.dailySignups).toEqual([]);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('reports zero everywhere when the database returns no row', async () => {
    const repository = new AdminRepository({
      $queryRaw: jest.fn().mockResolvedValue([]),
    } as unknown as PrismaService);

    const stats = await repository.getOverviewStats();

    expect(stats.accountsTotal).toBe(0);
    expect(stats.outboxFailed).toBe(0);
    expect(stats.dailySignups).toEqual([]);
  });
});
