import { randomUUID } from 'node:crypto';
import {
  type DevkitAgentMessage,
  DevkitAgentMessageSchema,
  DevkitAgentProviderSchema,
  type DevkitAgentThreadDetail,
  DevkitAgentThreadDetailSchema,
  type DevkitAgentThreadSummary,
  DevkitAgentThreadSummarySchema,
  type DevkitPendingApproval,
  DevkitPendingApprovalSchema,
  type DevkitToolCallTrace,
} from '@covenant/shared';
import type { DevkitOrchestratorOutcome } from './devkit-langgraph.orchestrator';
import type {
  PersistedDevkitThreadDetail,
  PersistedDevkitThreadSummary,
} from './devkit-thread.repository';

export function parsePendingApproval(
  raw: unknown,
): DevkitPendingApproval | null {
  if (!raw) {
    return null;
  }
  const parsed = DevkitPendingApprovalSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function parseDevkitMessages(raw: unknown): DevkitAgentMessage[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .map((entry) => DevkitAgentMessageSchema.safeParse(entry))
    .filter((res) => res.success)
    .map((res) => res.data);
}

export function buildDevkitThreadTitle(prompt: string): string {
  const clean = prompt.trim().replaceAll(/\s+/g, ' ');
  return clean.length <= 72 ? clean : `${clean.slice(0, 69)}...`;
}

export function mapDevkitThreadSummary(
  row: PersistedDevkitThreadSummary,
): DevkitAgentThreadSummary {
  const parsedProvider = DevkitAgentProviderSchema.safeParse(row.provider);
  return DevkitAgentThreadSummarySchema.parse({
    threadId: row.id,
    title: row.title,
    status: row.status,
    provider: parsedProvider.success
      ? parsedProvider.data
      : 'deterministic-fallback',
    modelName: row.modelName,
    promptVersion: row.promptVersion,
    lastNode: row.lastNode,
    totalTokensUsed: row.totalTokensUsed,
    pendingApproval: parsePendingApproval(row.pendingApproval),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

export function mapDevkitThreadDetail(
  row: PersistedDevkitThreadDetail,
  mcpToolsAvailable: readonly string[],
): DevkitAgentThreadDetail {
  return DevkitAgentThreadDetailSchema.parse({
    ...mapDevkitThreadSummary(row),
    messages: parseDevkitMessages(row.messages),
    mcpToolsAvailable: [...mcpToolsAvailable],
  });
}

export function createSystemOrUserMessage(
  role: 'user' | 'system',
  content: string,
): DevkitAgentMessage {
  return {
    id: randomUUID(),
    role,
    content,
    createdAt: new Date().toISOString(),
  };
}

export function buildSanitizedAssistantMessage(
  outcome: DevkitOrchestratorOutcome,
  sanitizeFn: (raw: string) => string,
): DevkitAgentMessage {
  const sanitizedText = sanitizeFn(
    outcome.assistantText || 'Execução do grafo LangGraph concluída.',
  );
  const sanitizedTraces: DevkitToolCallTrace[] = outcome.toolTraces.map(
    (trace) => ({
      ...trace,
      summary: sanitizeFn(trace.summary),
    }),
  );
  const sanitizedSources = outcome.ragSources.map((src) => ({
    ...src,
    snippet: sanitizeFn(src.snippet).slice(0, 600),
  }));

  return {
    id: randomUUID(),
    role: 'assistant',
    content: sanitizedText,
    ...(sanitizedTraces.length > 0 ? { toolCalls: sanitizedTraces } : {}),
    ...(sanitizedSources.length > 0 ? { ragSources: sanitizedSources } : {}),
    createdAt: new Date().toISOString(),
  };
}

export function buildDevkitOutcomeTelemetry(params: {
  readonly action: string;
  readonly accountHash: string;
  readonly thread: {
    readonly id: string;
    readonly status: string;
    readonly provider: string;
    readonly modelName: string;
  };
  readonly outcome: DevkitOrchestratorOutcome;
}) {
  return {
    logPayload: {
      event: params.action,
      threadId: params.thread.id,
      accountHash: params.accountHash,
      status: params.thread.status,
      provider: params.thread.provider,
      tokensUsed: params.outcome.tokensUsed,
      toolsCount: params.outcome.toolTraces.length,
    },
    auditMetadata: {
      provider: params.thread.provider,
      modelName: params.thread.modelName,
      status: params.thread.status,
      tokensUsed: params.outcome.tokensUsed,
    },
  };
}
