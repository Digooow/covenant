import { WORLD_MAP_IDS } from '@covenant/shared';
import type { CryptoService } from '../../common/security/crypto.service';
import type { PrismaService } from '../../infra/prisma.service';
import type { RedisService } from '../../infra/redis.service';
import type { S3ObjectStorageAdapter } from '../../infra/s3-object-storage.adapter';
import { buildLastPositionKey } from '../world/world-last-position.store';
import { AccountGdprService } from './account-gdpr.service';
import { AccountRepository } from './account.repository';
import type { SessionService } from './session.service';

const ACCOUNT_ID = '550e8400-e29b-41d4-a716-446655440000';

function bookRows(count: number, offset: number) {
  return Array.from({ length: count }, (_, index) => {
    const n = String(offset + index).padStart(4, '0');
    return { id: `book-${n}`, contentKey: `books/${n}.md` };
  });
}

describe('Exclusão LGPD (AccountGdprService)', () => {
  it('collects every book content key past the first page of 200', async () => {
    const findMany = jest
      .fn()
      .mockResolvedValueOnce(bookRows(200, 0))
      .mockResolvedValueOnce(bookRows(51, 200));
    const repository = new AccountRepository({
      book: { findMany },
    } as unknown as PrismaService);

    const keys = await repository.findBookContentKeysByAccount(ACCOUNT_ID);

    expect(keys).toHaveLength(251);
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { authorAccountId: ACCOUNT_ID, id: { gt: 'book-0199' } },
      }),
    );
  });

  it('deletes the world positions under the same key the world store writes, and every S3 object', async () => {
    const delKeys = jest.fn().mockResolvedValue(1);
    const deleteObject = jest.fn().mockResolvedValue(undefined);
    const bookKeys = bookRows(251, 0).map((row) => row.contentKey);
    const service = new AccountGdprService(
      {
        findBookContentKeysByAccount: jest.fn().mockResolvedValue(bookKeys),
        deleteAccountById: jest.fn().mockResolvedValue(true),
      } as unknown as AccountRepository,
      { delKeys } as unknown as RedisService,
      {
        sha256Hex: (value: string) => `sha:${value}`,
      } as unknown as CryptoService,
      {
        revokeByRawSid: jest.fn(),
        revokeAllForAccount: jest.fn(),
      } as unknown as SessionService,
      undefined,
      {
        isEnabled: () => true,
        getSavesBucket: () => 'saves',
        deleteObject,
      } as unknown as S3ObjectStorageAdapter,
    );

    await service.deleteAccount(ACCOUNT_ID);

    expect(delKeys).toHaveBeenCalledWith(
      ...WORLD_MAP_IDS.map((mapId) => buildLastPositionKey(mapId, ACCOUNT_ID)),
    );
    expect(delKeys.mock.calls[0]).toContain(
      `world:last-position:{porto-alvor}:${ACCOUNT_ID}`,
    );
    expect(deleteObject).toHaveBeenCalledTimes(251);
  });
});
