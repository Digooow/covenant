import type { AIMessage, BaseMessage } from '@langchain/core/messages';
import type { StructuredToolInterface } from '@langchain/core/tools';
import {
  ChatGoogleGenerativeAI,
  GoogleGenerativeAIEmbeddings,
} from '@langchain/google-genai';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  DevkitAgentProvider,
  DevkitPreferredTool,
} from '@covenant/shared';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import {
  TELEMETRY_METRICS_PORT,
  type TelemetryMetricsPort,
} from '../../common/telemetry/telemetry.port';
import type { ApiEnvConfig } from '../../config/env.schema';
import { DevkitDeterministicChatModel } from './devkit-deterministic-model.util';
import {
  RAG_EMBEDDING_DIMENSIONS,
  computeDeterministicHashEmbedding,
  normalizeVector,
  runWithTimeout,
} from './devkit-rag-embedding.util';

export interface DevkitToolCapableModel {
  invoke(
    input: BaseMessage[],
    options?: Record<string, unknown>,
  ): Promise<AIMessage>;
}

const DETERMINISTIC_ROUTER_MODEL = 'deterministic-router-v1';

@Injectable()
export class DevkitLlmFactoryService {
  private readonly providerMode: 'auto' | 'gemini' | 'deterministic';
  private readonly geminiApiKey: string;
  private readonly geminiModel: string;
  private readonly geminiEmbeddingModel: string;
  private readonly maxOutputTokens: number;
  private readonly aiTimeoutMs: number;

  constructor(
    config: ConfigService<ApiEnvConfig, true>,
    @Optional() private readonly logger?: StructuredLoggerService,
    @Optional()
    @Inject(TELEMETRY_METRICS_PORT)
    private readonly telemetry?: TelemetryMetricsPort,
  ) {
    this.providerMode = config.get('AI_PROVIDER_MODE', { infer: true });
    this.geminiApiKey = config.get('GEMINI_API_KEY', { infer: true }).trim();
    this.geminiModel = config.get('GEMINI_MODEL', { infer: true });
    this.geminiEmbeddingModel = config.get('GEMINI_EMBEDDING_MODEL', {
      infer: true,
    });
    this.maxOutputTokens = config.get('AI_MAX_OUTPUT_TOKENS', { infer: true });
    this.aiTimeoutMs = config.get('AI_TIMEOUT_MS', { infer: true });
  }

  getActiveProviderMeta(): {
    readonly provider: DevkitAgentProvider;
    readonly modelName: string;
  } {
    const useGemini = this.shouldUseGemini();
    return {
      provider: useGemini ? 'gemini' : 'deterministic-fallback',
      modelName: useGemini ? this.geminiModel : DETERMINISTIC_ROUTER_MODEL,
    };
  }

  getActiveEmbeddingMeta(): {
    readonly embeddingMode: 'gemini' | 'deterministic-lexical';
    readonly modelName: string;
  } {
    const useGemini = this.shouldUseGemini();
    return {
      embeddingMode: useGemini ? 'gemini' : 'deterministic-lexical',
      modelName: useGemini ? this.geminiEmbeddingModel : 'hash-ngram-768',
    };
  }

  createToolBoundModel(
    tools: StructuredToolInterface[],
    preferredTool: DevkitPreferredTool,
  ): {
    readonly provider: DevkitAgentProvider;
    readonly modelName: string;
    readonly runnable: DevkitToolCapableModel;
  } {
    const meta = this.getActiveProviderMeta();
    const fallbackRunnable = new DevkitDeterministicChatModel(
      preferredTool,
    ).bindTools();

    if (meta.provider !== 'gemini') {
      return {
        provider: meta.provider,
        modelName: meta.modelName,
        runnable: fallbackRunnable,
      };
    }

    const chatModel = new ChatGoogleGenerativeAI({
      apiKey: this.geminiApiKey,
      model: this.geminiModel,
      temperature: 0.2,
      maxOutputTokens: this.maxOutputTokens,
    });
    const geminiRunnable = chatModel.bindTools(tools);

    return {
      provider: meta.provider,
      modelName: meta.modelName,
      runnable: {
        invoke: (messages, options) =>
          this.invokeResilientGemini(
            geminiRunnable,
            fallbackRunnable,
            messages,
            options,
          ),
      },
    };
  }

  async embedDocuments(texts: readonly string[]): Promise<{
    readonly vectors: readonly number[][];
    readonly modelName: string;
    readonly usedFallback: boolean;
  }> {
    if (texts.length === 0 || !this.shouldUseGemini()) {
      return {
        vectors: texts.map((t) => computeDeterministicHashEmbedding(t)),
        modelName: 'hash-ngram-768',
        usedFallback: true,
      };
    }

    try {
      const embedder = this.createGeminiEmbeddings();
      const vectors = await runWithTimeout(
        embedder.embedDocuments([...texts]),
        this.aiTimeoutMs,
        'Timeout ao gerar embeddings no Google Gemini.',
      );
      return {
        vectors: vectors.map((v) =>
          normalizeVector(v.slice(0, RAG_EMBEDDING_DIMENSIONS)),
        ),
        modelName: this.geminiEmbeddingModel,
        usedFallback: false,
      };
    } catch (error) {
      this.warnEmbeddingFallback('documents', error);
      return {
        vectors: texts.map((t) => computeDeterministicHashEmbedding(t)),
        modelName: 'hash-ngram-768',
        usedFallback: true,
      };
    }
  }

  async embedQuery(text: string): Promise<{
    readonly vector: readonly number[];
    readonly usedFallback: boolean;
  }> {
    if (!this.shouldUseGemini()) {
      return {
        vector: computeDeterministicHashEmbedding(text),
        usedFallback: true,
      };
    }
    try {
      const embedder = this.createGeminiEmbeddings();
      const raw = await runWithTimeout(
        embedder.embedQuery(text),
        this.aiTimeoutMs,
        'Timeout ao gerar embedding de consulta no Google Gemini.',
      );
      return {
        vector: normalizeVector(raw.slice(0, RAG_EMBEDDING_DIMENSIONS)),
        usedFallback: false,
      };
    } catch (error) {
      this.warnEmbeddingFallback('query', error);
      return {
        vector: computeDeterministicHashEmbedding(text),
        usedFallback: true,
      };
    }
  }

  /**
   * O embedding de hash vive em outro espaço vetorial: sem este aviso, a busca
   * do RAG piorava em silêncio quando o Gemini falhava.
   */
  private warnEmbeddingFallback(
    kind: 'documents' | 'query',
    error: unknown,
  ): void {
    this.logger?.warn(
      {
        event: 'devkit.rag.embedding_fallback',
        kind,
        reason: error instanceof Error ? error.name : 'unknown_error',
      },
      DevkitLlmFactoryService.name,
    );
  }

  private shouldUseGemini(): boolean {
    return (
      this.providerMode === 'gemini' ||
      (this.providerMode === 'auto' && this.geminiApiKey.length > 0)
    );
  }

  private createGeminiEmbeddings(): GoogleGenerativeAIEmbeddings {
    return new GoogleGenerativeAIEmbeddings({
      apiKey: this.geminiApiKey,
      model: this.geminiEmbeddingModel,
      outputDimensionality: RAG_EMBEDDING_DIMENSIONS,
    });
  }

  private async invokeResilientGemini(
    geminiRunnable: DevkitToolCapableModel,
    fallbackRunnable: DevkitToolCapableModel,
    messages: BaseMessage[],
    options?: Record<string, unknown>,
  ): Promise<AIMessage> {
    const started = Date.now();
    try {
      const reply = await runWithTimeout(
        geminiRunnable.invoke(messages, options),
        this.aiTimeoutMs,
        `Timeout (${this.aiTimeoutMs}ms) ao aguardar resposta do Google Gemini.`,
      );
      this.telemetry?.recordAiExecution?.({
        stage: 'llm',
        outcome: 'ok',
        durationMs: Date.now() - started,
        fallback: false,
        provider: 'gemini',
      });
      return reply;
    } catch (error) {
      this.telemetry?.recordAiExecution?.({
        stage: 'llm',
        outcome: this.providerMode === 'auto' ? 'ok' : 'error',
        durationMs: Date.now() - started,
        fallback: this.providerMode === 'auto',
        provider: 'gemini',
      });
      if (this.providerMode !== 'auto') {
        throw error;
      }
      this.logger?.warn(
        {
          event: 'llm.gemini_degraded_to_fallback',
          reason: error instanceof Error ? error.message : 'unknown',
        },
        DevkitLlmFactoryService.name,
      );
      return fallbackRunnable.invoke(messages, options);
    }
  }
}
