import type { PrismaService } from '../../infra/prisma.service';
import {
  ACCOUNT_EXPORT_PAGE_SIZE,
  type AccountExportItem,
  type AccountExportPage,
  findAccountExportCollections,
  readAllExportPages,
} from './account-export-pages';
import { AccountRepository } from './account.repository';

const accountId = '550e8400-e29b-41d4-a716-446655440000';

function makeItems(count: number, prefix: string): AccountExportItem[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-${index}`,
    title: `Item ${index}`,
    status: 'DRAFT',
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
  }));
}

function pagedReader(total: number, prefix: string) {
  const all = makeItems(total, prefix);
  return jest.fn((page: AccountExportPage) => {
    const start = page.cursor
      ? all.findIndex((item) => item.id === page.cursor?.id) + (page.skip ?? 0)
      : 0;
    return Promise.resolve(all.slice(start, start + page.take));
  });
}

describe('account-export-pages (exportação LGPD sem corte em 200)', () => {
  it('lê todas as páginas por cursor até a última página incompleta', async () => {
    const reader = pagedReader(ACCOUNT_EXPORT_PAGE_SIZE * 2 + 5, 'book');

    const items = await readAllExportPages(reader);

    expect(items).toHaveLength(ACCOUNT_EXPORT_PAGE_SIZE * 2 + 5);
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
    expect(reader).toHaveBeenCalledTimes(3);
    expect(reader).toHaveBeenNthCalledWith(1, {
      take: ACCOUNT_EXPORT_PAGE_SIZE,
    });
    expect(reader).toHaveBeenNthCalledWith(2, {
      take: ACCOUNT_EXPORT_PAGE_SIZE,
      cursor: { id: `book-${ACCOUNT_EXPORT_PAGE_SIZE - 1}` },
      skip: 1,
    });
  });

  it('faz uma leitura extra vazia quando o total é múltiplo exato da página', async () => {
    const reader = pagedReader(ACCOUNT_EXPORT_PAGE_SIZE, 'thread');

    const items = await readAllExportPages(reader);

    expect(items).toHaveLength(ACCOUNT_EXPORT_PAGE_SIZE);
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it('filtra livros pelo autor e conversas pela conta, do mais novo ao mais antigo', async () => {
    const bookFindMany = pagedReader(3, 'book');
    const threadFindMany = pagedReader(ACCOUNT_EXPORT_PAGE_SIZE + 1, 'thread');
    const prisma = {
      book: { findMany: bookFindMany },
      devkitAgentThread: { findMany: threadFindMany },
    } as unknown as PrismaService;

    const result = await findAccountExportCollections(prisma, accountId);

    expect(result.books).toHaveLength(3);
    expect(result.devkitThreads).toHaveLength(ACCOUNT_EXPORT_PAGE_SIZE + 1);
    expect(bookFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { authorAccountId: accountId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    );
    expect(threadFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { accountId } }),
    );
  });

  it('AccountRepository junta as coleções paginadas ao snapshot da conta', async () => {
    const prisma = {
      account: { findUnique: jest.fn().mockResolvedValue({ id: accountId }) },
      book: { findMany: pagedReader(ACCOUNT_EXPORT_PAGE_SIZE + 10, 'book') },
      devkitAgentThread: { findMany: pagedReader(0, 'thread') },
    } as unknown as PrismaService;

    const snapshot = await new AccountRepository(prisma).findExportSnapshotById(
      accountId,
    );

    expect(snapshot?.books).toHaveLength(ACCOUNT_EXPORT_PAGE_SIZE + 10);
    expect(snapshot?.devkitThreads).toEqual([]);
  });

  it('AccountRepository não lê livros nem conversas de conta inexistente', async () => {
    const bookFindMany = jest.fn();
    const prisma = {
      account: { findUnique: jest.fn().mockResolvedValue(null) },
      book: { findMany: bookFindMany },
      devkitAgentThread: { findMany: jest.fn() },
    } as unknown as PrismaService;

    await expect(
      new AccountRepository(prisma).findExportSnapshotById(accountId),
    ).resolves.toBeNull();
    expect(bookFindMany).not.toHaveBeenCalled();
  });
});
