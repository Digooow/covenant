import { Injectable, Optional } from '@nestjs/common';
import {
  type DevkitRagSource,
  type DevkitRagStatus,
  formatUnknownError,
} from '@covenant/shared';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { PrismaService } from '../../infra/prisma.service';
import { formatPgVectorLiteral } from './devkit-rag-embedding.util';

export interface RagChunkEntity {
  readonly id: string;
  readonly sourcePath: string;
  readonly title: string;
  readonly section: string;
  readonly chunkIndex: number;
  readonly content: string;
  readonly contentHash: string;
  readonly embeddingModel: string;
  readonly embedding: readonly number[];
}

const MAX_SNIPPET_CHARS = 420;
/**
 * Candidatos por ramo (vetor e FTS) antes da fusão RRF. No ramo vetorial o
 * `ORDER BY distância LIMIT` é o formato que deixa o índice HNSW ser usado.
 */
const RRF_CANDIDATES = 12;

export function formatRagSnippet(content: string): string {
  const clean = content.replaceAll(/\s+/g, ' ').trim();
  return clean.length <= MAX_SNIPPET_CHARS
    ? clean
    : `${clean.slice(0, MAX_SNIPPET_CHARS - 3)}...`;
}

@Injectable()
export class DevkitRagRepository {
  constructor(
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly logger?: StructuredLoggerService,
  ) {}

  async syncChunks(
    records: readonly RagChunkEntity[],
  ): Promise<DevkitRagStatus['backend']> {
    if (!this.prisma) {
      return 'memory-hybrid';
    }
    try {
      const extRows = await this.prisma.$queryRaw<
        ReadonlyArray<{ readonly exists: boolean }>
      >`SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') AS "exists"`;
      const hasPgVector = Boolean(extRows[0]?.exists);
      await Promise.all(
        records.map((rec) => this.upsertSingleChunk(rec, hasPgVector)),
      );
      return hasPgVector ? 'pgvector-hybrid' : 'fts-hybrid';
    } catch (error) {
      this.logger?.warn(
        {
          event: 'devkit.rag.sync_fallback',
          reason: error instanceof Error ? error.name : 'unknown_error',
        },
        'DevkitRagRepository',
      );
      return 'memory-hybrid';
    }
  }

  async queryPgVectorHybrid(
    query: string,
    queryVec: readonly number[],
    topK: number,
  ): Promise<DevkitRagSource[]> {
    if (!this.prisma) {
      return [];
    }
    try {
      const vecLiteral = formatPgVectorLiteral(queryVec);
      const rows = await this.prisma.$queryRaw<
        ReadonlyArray<{
          readonly sourcePath: string;
          readonly title: string;
          readonly section: string;
          readonly content: string;
          readonly score: number;
        }>
      >`WITH nearest AS (
           SELECT id, "embeddingVec" <=> ${vecLiteral}::vector AS distance
           FROM "DevkitKnowledgeChunk"
           WHERE "embeddingVec" IS NOT NULL
           ORDER BY "embeddingVec" <=> ${vecLiteral}::vector
           LIMIT ${RRF_CANDIDATES}
         ),
         vec AS (
           SELECT id, ROW_NUMBER() OVER (ORDER BY distance) AS r FROM nearest
         ),
         fts AS (
           SELECT id, ROW_NUMBER() OVER (ORDER BY ts_rank_cd(to_tsvector('simple', coalesce("title",'') || ' ' || coalesce("section",'') || ' ' || coalesce("content",'')), plainto_tsquery('simple', ${query})) DESC) AS r
           FROM "DevkitKnowledgeChunk"
           WHERE to_tsvector('simple', coalesce("title",'') || ' ' || coalesce("section",'') || ' ' || coalesce("content",'')) @@ plainto_tsquery('simple', ${query})
           ORDER BY r
           LIMIT ${RRF_CANDIDATES}
         )
         SELECT c."sourcePath", c."title", c."section", c."content",
           (COALESCE(1.0 / (60.0 + vec.r), 0) + COALESCE(1.0 / (60.0 + fts.r), 0))::float8 AS score
         FROM "DevkitKnowledgeChunk" c
         LEFT JOIN vec ON vec.id = c.id
         LEFT JOIN fts ON fts.id = c.id
         WHERE vec.id IS NOT NULL OR fts.id IS NOT NULL
         ORDER BY score DESC
         LIMIT ${topK}`;
      return rows.map((row) => ({
        sourcePath: row.sourcePath,
        title: row.title,
        section: row.section,
        snippet: formatRagSnippet(row.content),
        matchType: 'hybrid',
        score: Number(Number(row.score).toFixed(4)),
      }));
    } catch (error) {
      // Mantém a disponibilidade (cai para o RAG em memória), mas registra a
      // causa: sem a mensagem, uma falha de SQL ficava invisível.
      this.logger?.warn(
        {
          event: 'devkit.rag.query_fallback',
          reason: error instanceof Error ? error.name : 'unknown_error',
          detail: formatUnknownError(error),
        },
        'DevkitRagRepository',
      );
      return [];
    }
  }

  private async upsertSingleChunk(
    rec: RagChunkEntity,
    hasPgVector: boolean,
  ): Promise<void> {
    if (!this.prisma) {
      return;
    }
    await this.prisma.devkitKnowledgeChunk.upsert({
      where: {
        sourcePath_chunkIndex: {
          sourcePath: rec.sourcePath,
          chunkIndex: rec.chunkIndex,
        },
      },
      create: {
        id: rec.id,
        sourcePath: rec.sourcePath,
        title: rec.title,
        section: rec.section,
        chunkIndex: rec.chunkIndex,
        content: rec.content,
        contentHash: rec.contentHash,
        embeddingModel: rec.embeddingModel,
        embedding: [...rec.embedding],
      },
      update: {
        title: rec.title,
        section: rec.section,
        content: rec.content,
        contentHash: rec.contentHash,
        embeddingModel: rec.embeddingModel,
        embedding: [...rec.embedding],
      },
    });
    if (hasPgVector && rec.embedding.length === 768) {
      const vecLiteral = formatPgVectorLiteral(rec.embedding);
      await this.prisma
        .$executeRaw`UPDATE "DevkitKnowledgeChunk" SET "embeddingVec" = ${vecLiteral}::vector WHERE "sourcePath" = ${rec.sourcePath} AND "chunkIndex" = ${rec.chunkIndex}`;
    }
  }
}
