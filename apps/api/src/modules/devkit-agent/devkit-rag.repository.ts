import { Injectable, Optional } from '@nestjs/common';
import type { DevkitRagSource, DevkitRagStatus } from '@covenant/shared';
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

export function formatRagSnippet(content: string): string {
  const clean = content.replaceAll(/\s+/g, ' ').trim();
  return clean.length <= MAX_SNIPPET_CHARS
    ? clean
    : `${clean.slice(0, MAX_SNIPPET_CHARS - 3)}...`;
}

@Injectable()
export class DevkitRagRepository {
  constructor(@Optional() private readonly prisma?: PrismaService) {}

  async syncChunks(
    records: readonly RagChunkEntity[],
  ): Promise<DevkitRagStatus['backend']> {
    const delegate = this.prisma?.devkitKnowledgeChunk;
    if (!delegate || typeof this.prisma?.$queryRaw !== 'function') {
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
    } catch {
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
      const rows = await this.prisma.$queryRawUnsafe<
        ReadonlyArray<{
          readonly sourcePath: string;
          readonly title: string;
          readonly section: string;
          readonly content: string;
          readonly score: number;
        }>
      >(
        `WITH vec AS (
           SELECT id, ROW_NUMBER() OVER (ORDER BY "embeddingVec" <=> $1::vector) AS r
           FROM "DevkitKnowledgeChunk"
           WHERE "embeddingVec" IS NOT NULL
           LIMIT 12
         ),
         fts AS (
           SELECT id, ROW_NUMBER() OVER (ORDER BY ts_rank_cd(to_tsvector('simple', coalesce("title",'') || ' ' || coalesce("section",'') || ' ' || coalesce("content",'')), plainto_tsquery('simple', $2)) DESC) AS r
           FROM "DevkitKnowledgeChunk"
           WHERE to_tsvector('simple', coalesce("title",'') || ' ' || coalesce("section",'') || ' ' || coalesce("content",'')) @@ plainto_tsquery('simple', $2)
           LIMIT 12
         )
         SELECT c."sourcePath", c."title", c."section", c."content",
           (COALESCE(1.0 / (60.0 + vec.r), 0) + COALESCE(1.0 / (60.0 + fts.r), 0))::float8 AS score
         FROM "DevkitKnowledgeChunk" c
         LEFT JOIN vec ON vec.id = c.id
         LEFT JOIN fts ON fts.id = c.id
         WHERE vec.id IS NOT NULL OR fts.id IS NOT NULL
         ORDER BY score DESC
         LIMIT $3`,
        vecLiteral,
        query,
        topK,
      );
      return rows.map((row) => ({
        sourcePath: row.sourcePath,
        title: row.title,
        section: row.section,
        snippet: formatRagSnippet(row.content),
        matchType: 'hybrid',
        score: Number(Number(row.score).toFixed(4)),
      }));
    } catch {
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
      await this.prisma.$executeRawUnsafe(
        'UPDATE "DevkitKnowledgeChunk" SET "embeddingVec" = $1::vector WHERE "sourcePath" = $2 AND "chunkIndex" = $3',
        formatPgVectorLiteral(rec.embedding),
        rec.sourcePath,
        rec.chunkIndex,
      );
    }
  }
}
