import type http from 'node:http';
import {
  DEVKIT_AGENT_PROMPT_VERSION,
  type DevkitAgentCatalogResponse,
  type DevkitAgentThreadDetail,
} from '@covenant/shared';

const E2E_DEVKIT_THREAD_ID = '550e8400-e29b-41d4-a716-446655440900';

const E2E_DEVKIT_CATALOG: DevkitAgentCatalogResponse = {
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
      title: 'Simulate Babylon.js + Havok Physics Preset',
      description: 'Compute jump apex and Havok PhysicsAggregate snippet.',
      requiresApproval: false,
    },
    {
      name: 'run_workspace_check',
      title: 'Run Allowlisted Workspace Check',
      description: 'Execute allowlisted verification script.',
      requiresApproval: true,
    },
  ],
  resources: ['covenant://devkit/architecture', 'covenant://devkit/design-tokens'],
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
    backend: 'pgvector-hybrid',
    embeddingMode: 'gemini',
    chunkCount: 24,
    sourceCount: 8,
  },
};

type E2eDevkitRouteParams = {
  readonly req: http.IncomingMessage;
  readonly res: http.ServerResponse;
  readonly pathname: string;
  readonly threads: Map<string, DevkitAgentThreadDetail>;
  readonly readRequestBody: (req: http.IncomingMessage) => Promise<string>;
  readonly writeJson: (
    res: http.ServerResponse,
    status: number,
    body: unknown,
    headers?: Record<string, string>,
  ) => void;
};

function buildRunDetail(prompt: string, isHitl: boolean): DevkitAgentThreadDetail {
  const now = new Date().toISOString();
  const baseFields = {
    threadId: E2E_DEVKIT_THREAD_ID,
    title: prompt.slice(0, 48),
    provider: 'gemini' as const,
    modelName: 'gemini-2.5-flash',
    promptVersion: DEVKIT_AGENT_PROMPT_VERSION,
    totalTokensUsed: 240,
    createdAt: now,
    updatedAt: now,
    mcpToolsAvailable: E2E_DEVKIT_CATALOG.tools.map((t) => t.name),
  };

  if (isHitl) {
    return {
      ...baseFields,
      status: 'AWAITING_APPROVAL',
      lastNode: 'approval_gate',
      pendingApproval: {
        interruptId: 'int-e2e-1',
        toolName: 'run_workspace_check',
        reason: 'Execução de script allowlisted exige confirmação humana (HITL).',
        argsPreview: { check: 'typecheck:mcp' },
        pendingCalls: [
          {
            toolName: 'run_workspace_check',
            argsPreview: { check: 'typecheck:mcp' },
            requiresApproval: true,
          },
        ],
        requestedAt: now,
      },
      messages: [
        { id: 'u1', role: 'user', content: prompt, createdAt: now },
        {
          id: 'a1',
          role: 'assistant',
          content: 'Pausado no checkpoint PostgreSQL aguardando aprovação humana.',
          toolCalls: [],
          ragSources: [
            {
              sourcePath: 'docs/27-guia-langchain-e-langgraph.md',
              title: 'Guia LangChain e LangGraph',
              section: 'Checkpointer HITL',
              snippet: 'PostgresSaver pausa em approval_gate.',
              matchType: 'hybrid',
              score: 0.032,
            },
          ],
          createdAt: now,
        },
      ],
    };
  }

  return {
    ...baseFields,
    status: 'COMPLETED',
    lastNode: 'agent_planner',
    pendingApproval: null,
    messages: [
      { id: 'u1', role: 'user', content: prompt, createdAt: now },
      {
        id: 'a1',
        role: 'assistant',
        content: 'Execução concluída via @covenant/mcp (simulate_havok_physics): CAPSULE.',
        toolCalls: [
          {
            toolName: 'simulate_havok_physics',
            status: 'executed',
            durationMs: 12,
            summary: 'CAPSULE jumpApexHeightM=2.088',
          },
        ],
        createdAt: now,
      },
    ],
  };
}

async function handleCreateRun(params: E2eDevkitRouteParams): Promise<boolean> {
  const raw = await params.readRequestBody(params.req);
  const body = JSON.parse(raw) as { prompt: string; preferredTool?: string };
  const detail = buildRunDetail(body.prompt, body.preferredTool === 'run_workspace_check');
  params.threads.set(detail.threadId, detail);
  params.writeJson(params.res, 200, detail);
  return true;
}

async function handleResumeRun(params: E2eDevkitRouteParams): Promise<boolean> {
  const existing = params.threads.get(E2E_DEVKIT_THREAD_ID);
  if (!existing) {
    params.writeJson(params.res, 404, { message: 'Thread não encontrada.' });
    return true;
  }
  const body = JSON.parse(await params.readRequestBody(params.req)) as { approved: boolean };
  const now = new Date().toISOString();
  const approved = Boolean(body.approved);
  const updated: DevkitAgentThreadDetail = {
    ...existing,
    status: approved ? 'COMPLETED' : 'REJECTED',
    lastNode: approved ? 'agent_planner' : 'rejection_summary',
    pendingApproval: null,
    updatedAt: now,
    messages: [
      ...existing.messages,
      {
        id: 's1',
        role: 'system',
        content: approved ? 'Aprovado pelo operador.' : 'Rejeitado pelo operador.',
        createdAt: now,
      },
      {
        id: 'a2',
        role: 'assistant',
        content: approved
          ? 'Script typecheck:mcp concluído com sucesso via @covenant/mcp.'
          : 'Execução cancelada por decisão humana.',
        createdAt: now,
      },
    ],
  };
  params.threads.set(updated.threadId, updated);
  params.writeJson(params.res, 200, updated);
  return true;
}

export async function handleE2eDevkitRoute(params: E2eDevkitRouteParams): Promise<boolean> {
  const { req, res, pathname, threads, writeJson } = params;
  if (!pathname.startsWith('/api/v1/devkit-agent')) {
    return false;
  }
  const routeKey = `${req.method ?? 'GET'} ${pathname}`;
  if (routeKey === 'GET /api/v1/devkit-agent/catalog') {
    writeJson(res, 200, E2E_DEVKIT_CATALOG);
    return true;
  }
  if (routeKey === 'GET /api/v1/devkit-agent/threads') {
    const items = Array.from(threads.values());
    writeJson(res, 200, { items, total: items.length, limit: 20, offset: 0 });
    return true;
  }
  if (routeKey === 'POST /api/v1/devkit-agent/runs') {
    return handleCreateRun(params);
  }
  if (req.method === 'POST' && pathname.endsWith('/resume')) {
    return handleResumeRun(params);
  }
  return false;
}
