import type {
  AccountRole,
  DevkitAgentMessage,
  DevkitAgentThreadDetail,
} from '@covenant/shared';
import type { TelemetryMetricsPort } from '../../common/telemetry/telemetry.port';
import type { CryptoService } from '../../common/security/crypto.service';
import type { AuditTrailService } from '../../common/telemetry/audit-trail.service';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { DevkitAgentSecurityService } from './devkit-agent-security.service';
import type {
  DevkitLangGraphOrchestrator,
  DevkitOrchestratorOutcome,
} from './devkit-langgraph.orchestrator';
import {
  buildDevkitOutcomeTelemetry,
  buildSanitizedAssistantMessage,
  mapDevkitThreadDetail,
  parseDevkitMessages,
} from './devkit-thread.mapper';
import type {
  DevkitThreadRepository,
  PersistedDevkitThreadDetail,
} from './devkit-thread.repository';

const MAX_PERSISTED_DEVKIT_MESSAGES = 60;

export interface DevkitOutcomePersistenceDeps {
  readonly threadRepository: DevkitThreadRepository;
  readonly orchestrator: DevkitLangGraphOrchestrator;
  readonly securityService: DevkitAgentSecurityService;
  readonly logger: StructuredLoggerService;
  readonly crypto: CryptoService;
  readonly auditTrail?: AuditTrailService;
  readonly telemetry?: TelemetryMetricsPort;
}

export interface DevkitOutcomePersistenceParams {
  readonly accountId: string;
  readonly actorRole: AccountRole;
  readonly existing: PersistedDevkitThreadDetail;
  readonly claimToken: string;
  readonly leadingMessage: DevkitAgentMessage;
  readonly outcome: DevkitOrchestratorOutcome;
  readonly action: string;
  readonly traceId: string | null;
}

export async function persistAndAuditDevkitOutcome(
  deps: DevkitOutcomePersistenceDeps,
  params: DevkitOutcomePersistenceParams,
): Promise<DevkitAgentThreadDetail> {
  const assistantMsg = buildSanitizedAssistantMessage(params.outcome, (raw) =>
    deps.securityService.sanitizeAgentOutput(raw),
  );
  const mergedMessages = [
    ...parseDevkitMessages(params.existing.messages),
    params.leadingMessage,
    assistantMsg,
  ].slice(-MAX_PERSISTED_DEVKIT_MESSAGES);

  const updated = await deps.threadRepository.updateThreadState({
    accountId: params.accountId,
    threadId: params.existing.id,
    claimToken: params.claimToken,
    status: params.outcome.status,
    provider: params.outcome.provider,
    modelName: params.outcome.modelName,
    lastNode: params.outcome.lastNode,
    totalTokensUsed:
      params.existing.totalTokensUsed + params.outcome.tokensUsed,
    pendingApproval: params.outcome.pendingApproval,
    messages: mergedMessages,
  });

  const outcomeMeta = buildDevkitOutcomeTelemetry({
    action: params.action,
    accountHash: deps.crypto.sha256Hex(params.accountId).slice(0, 12),
    thread: updated,
    outcome: params.outcome,
  });
  deps.logger.log(outcomeMeta.logPayload, 'DevkitAgentService');
  await deps.auditTrail?.record({
    actorAccountId: params.accountId,
    actorRole: params.actorRole,
    action: params.action,
    resource: `devkit_thread:${updated.id}`,
    outcome: 'SUCCESS',
    traceId: params.traceId,
    metadata: outcomeMeta.auditMetadata,
  });
  deps.telemetry?.recordBusinessDevkitRun?.(updated.status);
  const runtime = await deps.orchestrator.getRuntimeSnapshot();
  return mapDevkitThreadDetail(
    updated,
    runtime.tools.map((item) => item.name),
  );
}
