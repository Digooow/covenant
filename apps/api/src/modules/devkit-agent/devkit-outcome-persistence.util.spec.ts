import { DevkitThreadStatus } from '@prisma/client';
import type { CryptoService } from '../../common/security/crypto.service';
import type { AuditTrailService } from '../../common/telemetry/audit-trail.service';
import type { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { TelemetryMetricsPort } from '../../common/telemetry/telemetry.port';
import type { DevkitAgentSecurityService } from './devkit-agent-security.service';
import type { DevkitLangGraphOrchestrator } from './devkit-langgraph.orchestrator';
import { persistAndAuditDevkitOutcome } from './devkit-outcome-persistence.util';
import type {
  DevkitThreadRepository,
  PersistedDevkitThreadDetail,
} from './devkit-thread.repository';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const THREAD_ID = '550e8400-e29b-41d4-a716-446655440010';

describe('persistAndAuditDevkitOutcome', () => {
  it('sanitizes assistant output, caps history at 60 messages, forwards claimToken, and audits', async () => {
    const existingMessages = Array.from({ length: 60 }, (_, idx) => ({
      id: `550e8400-e29b-41d4-a716-${String(idx).padStart(12, '0')}`,
      role: 'user' as const,
      content: `msg-${idx}`,
      createdAt: NOW.toISOString(),
    }));
    const existing: PersistedDevkitThreadDetail = {
      id: THREAD_ID,
      title: 'Audit',
      status: DevkitThreadStatus.IDLE,
      provider: 'deterministic-fallback',
      modelName: 'gemini-2.5-flash',
      promptVersion: 'v1',
      lastNode: null,
      totalTokensUsed: 10,
      pendingApproval: null,
      messages: existingMessages,
      createdAt: NOW,
      updatedAt: NOW,
    };

    const updateThreadState = jest.fn((args: { messages: unknown[] }) =>
      Promise.resolve({
        ...existing,
        status: DevkitThreadStatus.COMPLETED,
        totalTokensUsed: 25,
        messages: args.messages,
      }),
    );
    const recordAudit = jest.fn().mockResolvedValue(undefined);
    const recordBusinessDevkitRun = jest.fn();

    const detail = await persistAndAuditDevkitOutcome(
      {
        threadRepository: {
          updateThreadState,
        } as unknown as DevkitThreadRepository,
        orchestrator: {
          getRuntimeSnapshot: jest.fn().mockResolvedValue({
            tools: [{ name: 'run_workspace_check' }],
          }),
        } as unknown as DevkitLangGraphOrchestrator,
        securityService: {
          sanitizeAgentOutput: (raw: string) =>
            raw.replaceAll('TOKEN', '[MASKED]'),
        } as unknown as DevkitAgentSecurityService,
        logger: { log: jest.fn() } as unknown as StructuredLoggerService,
        crypto: {
          sha256Hex: () => '0123456789abcdef',
        } as unknown as CryptoService,
        auditTrail: { record: recordAudit } as unknown as AuditTrailService,
        telemetry: {
          recordBusinessDevkitRun,
        } as unknown as TelemetryMetricsPort,
      },
      {
        accountId: 'acc-1',
        actorRole: 'ADMIN',
        existing,
        claimToken: 'claim-123',
        leadingMessage: {
          id: '550e8400-e29b-41d4-a716-446655440999',
          role: 'user',
          content: 'latest',
          createdAt: NOW.toISOString(),
        },
        outcome: {
          status: DevkitThreadStatus.COMPLETED,
          provider: 'deterministic-fallback',
          modelName: 'gemini-2.5-flash',
          lastNode: 'done',
          assistantText: 'done TOKEN',
          tokensUsed: 15,
          toolTraces: [],
          ragSources: [],
          pendingApproval: null,
        },
        action: 'devkit.run',
        traceId: null,
      },
    );

    expect(updateThreadState).toHaveBeenCalledWith(
      expect.objectContaining({
        claimToken: 'claim-123',
        totalTokensUsed: 25,
      }),
    );
    const sentMessages = (
      updateThreadState.mock.calls[0]?.[0] as {
        messages: Array<{ content: string }>;
      }
    ).messages;
    expect(sentMessages).toHaveLength(60);
    expect(sentMessages.at(-1)?.content).toBe('done [MASKED]');
    expect(recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'devkit.run', outcome: 'SUCCESS' }),
    );
    expect(recordBusinessDevkitRun).toHaveBeenCalledWith('COMPLETED');
    expect(detail.mcpToolsAvailable).toEqual(['run_workspace_check']);
  });
});
