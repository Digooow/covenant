import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DevkitThreadStatus } from '@prisma/client';
import { CryptoService } from '../../common/security/crypto.service';
import type { AuditTrailService } from '../../common/telemetry/audit-trail.service';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { DevkitAgentSecurityService } from './devkit-agent-security.service';
import {
  DevkitAgentService,
  type DevkitAgentService as DevkitAgentServiceType,
} from './devkit-agent.service';
import type { DevkitLangGraphOrchestrator } from './devkit-langgraph.orchestrator';
import type {
  DevkitThreadRepository,
  PersistedDevkitThreadDetail,
  UpdateDevkitThreadStateParams,
} from './devkit-thread.repository';

describe('DevkitAgentService', () => {
  const accountId = '550e8400-e29b-41d4-a716-446655440010';
  const threadId = '550e8400-e29b-41d4-a716-446655440200';

  function createHarness() {
    const now = new Date('2026-11-29T12:00:00.000Z');
    const threadRow: PersistedDevkitThreadDetail = {
      id: threadId,
      title: 'Auditoria GLB',
      status: DevkitThreadStatus.IDLE,
      provider: 'deterministic-fallback',
      modelName: 'gemini-2.5-flash',
      promptVersion: 'devkit-graph-v1',
      lastNode: null,
      totalTokensUsed: 0,
      pendingApproval: null,
      messages: [],
      createdAt: now,
      updatedAt: now,
    };

    let activeClaimToken: string | null = null;
    const threadRepository = {
      createThread: jest.fn(() => Promise.resolve(threadRow)),
      findOwnedThread: jest.fn((ownerId: string, id: string) =>
        Promise.resolve(
          ownerId === accountId && id === threadId ? threadRow : null,
        ),
      ),
      claimThreadForTurn: jest.fn(
        (params: {
          readonly accountId: string;
          readonly threadId: string;
          readonly expectedStatuses: readonly DevkitThreadStatus[];
          readonly expectedUpdatedAt: Date;
        }) => {
          if (
            activeClaimToken !== null ||
            params.accountId !== accountId ||
            params.threadId !== threadId ||
            !params.expectedStatuses.includes(threadRow.status) ||
            params.expectedUpdatedAt.getTime() !== threadRow.updatedAt.getTime()
          ) {
            return Promise.resolve(null);
          }
          activeClaimToken = 'claim-token-1';
          return Promise.resolve({
            thread: { ...threadRow },
            claimToken: activeClaimToken,
          });
        },
      ),
      releaseThreadClaim: jest.fn((params: { readonly claimToken: string }) => {
        if (params.claimToken === activeClaimToken) {
          activeClaimToken = null;
        }
        return Promise.resolve();
      }),
      listOwnedThreads: jest.fn(() =>
        Promise.resolve({ items: [threadRow], total: 1 }),
      ),
      updateThreadState: jest.fn((params: UpdateDevkitThreadStateParams) => {
        if (params.claimToken !== activeClaimToken) {
          return Promise.reject(new ConflictException('stale claim token'));
        }
        activeClaimToken = null;
        return Promise.resolve({
          ...threadRow,
          status: params.status,
          lastNode: params.lastNode,
          totalTokensUsed: params.totalTokensUsed,
          pendingApproval:
            params.pendingApproval as PersistedDevkitThreadDetail['pendingApproval'],
          messages:
            params.messages as unknown as PersistedDevkitThreadDetail['messages'],
        });
      }),
      deleteOwnedThread: jest.fn((ownerId: string, id: string) =>
        Promise.resolve(ownerId === accountId && id === threadId),
      ),
    } as unknown as DevkitThreadRepository;

    const orchestrator = {
      getRuntimeSnapshot: jest.fn(() =>
        Promise.resolve({
          provider: 'deterministic-fallback' as const,
          modelName: 'gemini-2.5-flash',
          checkpointerMode: 'memory' as const,
          mcpTransport: 'in-memory' as const,
          tools: [
            {
              name: 'inspect_glb_asset',
              title: 'Inspect GLB',
              description: 'Inspect GLB asset.',
              requiresApproval: false,
            },
          ],
          resources: ['covenant://devkit/architecture'],
          resourceDetails: [],
          promptTemplates: [],
          rag: {
            enabled: true,
            backend: 'memory-hybrid' as const,
            embeddingMode: 'deterministic-lexical' as const,
            chunkCount: 12,
            sourceCount: 4,
          },
        }),
      ),
      runTurn: jest.fn(() =>
        Promise.resolve({
          status: 'COMPLETED' as const,
          assistantText: 'GLB validado com sucesso.',
          provider: 'deterministic-fallback' as const,
          modelName: 'deterministic-router-v1',
          lastNode: 'agent_planner',
          tokensUsed: 120,
          toolTraces: [
            {
              toolName: 'inspect_glb_asset',
              status: 'executed' as const,
              durationMs: 12,
              summary: 'meshCount=2',
            },
          ],
          ragSources: [],
          pendingApproval: null,
        }),
      ),
      resumeTurn: jest.fn(() =>
        Promise.resolve({
          status: 'COMPLETED' as const,
          assistantText: 'Retomado após aprovação.',
          provider: 'deterministic-fallback' as const,
          modelName: 'deterministic-router-v1',
          lastNode: 'agent_planner',
          tokensUsed: 60,
          toolTraces: [],
          ragSources: [],
          pendingApproval: null,
        }),
      ),
      deleteThreadCheckpoints: jest.fn(() => Promise.resolve()),
    } as unknown as DevkitLangGraphOrchestrator;

    const securityService = {
      dailyTokenBudget: 120_000,
      assertSafeDevkitPrompt: jest.fn((p: string) => p.trim()),
      scrubPromptPii: jest.fn((p: string) => p.trim()),
      sanitizeAgentOutput: jest.fn((p: string) => p.trim()),
      getDailyTokensRemaining: jest.fn(() => Promise.resolve(120_000)),
      reserveDailyBudget: jest.fn(() =>
        Promise.resolve({ reserved: 4000, remaining: 116_000 }),
      ),
      settleDailyBudget: jest.fn(() => Promise.resolve(119_880)),
    } as unknown as DevkitAgentSecurityService;

    const logger = {
      log: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    } as unknown as StructuredLoggerService;

    const auditTrail = {
      record: jest.fn(() => Promise.resolve()),
    } as unknown as AuditTrailService;

    const crypto = {
      sha256Hex: jest.fn((value: string) => `hash_${value}`),
    } as unknown as CryptoService;

    const service: DevkitAgentServiceType = new DevkitAgentService(
      threadRepository,
      orchestrator,
      securityService,
      logger,
      crypto,
      auditTrail,
    );

    return {
      service,
      threadRow,
      threadRepository,
      securityService,
      logger,
      auditTrail,
      orchestrator,
    };
  }

  it('creates thread, runs prompt, records audit trail without prompt PII, and returns catalog', async () => {
    const { service, auditTrail } = createHarness();
    const catalog = await service.getCatalog(accountId);
    expect(catalog.dailyTokenBudget).toBe(120_000);
    expect(catalog.tools).toHaveLength(1);

    const detail = await service.runPrompt({
      accountId,
      actorRole: 'PLAYER',
      input: {
        prompt: 'Inspecionar adventurer-male.glb',
        preferredTool: 'inspect_glb_asset',
        aiConsentAccepted: true,
      },
      traceId: 'trace-1',
    });

    expect(detail.status).toBe('COMPLETED');
    expect(detail.totalTokensUsed).toBe(120);
    expect(detail.messages).toHaveLength(2);
    expect(auditTrail.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'devkit.agent.run',
        outcome: 'SUCCESS',
      }),
    );
  });

  it('blocks IDOR access to another account thread and rejects prompts while awaiting approval', async () => {
    const { service, threadRow } = createHarness();
    await expect(
      service.getThread('550e8400-e29b-41d4-a716-446655449999', threadId),
    ).rejects.toThrow(NotFoundException);

    (threadRow as { status: DevkitThreadStatus }).status =
      DevkitThreadStatus.AWAITING_APPROVAL;
    await expect(
      service.runPrompt({
        accountId,
        actorRole: 'PLAYER',
        input: {
          threadId,
          prompt: 'Novo prompt bloqueado',
          preferredTool: 'auto',
          aiConsentAccepted: true,
        },
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects concurrent runPrompt calls, logs failed budget settle, and releases by claimToken', async () => {
    const { service, orchestrator, securityService, logger, threadRepository } =
      createHarness();

    let releaseTurn!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseTurn = resolve;
    });
    (orchestrator.runTurn as jest.Mock).mockImplementationOnce(async () => {
      await gate;
      return {
        status: 'COMPLETED',
        assistantText: 'OK',
        provider: 'deterministic-fallback',
        modelName: 'deterministic-router-v1',
        lastNode: 'agent_planner',
        tokensUsed: 120,
        toolTraces: [],
        ragSources: [],
        pendingApproval: null,
      };
    });

    const first = service.runPrompt({
      accountId,
      actorRole: 'PLAYER',
      input: {
        threadId,
        prompt: 'Primeira execução',
        preferredTool: 'auto',
        aiConsentAccepted: true,
      },
    });
    const second = service.runPrompt({
      accountId,
      actorRole: 'PLAYER',
      input: {
        threadId,
        prompt: 'Execução concorrente',
        preferredTool: 'auto',
        aiConsentAccepted: true,
      },
    });

    await expect(second).rejects.toThrow(ConflictException);
    releaseTurn();
    await expect(first).resolves.toMatchObject({ status: 'COMPLETED' });

    (orchestrator.runTurn as jest.Mock).mockRejectedValueOnce(
      new Error('gemini-timeout'),
    );
    (securityService.settleDailyBudget as jest.Mock).mockRejectedValueOnce(
      new Error('redis-down'),
    );
    await expect(
      service.runPrompt({
        accountId,
        actorRole: 'PLAYER',
        input: {
          threadId,
          prompt: 'Falha após reserva',
          preferredTool: 'auto',
          aiConsentAccepted: true,
        },
      }),
    ).rejects.toThrow('gemini-timeout');

    expect(securityService.settleDailyBudget).toHaveBeenLastCalledWith(
      accountId,
      4000,
      0,
    );
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'DEVKIT_BUDGET_SETTLE_FAILED' }),
      'DevkitTurnClaim',
    );
    expect(threadRepository.releaseThreadClaim).toHaveBeenCalledWith({
      accountId,
      threadId,
      claimToken: 'claim-token-1',
    });
  });
});
