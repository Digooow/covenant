import type { PrismaService } from '../../infra/prisma.service';

/**
 * Livros e conversas do Devkit na exportação LGPD, lidos em páginas por cursor.
 * Com `take: 200` fixo, a exportação cortava em silêncio o que passasse disso,
 * e o titular tem direito a todos os registros (LGPD, art. 18, II).
 */
export const ACCOUNT_EXPORT_PAGE_SIZE = 200;

export interface AccountExportItem {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly createdAt: Date;
  readonly messages?: unknown;
}

export interface AccountExportPage {
  readonly take: number;
  readonly cursor?: { readonly id: string };
  readonly skip?: number;
}

export type AccountExportPageReader = (
  page: AccountExportPage,
) => Promise<readonly AccountExportItem[]>;

const EXPORT_ITEM_SELECT = {
  id: true,
  title: true,
  status: true,
  createdAt: true,
} as const;

function newestFirst() {
  return [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
}

export async function readAllExportPages(
  read: AccountExportPageReader,
): Promise<AccountExportItem[]> {
  const acc: AccountExportItem[] = [];
  const collect = async (after?: string): Promise<void> => {
    const rows = await read({
      take: ACCOUNT_EXPORT_PAGE_SIZE,
      ...(after && { cursor: { id: after }, skip: 1 }),
    });
    acc.push(...rows);
    const last = rows.at(-1);
    if (rows.length >= ACCOUNT_EXPORT_PAGE_SIZE && last) await collect(last.id);
  };
  await collect();
  return acc;
}

export async function findAccountExportCollections(
  prisma: PrismaService,
  accountId: string,
): Promise<{
  readonly books: AccountExportItem[];
  readonly devkitThreads: AccountExportItem[];
}> {
  const [books, devkitThreads] = await Promise.all([
    readAllExportPages((page) =>
      prisma.book.findMany({
        where: { authorAccountId: accountId },
        select: EXPORT_ITEM_SELECT,
        orderBy: newestFirst(),
        ...page,
      }),
    ),
    readAllExportPages((page) =>
      prisma.devkitAgentThread.findMany({
        where: { accountId },
        select: { ...EXPORT_ITEM_SELECT, messages: true },
        orderBy: newestFirst(),
        ...page,
      }),
    ),
  ]);
  return { books, devkitThreads };
}
