import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Inject, Injectable, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  extractMarkdownSections,
  findRepoRoot,
  listAllowlistedKnowledgeFiles,
  tokenizeSearchTerms,
} from '@covenant/mcp/server';
import type { DevkitRagSource, DevkitRagStatus } from '@covenant/shared';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import {
  TELEMETRY_METRICS_PORT,
  type TelemetryMetricsPort,
} from '../../common/telemetry/telemetry.port';
import type { ApiEnvConfig } from '../../config/env.schema';
import { DevkitLlmFactoryService } from './devkit-llm-factory.service';
import {
  computeReciprocalRankFusion,
  cosineSimilarity,
  sha256Hex,
} from './devkit-rag-embedding.util';
import {
  DevkitRagRepository,
  type RagChunkEntity,
  formatRagSnippet,
} from './devkit-rag.repository';
import { McpDevkitBridgeService } from './mcp-devkit-bridge.service';

interface RawChunkCandidate {
  readonly sourcePath: string;
  readonly title: string;
  readonly section: string;
  readonly chunkIndex: number;
  readonly content: string;
}

const MAX_CHUNK_CHARS = 1500;

function scoreLexicalChunk(
  chunk: RawChunkCandidate,
  terms: readonly string[],
  phrase: string,
): number {
  const hay = `${chunk.title} ${chunk.section} ${chunk.content}`.toLowerCase();
  const titleHay =
    `${chunk.title} ${chunk.section} ${chunk.sourcePath}`.toLowerCase();
  let score = phrase.length >= 4 && hay.includes(phrase) ? 4 : 0;
  for (const term of terms) {
    if (titleHay.includes(term)) score += 2.5;
    if (hay.includes(term)) score += 1;
  }
  return score;
}

@Injectable()
export class DevkitRagService implements OnModuleInit {
  private readonly enabled: boolean;
  private readonly isTestEnv: boolean;
  private readonly defaultTopK: number;
  private readonly repoRoot: string;
  private memoryChunks: RagChunkEntity[] = [];
  private backend: DevkitRagStatus['backend'] = 'memory-hybrid';
  private indexPromise: Promise<void> | null = null;

  constructor(
    config: ConfigService<ApiEnvConfig, true>,
    private readonly llmFactory: DevkitLlmFactoryService,
    private readonly mcpBridge: McpDevkitBridgeService,
    private readonly logger: StructuredLoggerService,
    @Optional() private readonly ragRepository?: DevkitRagRepository,
    @Optional()
    @Inject(TELEMETRY_METRICS_PORT)
    private readonly telemetry?: TelemetryMetricsPort,
  ) {
    this.enabled = config.get('RAG_ENABLED', { infer: true });
    this.isTestEnv = config.get('NODE_ENV', { infer: true }) === 'test';
    this.defaultTopK = config.get('RAG_TOP_K', { infer: true });
    this.repoRoot = findRepoRoot(process.cwd());
  }

  onModuleInit(): void {
    if (!this.enabled || this.isTestEnv) {
      return;
    }
    void this.ensureIndexed().catch((err: unknown) => {
      this.logger.warn(
        {
          event: 'rag.background_index_skipped',
          error: err instanceof Error ? err.message : 'unknown',
        },
        DevkitRagService.name,
      );
    });
  }

  getStatus(): DevkitRagStatus {
    const embMeta = this.llmFactory.getActiveEmbeddingMeta();
    const sources = new Set(this.memoryChunks.map((c) => c.sourcePath));
    return {
      enabled: this.enabled,
      backend: this.backend,
      embeddingMode: embMeta.embeddingMode,
      chunkCount: this.memoryChunks.length,
      sourceCount: sources.size,
    };
  }

  ensureIndexed(): Promise<void> {
    if (!this.enabled) {
      return Promise.resolve();
    }
    this.indexPromise ??= this.buildAndPersistIndex().catch((err) => {
      this.indexPromise = null;
      throw err;
    });
    return this.indexPromise;
  }

  async retrieve(
    query: string,
    topK = this.defaultTopK,
  ): Promise<{
    readonly sources: readonly DevkitRagSource[];
    readonly backend: DevkitRagStatus['backend'];
  }> {
    if (!this.enabled) {
      return { sources: [], backend: this.backend };
    }
    const started = Date.now();
    await this.ensureIndexed();
    if (this.memoryChunks.length === 0) {
      return { sources: [], backend: this.backend };
    }

    const limit = Math.min(Math.max(topK, 1), 12);
    const { vector: queryVec, usedFallback } =
      await this.llmFactory.embedQuery(query);
    const sqlHits =
      this.backend === 'pgvector-hybrid' && this.ragRepository
        ? await this.ragRepository.queryPgVectorHybrid(query, queryVec, limit)
        : [];
    const sources =
      sqlHits.length > 0
        ? sqlHits
        : this.queryMemoryHybrid(query, queryVec, limit);

    this.telemetry?.recordAiExecution?.({
      stage: 'rag',
      outcome: 'ok',
      durationMs: Date.now() - started,
      fallback: usedFallback,
      provider: this.backend,
    });
    return { sources, backend: this.backend };
  }

  private async buildAndPersistIndex(): Promise<void> {
    const candidates = await this.collectKnowledgeCandidates();
    if (candidates.length === 0) {
      this.memoryChunks = [];
      return;
    }

    const texts = candidates.map(
      (c) => `${c.title} | ${c.section}\n${c.content}`,
    );
    const { vectors, modelName } = await this.llmFactory.embedDocuments(texts);
    const records: RagChunkEntity[] = candidates.map((c, idx) => ({
      id: randomUUID(),
      sourcePath: c.sourcePath,
      title: c.title.slice(0, 160),
      section: c.section.slice(0, 160),
      chunkIndex: c.chunkIndex,
      content: c.content,
      contentHash: sha256Hex(c.content),
      embeddingModel: modelName,
      embedding: vectors[idx] ?? [],
    }));
    this.memoryChunks = records;
    this.backend = this.ragRepository
      ? await this.ragRepository.syncChunks(records)
      : 'memory-hybrid';
  }

  private async collectKnowledgeCandidates(): Promise<RawChunkCandidate[]> {
    const out: RawChunkCandidate[] = [];
    for (const relPath of listAllowlistedKnowledgeFiles(this.repoRoot)) {
      const raw = fs.readFileSync(path.join(this.repoRoot, relPath), 'utf8');
      const sections = relPath.endsWith('.md')
        ? extractMarkdownSections(relPath, raw)
        : [
            {
              sourcePath: relPath,
              title: 'Tokens & Configuração',
              section: relPath,
              content: raw.slice(0, MAX_CHUNK_CHARS),
            },
          ];
      sections.forEach((sec, idx) => {
        out.push({
          sourcePath: sec.sourcePath,
          title: sec.title,
          section: sec.section,
          chunkIndex: idx,
          content: sec.content.slice(0, MAX_CHUNK_CHARS),
        });
      });
    }

    const mcpResources = await this.mcpBridge
      .readAllResources()
      .catch(() => []);
    for (const res of mcpResources) {
      out.push({
        sourcePath: res.uri,
        title: `MCP Resource: ${res.title}`,
        section: res.name,
        chunkIndex: 0,
        content: res.text.slice(0, MAX_CHUNK_CHARS),
      });
    }
    return out;
  }

  private queryMemoryHybrid(
    query: string,
    queryVec: readonly number[],
    topK: number,
  ): DevkitRagSource[] {
    const terms = tokenizeSearchTerms(query);
    const phrase = query.trim().toLowerCase();

    const vectorRanked = this.memoryChunks
      .map((c) => ({
        key: `${c.sourcePath}#${c.chunkIndex}`,
        vecScore: cosineSimilarity(queryVec, c.embedding),
      }))
      .filter((entry) => entry.vecScore > 0)
      .sort((a, b) => b.vecScore - a.vecScore)
      .slice(0, 15);

    const lexicalRanked = this.memoryChunks
      .map((c) => ({
        key: `${c.sourcePath}#${c.chunkIndex}`,
        lexScore: scoreLexicalChunk(c, terms, phrase),
      }))
      .filter((entry) => entry.lexScore > 0)
      .sort((a, b) => b.lexScore - a.lexScore)
      .slice(0, 15);

    const rrf = computeReciprocalRankFusion(
      vectorRanked.map((entry) => entry.key),
      lexicalRanked.map((entry) => entry.key),
    );
    const byKey = new Map(
      this.memoryChunks.map((c) => [`${c.sourcePath}#${c.chunkIndex}`, c]),
    );
    const vecSet = new Set(vectorRanked.map((e) => e.key));
    const lexSet = new Set(lexicalRanked.map((e) => e.key));

    return Array.from(rrf.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, topK)
      .flatMap(([key, score]) => {
        const chunk = byKey.get(key);
        if (!chunk) return [];
        let matchType: DevkitRagSource['matchType'] = 'lexical';
        if (vecSet.has(key) && lexSet.has(key)) matchType = 'hybrid';
        else if (vecSet.has(key)) matchType = 'vector';
        return [
          {
            sourcePath: chunk.sourcePath,
            title: chunk.title,
            section: chunk.section,
            snippet: formatRagSnippet(chunk.content),
            matchType,
            score: Number(score.toFixed(4)),
          },
        ];
      });
  }
}
