import { ConflictException, NotFoundException } from '@nestjs/common';
import { DevkitThreadStatus } from '@prisma/client';
import type { DevkitAgentSecurityService } from './devkit-agent-security.service';
import type {
  DevkitLangGraphOrchestrator,
  DevkitOrchestratorOutcome,
} from './devkit-langgraph.orchestrator';
import { buildDevkitThreadTitle } from './devkit-thread.mapper';
import type {
  DevkitThreadRepository,
  PersistedDevkitThreadDetail,
} from './devkit-thread.repository';

export const RUNNABLE_THREAD_STATUSES: readonly DevkitThreadStatus[] = [
  DevkitThreadStatus.IDLE,
  DevkitThreadStatus.COMPLETED,
  DevkitThreadStatus.REJECTED,
  DevkitThreadStatus.FAILED,
];

const THREAD_CONCURRENT_MSG =
  'Esta thread já está processando outra requisição simultânea.';

export async function resolveOrCreateDevkitThread(params: {
  readonly accountId: string;
  readonly threadId: string | undefined;
  readonly safePrompt: string;
  readonly notFoundMessage: string;
  readonly threadRepository: DevkitThreadRepository;
  readonly orchestrator: DevkitLangGraphOrchestrator;
}): Promise<PersistedDevkitThreadDetail> {
  if (params.threadId) {
    const existing = await params.threadRepository.findOwnedThread(
      params.accountId,
      params.threadId,
    );
    if (!existing) {
      throw new NotFoundException(params.notFoundMessage);
    }
    return existing;
  }

  const runtime = await params.orchestrator.getRuntimeSnapshot();
  return params.threadRepository.createThread({
    accountId: params.accountId,
    title: buildDevkitThreadTitle(params.safePrompt),
    provider: runtime.provider,
    modelName: runtime.modelName,
    initialMessages: [],
  });
}

export async function runWithClaimedDevkitThread<T>(params: {
  readonly accountId: string;
  readonly thread: PersistedDevkitThreadDetail;
  readonly expectedStatuses: readonly DevkitThreadStatus[];
  readonly threadRepository: DevkitThreadRepository;
  readonly securityService: DevkitAgentSecurityService;
  readonly executeTurn: (
    claimed: PersistedDevkitThreadDetail,
  ) => Promise<DevkitOrchestratorOutcome>;
  readonly persistOutcome: (
    claimed: PersistedDevkitThreadDetail,
    outcome: DevkitOrchestratorOutcome,
  ) => Promise<T>;
}): Promise<T> {
  const claimed = await params.threadRepository.claimThreadForTurn({
    accountId: params.accountId,
    threadId: params.thread.id,
    expectedStatuses: params.expectedStatuses,
    expectedUpdatedAt: params.thread.updatedAt,
  });
  if (!claimed) {
    throw new ConflictException(THREAD_CONCURRENT_MSG);
  }

  let reservedTokens = 0;
  let actualTokensUsed = 0;
  let persisted = false;
  try {
    const budget = await params.securityService.reserveDailyBudget(
      params.accountId,
    );
    reservedTokens = budget.reserved;
    const outcome = await params.executeTurn(claimed);
    actualTokensUsed = outcome.tokensUsed;
    const result = await params.persistOutcome(claimed, outcome);
    persisted = true;
    return result;
  } finally {
    if (reservedTokens > 0) {
      await params.securityService
        .settleDailyBudget(params.accountId, reservedTokens, actualTokensUsed)
        .catch(() => undefined);
    }
    if (!persisted) {
      await params.threadRepository.releaseThreadClaim({
        accountId: params.accountId,
        threadId: claimed.id,
        restoreLastNode: params.thread.lastNode,
      });
    }
  }
}
