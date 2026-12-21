import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { DEVKIT_AGENT_PROMPT_VERSION } from '@covenant/shared';
import { firstValueFrom } from 'rxjs';
import { DevkitAgentApiClient } from './devkit-agent-api.client';

const THREAD_ID = '550e8400-e29b-41d4-a716-446655440900';
const NOW = '2026-12-20T12:00:00.000Z';

const SAMPLE_CATALOG = {
  provider: 'gemini' as const,
  modelName: 'gemini-2.5-flash',
  checkpointerMode: 'postgres' as const,
  promptVersion: DEVKIT_AGENT_PROMPT_VERSION,
  mcpTransport: 'stdio' as const,
  dailyTokenBudget: 120_000,
  dailyTokensRemaining: 118_000,
  tools: [],
  resources: [],
  resourceDetails: [],
  rag: {
    enabled: true,
    backend: 'pgvector-hybrid' as const,
    embeddingMode: 'gemini' as const,
    chunkCount: 10,
    sourceCount: 3,
  },
};

const SAMPLE_THREAD = {
  threadId: THREAD_ID,
  title: 'Teste',
  status: 'COMPLETED' as const,
  provider: 'gemini' as const,
  modelName: 'gemini-2.5-flash',
  promptVersion: DEVKIT_AGENT_PROMPT_VERSION,
  lastNode: 'agent_planner',
  totalTokensUsed: 12,
  pendingApproval: null,
  createdAt: NOW,
  updatedAt: NOW,
  mcpToolsAvailable: [],
  messages: [],
};

describe('DevkitAgentApiClient', () => {
  let client: DevkitAgentApiClient;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    client = TestBed.inject(DevkitAgentApiClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('calls catalog, threads, get, run, resume, and delete endpoints safely', async () => {
    const catP = firstValueFrom(client.getCatalog());
    httpMock.expectOne('/api/v1/devkit-agent/catalog').flush(SAMPLE_CATALOG);
    await expect(catP).resolves.toMatchObject({ provider: 'gemini' });

    const listP = firstValueFrom(client.listThreads(5, 10));
    httpMock
      .expectOne('/api/v1/devkit-agent/threads?limit=5&offset=10')
      .flush({ items: [], total: 0, limit: 5, offset: 10 });
    await expect(listP).resolves.toMatchObject({ total: 0 });

    const getP = firstValueFrom(client.getThread('a/b'));
    httpMock.expectOne('/api/v1/devkit-agent/threads/a%2Fb').flush(SAMPLE_THREAD);
    await expect(getP).resolves.toMatchObject({ threadId: THREAD_ID });

    const runP = firstValueFrom(
      client.runPrompt({
        prompt: 'Simular pulo',
        preferredTool: 'auto',
        aiConsentAccepted: true,
      }),
    );
    const runReq = httpMock.expectOne('/api/v1/devkit-agent/runs');
    expect(runReq.request.method).toBe('POST');
    runReq.flush(SAMPLE_THREAD);
    await runP;

    const resumeP = firstValueFrom(
      client.resumeApproval(THREAD_ID, {
        approved: true,
        note: 'ok',
        aiConsentAccepted: true,
      }),
    );
    const resumeReq = httpMock.expectOne(`/api/v1/devkit-agent/threads/${THREAD_ID}/resume`);
    expect(resumeReq.request.method).toBe('POST');
    resumeReq.flush(SAMPLE_THREAD);
    await resumeP;

    const delP = firstValueFrom(client.deleteThread(THREAD_ID));
    const delReq = httpMock.expectOne(`/api/v1/devkit-agent/threads/${THREAD_ID}`);
    expect(delReq.request.method).toBe('DELETE');
    delReq.flush({ deleted: true, threadId: THREAD_ID });
    await expect(delP).resolves.toEqual({ deleted: true, threadId: THREAD_ID });
  });

  it('rejects invalid catalog responses at Zod boundary', async () => {
    const promise = firstValueFrom(client.getCatalog());
    httpMock.expectOne('/api/v1/devkit-agent/catalog').flush({ provider: 'unknown' });
    await expect(promise).rejects.toThrow();
  });
});
