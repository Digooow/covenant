import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  DEVKIT_AGENT_PROMPT_VERSION,
  type DevkitAgentCatalogResponse,
  type DevkitAgentThreadDetail,
} from '@covenant/shared';
import { AuthStore } from '../../core/stores/auth.store';
import { createAccountFixture } from '../../testing/test-fixtures.spec-helper';
import { DevkitAgentPageComponent } from './devkit-agent-page.component';
import { DevkitAgentStore } from './services/devkit-agent.store';

function clearConsentCookie(): void {
  document.cookie = 'covenant_consent=; Path=/; Max-Age=0';
}

const SAMPLE_CATALOG: DevkitAgentCatalogResponse = {
  provider: 'gemini',
  modelName: 'gemini-2.5-flash',
  checkpointerMode: 'postgres',
  promptVersion: DEVKIT_AGENT_PROMPT_VERSION,
  mcpTransport: 'in-memory',
  dailyTokenBudget: 120_000,
  dailyTokensRemaining: 119_500,
  tools: [
    {
      name: 'simulate_havok_physics',
      title: 'Simulate Havok Physics',
      description: 'Computes jump apex and physics aggregate snippet.',
      requiresApproval: false,
    },
    {
      name: 'run_workspace_check',
      title: 'Run Workspace Check',
      description: 'Executes allowlisted workspace check.',
      requiresApproval: true,
    },
  ],
  resources: ['covenant://devkit/architecture'],
  resourceDetails: [
    {
      uri: 'covenant://devkit/architecture',
      name: 'devkit-architecture',
      title: 'Game Devkit Architecture',
      description: 'Engine stack and CSP rules.',
    },
  ],
  rag: {
    enabled: true,
    backend: 'memory-hybrid',
    embeddingMode: 'deterministic-lexical',
    chunkCount: 18,
    sourceCount: 5,
  },
};

function makeThreadDetail(
  status: DevkitAgentThreadDetail['status'],
  withApproval = false,
): DevkitAgentThreadDetail {
  const now = '2026-11-29T12:00:00.000Z';
  return {
    threadId: '550e8400-e29b-41d4-a716-446655440500',
    title: 'Simulação Havok',
    status,
    provider: 'gemini',
    modelName: 'gemini-2.5-flash',
    promptVersion: DEVKIT_AGENT_PROMPT_VERSION,
    lastNode: withApproval ? 'approval_gate' : 'agent_planner',
    totalTokensUsed: 180,
    pendingApproval: withApproval
      ? {
          interruptId: 'int-1',
          toolName: 'run_workspace_check',
          reason: 'Requer aprovação humana.',
          argsPreview: { check: 'typecheck:mcp' },
          pendingCalls: [
            {
              toolName: 'run_workspace_check',
              argsPreview: { check: 'typecheck:mcp' },
              requiresApproval: true,
            },
          ],
          requestedAt: now,
        }
      : null,
    createdAt: now,
    updatedAt: now,
    messages: [
      {
        id: 'm1',
        role: 'user',
        content: 'Simule Havok',
        createdAt: now,
      },
      {
        id: 'm2',
        role: 'assistant',
        content: withApproval ? 'Aguardando aprovação.' : 'CAPSULE simulada.',
        toolCalls: withApproval
          ? []
          : [
              {
                toolName: 'simulate_havok_physics',
                status: 'executed',
                durationMs: 14,
                summary: 'jumpApexHeightM=2.088',
              },
            ],
        ragSources: withApproval
          ? []
          : [
              {
                sourcePath: 'docs/27-guia-langchain-e-langgraph.md',
                title: 'Guia LangChain e LangGraph',
                section: 'Checkpointer',
                snippet: 'PostgresSaver persiste o grafo.',
                matchType: 'hybrid',
                score: 0.0328,
              },
            ],
        createdAt: now,
      },
    ],
    mcpToolsAvailable: ['simulate_havok_physics', 'run_workspace_check'],
  };
}

describe('DevkitAgentPageComponent & DevkitAgentStore', () => {
  beforeEach(async () => {
    clearConsentCookie();
    await TestBed.configureTestingModule({
      imports: [DevkitAgentPageComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  afterEach(() => {
    clearConsentCookie();
  });

  it('loads catalog/threads when authenticated, enforces LGPD opt-in, runs prompt, and resolves HITL', () => {
    const httpMock = TestBed.inject(HttpTestingController);
    const auth = TestBed.inject(AuthStore);
    auth.login({ email: 'kael@covenant.dev', password: 'Password1234!' });
    httpMock.expectOne('/api/v1/auth/login').flush({
      authenticated: true,
      sessionState: 'AUTHENTICATED',
      mfaMethods: [],
      expiresInSec: 900,
      account: createAccountFixture(),
    });

    const fixture = TestBed.createComponent(DevkitAgentPageComponent);
    const store = TestBed.inject(DevkitAgentStore);
    fixture.detectChanges();

    httpMock.expectOne('/api/v1/devkit-agent/catalog').flush(SAMPLE_CATALOG);
    httpMock
      .expectOne('/api/v1/devkit-agent/threads?limit=20&offset=0')
      .flush({ items: [], total: 0, limit: 20, offset: 0 });
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('Google Gemini');
    expect(host.textContent).toContain('PostgreSQL');
    expect(host.textContent).toContain('memory-hybrid');
    expect(host.textContent).toContain('covenant://devkit/architecture');

    store.sendPrompt('Simule Havok', 'simulate_havok_physics');
    expect(store.mutationError()).toContain('LGPD');

    store.setAiConsent(true);
    store.sendPrompt('Rode check MCP', 'run_workspace_check');
    const runReq = httpMock.expectOne('/api/v1/devkit-agent/runs');
    expect(runReq.request.method).toBe('POST');
    runReq.flush(makeThreadDetail('AWAITING_APPROVAL', true));
    httpMock.expectOne('/api/v1/devkit-agent/catalog').flush(SAMPLE_CATALOG);
    httpMock
      .expectOne('/api/v1/devkit-agent/threads?limit=20&offset=0')
      .flush({ items: [], total: 0, limit: 20, offset: 0 });
    fixture.detectChanges();

    expect(host.querySelector('.devkit-hitl-card')).not.toBeNull();

    store.resolveApproval(true, 'Aprovado');
    const resumeReq = httpMock.expectOne(
      '/api/v1/devkit-agent/threads/550e8400-e29b-41d4-a716-446655440500/resume',
    );
    expect(resumeReq.request.body).toEqual({
      approved: true,
      note: 'Aprovado',
      aiConsentAccepted: true,
    });
    resumeReq.flush(makeThreadDetail('COMPLETED', false));
    httpMock.expectOne('/api/v1/devkit-agent/catalog').flush(SAMPLE_CATALOG);
    httpMock
      .expectOne('/api/v1/devkit-agent/threads?limit=20&offset=0')
      .flush({ items: [], total: 0, limit: 20, offset: 0 });
    fixture.detectChanges();

    expect(host.querySelector('.devkit-hitl-card')).toBeNull();
    expect(host.textContent).toContain('CAPSULE simulada.');
    httpMock.verify();
  });
});
