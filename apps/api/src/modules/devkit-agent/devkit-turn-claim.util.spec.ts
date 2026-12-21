import { ConflictException, NotFoundException } from '@nestjs/common';
import { DevkitThreadStatus } from '@prisma/client';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { DevkitAgentSecurityService } from './devkit-agent-security.service';
import type {
  DevkitLangGraphOrchestrator,
  DevkitOrchestratorOutcome,
} from './devkit-langgraph.orchestrator';
import type {
  DevkitThreadRepository,
  PersistedDevkitThreadDetail,
} from './devkit-thread.repository';
import {
  RUNNABLE_THREAD_STATUSES,
  resolveOrCreateDevkitThread,
  runWithClaimedDevkitThread,
} from './devkit-turn-claim.util';

const THREAD: PersistedDevkitThreadDetail = {
  id: '550e8400-e29b-41d4-a716-446655440010',
  title: 'Check repo',
  status: DevkitThreadStatus.IDLE,
  provider: 'deterministic-fallback',
  modelName: 'gemini-2.5-flash',
  promptVersion: 'devkit-graph-v1',
  lastNode: null,
  totalTokensUsed: 0,
  pendingApproval: null,
  messages: [],
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
  updatedAt: new Date('2026-12-01T00:00:00.000Z'),
};

const OUTCOME: DevkitOrchestratorOutcome = {
  status: DevkitThreadStatus.COMPLETED,
  provider: 'deterministic-fallback',
  modelName: 'gemini-2.5-flash',
  lastNode: 'done',
  assistantText: 'ok',
  tokensUsed: 15,
  toolTraces: [],
  ragSources: [],
  pendingApproval: null,
};

describe('devkit-turn-claim.util', () => {
  it('resolves owned thread, throws when missing, and creates a new thread when omitted', async () => {
    const repo = {
      findOwnedThread: jest
        .fn()
        .mockResolvedValueOnce(THREAD)
        .mockResolvedValueOnce(null),
      createThread: jest.fn().mockResolvedValue(THREAD),
    } as unknown as jest.Mocked<DevkitThreadRepository>;
    const orchestrator = {
      getRuntimeSnapshot: jest.fn().mockResolvedValue({
        provider: 'deterministic-fallback',
        modelName: 'gemini-2.5-flash',
        tools: [],
      }),
    } as unknown as DevkitLangGraphOrchestrator;

    await expect(
      resolveOrCreateDevkitThread({
        accountId: 'acc-1',
        threadId: THREAD.id,
        safePrompt: 'hi',
        notFoundMessage: 'missing',
        threadRepository: repo,
        orchestrator,
      }),
    ).resolves.toBe(THREAD);

    await expect(
      resolveOrCreateDevkitThread({
        accountId: 'acc-1',
        threadId: THREAD.id,
        safePrompt: 'hi',
        notFoundMessage: 'missing',
        threadRepository: repo,
        orchestrator,
      }),
    ).rejects.toThrow(NotFoundException);

    await resolveOrCreateDevkitThread({
      accountId: 'acc-1',
      threadId: undefined,
      safePrompt: 'Nova conversa sobre testes',
      notFoundMessage: 'missing',
      threadRepository: repo,
      orchestrator,
    });
    expect(repo.createThread).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Nova conversa sobre testes' }),
    );
  });

  it('rejects concurrent claim and releases fencing token on execution failure', async () => {
    const repo = {
      claimThreadForTurn: jest
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ thread: THREAD, claimToken: 'tok-1' }),
      releaseThreadClaim: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<DevkitThreadRepository>;
    const securityService = {
      reserveDailyBudget: jest.fn().mockResolvedValue({ reserved: 100 }),
      settleDailyBudget: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<DevkitAgentSecurityService>;
    const logger = { warn: jest.fn() } as unknown as StructuredLoggerService;

    await expect(
      runWithClaimedDevkitThread({
        accountId: 'acc-1',
        thread: THREAD,
        expectedStatuses: RUNNABLE_THREAD_STATUSES,
        threadRepository: repo,
        securityService,
        logger,
        executeTurn: () => Promise.resolve(OUTCOME),
        persistOutcome: () => Promise.resolve('ok'),
      }),
    ).rejects.toThrow(ConflictException);

    await expect(
      runWithClaimedDevkitThread({
        accountId: 'acc-1',
        thread: THREAD,
        expectedStatuses: RUNNABLE_THREAD_STATUSES,
        threadRepository: repo,
        securityService,
        logger,
        executeTurn: () => Promise.reject(new Error('llm down')),
        persistOutcome: () => Promise.resolve('ok'),
      }),
    ).rejects.toThrow('llm down');

    expect(securityService.settleDailyBudget).toHaveBeenCalledWith(
      'acc-1',
      100,
      0,
    );
    expect(repo.releaseThreadClaim).toHaveBeenCalledWith({
      accountId: 'acc-1',
      threadId: THREAD.id,
      claimToken: 'tok-1',
    });
  });

  it('logs budget settlement errors without discarding a persisted outcome', async () => {
    const repo = {
      claimThreadForTurn: jest
        .fn()
        .mockResolvedValue({ thread: THREAD, claimToken: 'tok-2' }),
      releaseThreadClaim: jest.fn(),
    } as unknown as jest.Mocked<DevkitThreadRepository>;
    const securityService = {
      reserveDailyBudget: jest.fn().mockResolvedValue({ reserved: 50 }),
      settleDailyBudget: jest.fn().mockRejectedValue(new Error('redis down')),
    } as unknown as jest.Mocked<DevkitAgentSecurityService>;
    const warn = jest.fn();

    const result = await runWithClaimedDevkitThread({
      accountId: 'acc-1',
      thread: THREAD,
      expectedStatuses: RUNNABLE_THREAD_STATUSES,
      threadRepository: repo,
      securityService,
      logger: { warn } as unknown as StructuredLoggerService,
      executeTurn: () => Promise.resolve(OUTCOME),
      persistOutcome: () => Promise.resolve('persisted'),
    });

    expect(result).toBe('persisted');
    expect(repo.releaseThreadClaim).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'DEVKIT_BUDGET_SETTLE_FAILED' }),
      'DevkitTurnClaim',
    );
  });
});
