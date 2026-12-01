import { describe, expect, it } from 'vitest';
import { PRIVACY_CONSENT_VERSION, PrivacyConsentSchema } from './auth.schemas';
import {
  DEVKIT_AGENT_PROMPT_VERSION,
  DevkitAgentCatalogResponseSchema,
  DevkitAgentThreadDetailSchema,
  ResumeDevkitAgentApprovalSchema,
  RunDevkitAgentInputSchema,
} from './devkit-agent.schemas';
import { ROLE_DEFAULT_SCOPES } from './rbac.schemas';

describe('devkit agent shared schemas', () => {
  it('enforces devkit:run scope for players/moderators/admins only', () => {
    expect(ROLE_DEFAULT_SCOPES.VISITOR.includes('devkit:run')).toBe(false);
    expect(ROLE_DEFAULT_SCOPES.PLAYER.includes('devkit:run')).toBe(true);
    expect(ROLE_DEFAULT_SCOPES.MODERATOR.includes('devkit:run')).toBe(true);
    expect(ROLE_DEFAULT_SCOPES.ADMIN.includes('devkit:run')).toBe(true);
  });

  it('validates RunDevkitAgentInputSchema and ResumeDevkitAgentApprovalSchema strictly', () => {
    expect(
      RunDevkitAgentInputSchema.safeParse({
        prompt: 'Audite os tokens HUD --game-* e o contraste WCAG AA no Covenant',
        preferredTool: 'audit_hud_tokens_and_contrast',
        aiConsentAccepted: true,
      }).success,
    ).toBe(true);

    expect(
      RunDevkitAgentInputSchema.safeParse({
        prompt: 'x',
        aiConsentAccepted: true,
      }).success,
    ).toBe(false);

    expect(
      RunDevkitAgentInputSchema.safeParse({
        prompt: 'Simular física Havok',
        aiConsentAccepted: false,
      }).success,
    ).toBe(false);

    expect(
      RunDevkitAgentInputSchema.safeParse({
        prompt: 'Simular física Havok',
        aiConsentAccepted: true,
        unexpectedKey: 'blocked',
      }).success,
    ).toBe(false);

    expect(
      ResumeDevkitAgentApprovalSchema.safeParse({
        approved: true,
        note: 'Aprovado pelo mantenedor',
        aiConsentAccepted: true,
      }).success,
    ).toBe(true);
  });

  it('validates catalog, thread detail, and LGPD AI opt-in consent', () => {
    expect(
      DevkitAgentCatalogResponseSchema.safeParse({
        provider: 'gemini',
        modelName: 'gemini-2.5-flash',
        checkpointerMode: 'postgres',
        promptVersion: DEVKIT_AGENT_PROMPT_VERSION,
        mcpTransport: 'in-memory',
        dailyTokenBudget: 120_000,
        dailyTokensRemaining: 118_500,
        tools: [
          {
            name: 'simulate_havok_physics',
            title: 'Simulate Havok',
            description: 'Compute jump apex and Havok snippet.',
            requiresApproval: false,
          },
        ],
        resources: ['covenant://devkit/architecture'],
      }).success,
    ).toBe(true);

    expect(
      DevkitAgentThreadDetailSchema.safeParse({
        threadId: '550e8400-e29b-41d4-a716-446655440099',
        title: 'Auditoria GLB',
        status: 'AWAITING_APPROVAL',
        provider: 'deterministic-fallback',
        modelName: 'gemini-2.5-flash',
        promptVersion: DEVKIT_AGENT_PROMPT_VERSION,
        lastNode: 'approval_gate',
        totalTokensUsed: 420,
        pendingApproval: {
          interruptId: 'int-1',
          toolName: 'run_workspace_check',
          reason: 'Execução de script allowlisted exige confirmação humana.',
          argsPreview: { check: 'typecheck:web' },
          requestedAt: new Date().toISOString(),
        },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        messages: [
          {
            id: 'msg-1',
            role: 'user',
            content: 'Rode typecheck:web',
            createdAt: new Date().toISOString(),
          },
        ],
        mcpToolsAvailable: ['run_workspace_check'],
      }).success,
    ).toBe(true);

    const consentWithAi = PrivacyConsentSchema.parse({
      version: PRIVACY_CONSENT_VERSION,
      essential: true,
      functionalPreferences: true,
      optionalTelemetry: false,
      aiAssistantOptIn: true,
      updatedAt: new Date().toISOString(),
    });
    expect(consentWithAi.aiAssistantOptIn).toBe(true);
  });
});
