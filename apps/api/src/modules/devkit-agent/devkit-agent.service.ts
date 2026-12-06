import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  TELEMETRY_METRICS_PORT,
  type TelemetryMetricsPort,
} from '../../common/telemetry/telemetry.port';
import {
  DEVKIT_AGENT_PROMPT_VERSION,
  type DevkitAgentCatalogResponse,
  DevkitAgentCatalogResponseSchema,
  type DevkitAgentMessage,
  type DevkitAgentThreadDetail,
  type DevkitAgentThreadListResponse,
  DevkitAgentThreadListResponseSchema,
  type ListDevkitThreadsQuery,
  type ResumeDevkitAgentApprovalInput,
  type RunDevkitAgentInput,
  type AccountRole,
} from '@covenant/shared';
import { CryptoService } from '../../common/security/crypto.service';
import { AuditTrailService } from '../../common/telemetry/audit-trail.service';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import { DevkitAgentSecurityService } from './devkit-agent-security.service';
import {
  DevkitLangGraphOrchestrator,
  type DevkitOrchestratorOutcome,
} from './devkit-langgraph.orchestrator';
import {
  buildDevkitOutcomeTelemetry,
  buildDevkitThreadTitle,
  buildSanitizedAssistantMessage,
  createSystemOrUserMessage,
  mapDevkitThreadDetail,
  mapDevkitThreadSummary,
  parseDevkitMessages,
} from './devkit-thread.mapper';
import {
  DevkitThreadRepository,
  type PersistedDevkitThreadDetail,
} from './devkit-thread.repository';

const THREAD_NOT_FOUND_MSG = 'Thread do Assistente Devkit não encontrada.';

@Injectable()
export class DevkitAgentService {
  constructor(
    private readonly threadRepository: DevkitThreadRepository,
    private readonly orchestrator: DevkitLangGraphOrchestrator,
    private readonly securityService: DevkitAgentSecurityService,
    private readonly logger: StructuredLoggerService,
    private readonly crypto: CryptoService,
    @Optional() private readonly auditTrail?: AuditTrailService,
    @Optional()
    @Inject(TELEMETRY_METRICS_PORT)
    private readonly telemetry?: TelemetryMetricsPort,
  ) {}

  async getCatalog(accountId: string): Promise<DevkitAgentCatalogResponse> {
    const [runtime, dailyTokensRemaining] = await Promise.all([
      this.orchestrator.getRuntimeSnapshot(),
      this.securityService.getDailyTokensRemaining(accountId),
    ]);

    return DevkitAgentCatalogResponseSchema.parse({
      provider: runtime.provider,
      modelName: runtime.modelName,
      checkpointerMode: runtime.checkpointerMode,
      promptVersion: DEVKIT_AGENT_PROMPT_VERSION,
      mcpTransport: runtime.mcpTransport,
      dailyTokenBudget: this.securityService.dailyTokenBudget,
      dailyTokensRemaining,
      tools: runtime.tools,
      resources: runtime.resources,
      resourceDetails: runtime.resourceDetails,
      promptTemplates: runtime.promptTemplates,
      rag: runtime.rag,
    });
  }

  async listThreads(
    accountId: string,
    query: ListDevkitThreadsQuery,
  ): Promise<DevkitAgentThreadListResponse> {
    const result = await this.threadRepository.listOwnedThreads(
      accountId,
      query.limit,
      query.offset,
    );
    return DevkitAgentThreadListResponseSchema.parse({
      items: result.items.map((row) => mapDevkitThreadSummary(row)),
      total: result.total,
      limit: query.limit,
      offset: query.offset,
    });
  }

  async getThread(
    accountId: string,
    threadId: string,
  ): Promise<DevkitAgentThreadDetail> {
    const [row, runtime] = await Promise.all([
      this.threadRepository.findOwnedThread(accountId, threadId),
      this.orchestrator.getRuntimeSnapshot(),
    ]);
    if (!row) {
      throw new NotFoundException(THREAD_NOT_FOUND_MSG);
    }
    return mapDevkitThreadDetail(
      row,
      runtime.tools.map((item) => item.name),
    );
  }

  async runPrompt(params: {
    readonly accountId: string;
    readonly actorRole: AccountRole;
    readonly input: RunDevkitAgentInput;
    readonly traceId?: string | null;
  }): Promise<DevkitAgentThreadDetail> {
    const safePrompt = this.securityService.assertSafeDevkitPrompt(
      params.input.prompt,
    );
    await this.securityService.assertWithinDailyBudget(params.accountId);
    const activeThread = await this.resolveOrCreateThread(
      params.accountId,
      params.input.threadId,
      safePrompt,
    );
    if (activeThread.status === 'AWAITING_APPROVAL') {
      throw new BadRequestException(
        'Esta thread aguarda aprovação humana pendente antes de aceitar um novo prompt.',
      );
    }
    const userMsg = createSystemOrUserMessage('user', safePrompt);
    const outcome = await this.orchestrator.runTurn({
      threadId: activeThread.id,
      prompt: safePrompt,
      preferredTool: params.input.preferredTool,
    });
    const assistantMsg = buildSanitizedAssistantMessage(outcome, (raw) =>
      this.securityService.sanitizeAgentOutput(raw),
    );
    return this.persistAndAuditOutcome({
      accountId: params.accountId,
      actorRole: params.actorRole,
      existing: activeThread,
      appendedMessages: [userMsg, assistantMsg],
      outcome,
      action: 'devkit.agent.run',
      traceId: params.traceId ?? null,
    });
  }

  async resumeApproval(params: {
    readonly accountId: string;
    readonly actorRole: AccountRole;
    readonly threadId: string;
    readonly input: ResumeDevkitAgentApprovalInput;
    readonly traceId?: string | null;
  }): Promise<DevkitAgentThreadDetail> {
    const existing = await this.threadRepository.findOwnedThread(
      params.accountId,
      params.threadId,
    );
    if (!existing) {
      throw new NotFoundException(THREAD_NOT_FOUND_MSG);
    }
    if (existing.status !== 'AWAITING_APPROVAL') {
      throw new BadRequestException(
        'Esta thread não possui aprovação humana pendente para retomar.',
      );
    }
    await this.securityService.assertWithinDailyBudget(params.accountId);

    const safeNote = params.input.note
      ? this.securityService.scrubPromptPii(params.input.note)
      : undefined;
    const outcome = await this.orchestrator.resumeTurn({
      threadId: existing.id,
      approved: params.input.approved,
      ...(safeNote ? { note: safeNote } : {}),
    });

    const decisionMsg = createSystemOrUserMessage(
      'system',
      params.input.approved
        ? 'Operador aprovou a execução da ferramenta MCP sensível.'
        : 'Operador rejeitou a execução da ferramenta MCP sensível.',
    );
    const assistantMsg = buildSanitizedAssistantMessage(outcome, (raw) =>
      this.securityService.sanitizeAgentOutput(raw),
    );

    return this.persistAndAuditOutcome({
      accountId: params.accountId,
      actorRole: params.actorRole,
      existing,
      appendedMessages: [decisionMsg, assistantMsg],
      outcome,
      action: 'devkit.agent.resume',
      traceId: params.traceId ?? null,
    });
  }

  async deleteThread(params: {
    readonly accountId: string;
    readonly actorRole: AccountRole;
    readonly threadId: string;
    readonly traceId?: string | null;
  }): Promise<{ readonly deleted: true; readonly threadId: string }> {
    const removed = await this.threadRepository.deleteOwnedThread(
      params.accountId,
      params.threadId,
    );
    if (!removed) {
      throw new NotFoundException(THREAD_NOT_FOUND_MSG);
    }
    await this.orchestrator.deleteThreadCheckpoints(params.threadId);
    await this.auditTrail?.record({
      actorAccountId: params.accountId,
      actorRole: params.actorRole,
      action: 'devkit.agent.delete',
      resource: `devkit_thread:${params.threadId}`,
      outcome: 'SUCCESS',
      traceId: params.traceId ?? null,
    });
    return { deleted: true, threadId: params.threadId };
  }

  private async resolveOrCreateThread(
    accountId: string,
    threadId: string | undefined,
    safePrompt: string,
  ): Promise<PersistedDevkitThreadDetail> {
    if (threadId) {
      const existing = await this.threadRepository.findOwnedThread(
        accountId,
        threadId,
      );
      if (!existing) {
        throw new NotFoundException(THREAD_NOT_FOUND_MSG);
      }
      return existing;
    }

    const runtime = await this.orchestrator.getRuntimeSnapshot();
    return this.threadRepository.createThread({
      accountId,
      title: buildDevkitThreadTitle(safePrompt),
      provider: runtime.provider,
      modelName: runtime.modelName,
      initialMessages: [],
    });
  }

  private async persistAndAuditOutcome(params: {
    readonly accountId: string;
    readonly actorRole: AccountRole;
    readonly existing: PersistedDevkitThreadDetail;
    readonly appendedMessages: readonly DevkitAgentMessage[];
    readonly outcome: DevkitOrchestratorOutcome;
    readonly action: string;
    readonly traceId: string | null;
  }): Promise<DevkitAgentThreadDetail> {
    const mergedMessages = [
      ...parseDevkitMessages(params.existing.messages),
      ...params.appendedMessages,
    ].slice(-60);

    const updated = await this.threadRepository.updateThreadState({
      accountId: params.accountId,
      threadId: params.existing.id,
      status: params.outcome.status,
      provider: params.outcome.provider,
      modelName: params.outcome.modelName,
      lastNode: params.outcome.lastNode,
      totalTokensUsed:
        params.existing.totalTokensUsed + params.outcome.tokensUsed,
      pendingApproval: params.outcome.pendingApproval,
      messages: mergedMessages,
    });

    await this.securityService.recordTokenUsage(
      params.accountId,
      params.outcome.tokensUsed,
    );

    const outcomeMeta = buildDevkitOutcomeTelemetry({
      action: params.action,
      accountHash: this.crypto.sha256Hex(params.accountId).slice(0, 12),
      thread: updated,
      outcome: params.outcome,
    });
    this.logger.log(outcomeMeta.logPayload, 'DevkitAgentService');
    await this.auditTrail?.record({
      actorAccountId: params.accountId,
      actorRole: params.actorRole,
      action: params.action,
      resource: `devkit_thread:${updated.id}`,
      outcome: 'SUCCESS',
      traceId: params.traceId,
      metadata: outcomeMeta.auditMetadata,
    });
    this.telemetry?.recordBusinessDevkitRun?.(updated.status);
    const runtime = await this.orchestrator.getRuntimeSnapshot();
    return mapDevkitThreadDetail(
      updated,
      runtime.tools.map((item) => item.name),
    );
  }
}
