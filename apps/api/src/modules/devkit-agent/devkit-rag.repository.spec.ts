import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { PrismaService } from '../../infra/prisma.service';
import {
  DevkitRagRepository,
  type RagChunkEntity,
  formatRagSnippet,
} from './devkit-rag.repository';

function chunk(embeddingLength: number): RagChunkEntity {
  return {
    id: 'chunk-1',
    sourcePath: 'docs/01.md',
    title: 'Arquitetura',
    section: 'Monorepo',
    chunkIndex: 0,
    content: 'conteúdo',
    contentHash: 'hash',
    embeddingModel: 'test-model',
    embedding: Array.from({ length: embeddingLength }, () => 0.5),
  };
}

function createPrisma(hasPgVector: boolean) {
  const upsert = jest.fn().mockResolvedValue(undefined);
  const $executeRaw = jest.fn().mockResolvedValue(1);
  const $queryRaw = jest.fn().mockResolvedValue([{ exists: hasPgVector }]);
  const prisma = {
    devkitKnowledgeChunk: { upsert },
    $queryRaw,
    $executeRaw,
  } as unknown as PrismaService;
  return { prisma, upsert, $executeRaw, $queryRaw };
}

describe('formatRagSnippet', () => {
  it('collapses whitespace and cuts long content with an ellipsis', () => {
    expect(formatRagSnippet('  um\n\n dois\tTrês ')).toBe('um dois Três');
    const long = formatRagSnippet('a'.repeat(500));
    expect(long).toHaveLength(420);
    expect(long.endsWith('...')).toBe(true);
  });
});

describe('DevkitRagRepository.syncChunks', () => {
  it('stays in memory when there is no database', async () => {
    await expect(
      new DevkitRagRepository().syncChunks([chunk(768)]),
    ).resolves.toBe('memory-hybrid');
  });

  it('writes the vector column only with pgvector and a 768-dim embedding', async () => {
    const withVector = createPrisma(true);
    await expect(
      new DevkitRagRepository(withVector.prisma).syncChunks([
        chunk(768),
        { ...chunk(3), chunkIndex: 1 },
      ]),
    ).resolves.toBe('pgvector-hybrid');
    expect(withVector.upsert).toHaveBeenCalledTimes(2);
    expect(withVector.$executeRaw).toHaveBeenCalledTimes(1);

    const withoutVector = createPrisma(false);
    await expect(
      new DevkitRagRepository(withoutVector.prisma).syncChunks([chunk(768)]),
    ).resolves.toBe('fts-hybrid');
    expect(withoutVector.$executeRaw).not.toHaveBeenCalled();
  });

  it('falls back to memory and logs when the database fails', async () => {
    const { prisma, upsert } = createPrisma(true);
    upsert.mockRejectedValue(new RangeError('pool exhausted'));
    const logger = { warn: jest.fn() };

    await expect(
      new DevkitRagRepository(
        prisma,
        logger as unknown as StructuredLoggerService,
      ).syncChunks([chunk(768)]),
    ).resolves.toBe('memory-hybrid');
    expect(logger.warn).toHaveBeenCalledWith(
      { event: 'devkit.rag.sync_fallback', reason: 'RangeError' },
      'DevkitRagRepository',
    );
  });
});

describe('DevkitRagRepository.queryPgVectorHybrid', () => {
  it('maps rows to hybrid sources with a short snippet and a rounded score', async () => {
    const { prisma, $queryRaw } = createPrisma(true);
    $queryRaw.mockResolvedValue([
      {
        sourcePath: 'docs/02.md',
        title: 'API',
        section: 'Sessões',
        content: 'texto   da\nseção',
        score: 0.0327868852,
      },
    ]);

    await expect(
      new DevkitRagRepository(prisma).queryPgVectorHybrid('sessão', [0.1], 4),
    ).resolves.toEqual([
      {
        sourcePath: 'docs/02.md',
        title: 'API',
        section: 'Sessões',
        snippet: 'texto da seção',
        matchType: 'hybrid',
        score: 0.0328,
      },
    ]);
  });

  it('returns nothing without a database or when the query fails', async () => {
    await expect(
      new DevkitRagRepository().queryPgVectorHybrid('x', [0.1], 4),
    ).resolves.toEqual([]);

    const { prisma, $queryRaw } = createPrisma(true);
    $queryRaw.mockRejectedValue(new Error('no vector extension'));
    const logger = { warn: jest.fn() };
    await expect(
      new DevkitRagRepository(
        prisma,
        logger as unknown as StructuredLoggerService,
      ).queryPgVectorHybrid('x', [0.1], 4),
    ).resolves.toEqual([]);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'devkit.rag.query_fallback',
        detail: expect.stringContaining('no vector extension') as unknown,
      }),
      'DevkitRagRepository',
    );
  });

  it('orders the vector branch by distance before LIMIT so HNSW can be used', async () => {
    const { prisma, $queryRaw } = createPrisma(true);
    $queryRaw.mockResolvedValue([]);

    await new DevkitRagRepository(prisma).queryPgVectorHybrid('x', [0.1], 4);

    const calls = $queryRaw.mock.calls as unknown[][];
    const sql = (calls[0]?.[0] as readonly string[]).join('?');
    expect(sql).toMatch(/ORDER BY "embeddingVec" <=> \?::vector\s+LIMIT \?/);
    expect(sql).toMatch(/ORDER BY r\s+LIMIT \?/);
  });
});
