import { ConflictException, NotFoundException } from '@nestjs/common';
import { formatUnknownError } from '@covenant/shared';
import { DevkitThreadStatus } from '@prisma/client';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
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

async function settleBudgetSafely(params: {
  readonly securityService: DevkitAgentSecurityService;
  readonly logger: StructuredLoggerService;
  readonly accountId: string;
  readonly threadId: string;
  readonly reservedTokens: number;
  readonly actualTokensUsed: number;
}): Promise<void> {
  if (params.reservedTokens <= 0) return;
  try {
    await params.securityService.settleDailyBudget(
      params.accountId,
      params.reservedTokens,
      params.actualTokensUsed,
    );
  } catch (error: unknown) {
    params.logger.warn(
      {
        event: 'DEVKIT_BUDGET_SETTLE_FAILED',
        threadId: params.threadId,
        reservedTokens: params.reservedTokens,
        actualTokensUsed: params.actualTokensUsed,
        error: formatUnknownError(error),
      },
      'DevkitTurnClaim',
    );
  }
}

export async function runWithClaimedDevkitThread<T>(params: {
  readonly accountId: string;
  readonly thread: PersistedDevkitThreadDetail;
  readonly expectedStatuses: readonly DevkitThreadStatus[];
  readonly threadRepository: DevkitThreadRepository;
  readonly securityService: DevkitAgentSecurityService;
  readonly logger: StructuredLoggerService;
  readonly executeTurn: (
    claimed: PersistedDevkitThreadDetail,
  ) => Promise<DevkitOrchestratorOutcome>;
  readonly persistOutcome: (
    claimed: PersistedDevkitThreadDetail,
    claimToken: string,
    outcome: DevkitOrchestratorOutcome,
  ) => Promise<T>;
}): Promise<T> {
  const claim = await params.threadRepository.claimThreadForTurn({
    accountId: params.accountId,
    threadId: params.thread.id,
    expectedStatuses: params.expectedStatuses,
    expectedUpdatedAt: params.thread.updatedAt,
  });
  if (!claim) {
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
    const outcome = await params.executeTurn(claim.thread);
    actualTokensUsed = outcome.tokensUsed;
    const result = await params.persistOutcome(
      claim.thread,
      claim.claimToken,
      outcome,
    );
    persisted = true;
    return result;
  } finally {
    await settleBudgetSafely({
      securityService: params.securityService,
      logger: params.logger,
      accountId: params.accountId,
      threadId: claim.thread.id,
      reservedTokens,
      actualTokensUsed,
    });
    if (!persisted) {
      await params.threadRepository.releaseThreadClaim({
        accountId: params.accountId,
        threadId: claim.thread.id,
        claimToken: claim.claimToken,
      });
    }
  }
}
