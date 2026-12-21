import { DevkitThreadStatus } from '@prisma/client';
import type { DevkitOrchestratorOutcome } from './devkit-langgraph.orchestrator';
import {
  buildDevkitOutcomeTelemetry,
  buildDevkitThreadTitle,
  buildSanitizedAssistantMessage,
  mapDevkitThreadSummary,
  parseDevkitMessages,
  parsePendingApproval,
} from './devkit-thread.mapper';

const NOW = new Date('2026-12-01T12:00:00.000Z');

describe('devkit-thread.mapper', () => {
  it('truncates long titles and ignores invalid approval/message payloads', () => {
    expect(buildDevkitThreadTitle('   um   dois  ')).toBe('um dois');
    const longTitle = buildDevkitThreadTitle('a'.repeat(100));
    expect(longTitle).toHaveLength(72);
    expect(longTitle.endsWith('...')).toBe(true);

    expect(parsePendingApproval(null)).toBeNull();
    expect(parsePendingApproval({ broken: true })).toBeNull();
    expect(parseDevkitMessages('not-an-array')).toEqual([]);
    expect(
      parseDevkitMessages([
        { bad: true },
        {
          id: '550e8400-e29b-41d4-a716-446655440001',
          role: 'user',
          content: 'valid',
          createdAt: NOW.toISOString(),
        },
      ]),
    ).toHaveLength(1);
  });

  it('falls back to deterministic-fallback when persisted provider is invalid', () => {
    const summary = mapDevkitThreadSummary({
      id: '550e8400-e29b-41d4-a716-446655440010',
      title: 'Thread',
      status: DevkitThreadStatus.COMPLETED,
      provider: 'unknown-provider',
      modelName: 'gemini-2.5-flash',
      promptVersion: 'v1',
      lastNode: 'done',
      totalTokensUsed: 12,
      pendingApproval: null,
      createdAt: NOW,
      updatedAt: NOW,
    });

    expect(summary.provider).toBe('deterministic-fallback');
    expect(summary.createdAt).toBe(NOW.toISOString());
  });

  it('sanitizes assistant text, traces, RAG snippets, and builds telemetry metadata', () => {
    const outcome: DevkitOrchestratorOutcome = {
      status: DevkitThreadStatus.COMPLETED,
      provider: 'deterministic-fallback',
      modelName: 'gemini-2.5-flash',
      lastNode: 'done',
      assistantText: 'secret text',
      tokensUsed: 9,
      toolTraces: [
        {
          toolName: 'check',
          summary: 'secret trace',
          durationMs: 5,
          status: 'executed',
        },
      ],
      ragSources: [
        {
          sourcePath: 'docs/01.md',
          title: 'Arch',
          section: 'Intro',
          matchType: 'hybrid',
          score: 0.9,
          snippet: 'secret '.repeat(120),
        },
      ],
      pendingApproval: null,
    };

    const message = buildSanitizedAssistantMessage(outcome, (raw) =>
      raw.replaceAll('secret', '[redacted]'),
    );
    expect(message.content).toBe('[redacted] text');
    expect(message.toolCalls?.[0]?.summary).toBe('[redacted] trace');
    expect(message.ragSources?.[0]?.snippet.length).toBeLessThanOrEqual(600);

    const telemetry = buildDevkitOutcomeTelemetry({
      action: 'devkit.run',
      accountHash: 'abcdef123456',
      thread: {
        id: 't-1',
        status: 'COMPLETED',
        provider: 'deterministic-fallback',
        modelName: 'gemini-2.5-flash',
      },
      outcome,
    });
    expect(telemetry.logPayload).toMatchObject({
      event: 'devkit.run',
      tokensUsed: 9,
      toolsCount: 1,
    });
    expect(telemetry.auditMetadata.tokensUsed).toBe(9);
  });
});
