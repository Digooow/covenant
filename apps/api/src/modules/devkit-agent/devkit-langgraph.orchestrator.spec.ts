import { ConfigService } from '@nestjs/config';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import { DevkitLangGraphOrchestrator } from './devkit-langgraph.orchestrator';
import { DevkitLlmFactoryService } from './devkit-llm-factory.service';
import { DevkitRagService } from './devkit-rag.service';
import { LangGraphCheckpointerService } from './langgraph-checkpointer.service';
import { McpDevkitBridgeService } from './mcp-devkit-bridge.service';

jest.setTimeout(30_000);

function createConfigMock(): ConfigService<ApiEnvConfig, true> {
  const values: Record<string, unknown> = {
    NODE_ENV: 'test',
    AI_PROVIDER_MODE: 'deterministic',
    GEMINI_API_KEY: '',
    GEMINI_MODEL: 'gemini-2.5-flash',
    GEMINI_EMBEDDING_MODEL: 'gemini-embedding-001',
    AI_MAX_OUTPUT_TOKENS: 1024,
    AI_TIMEOUT_MS: 25_000,
    MCP_TOOL_TIMEOUT_MS: 30_000,
    RAG_ENABLED: true,
    RAG_TOP_K: 4,
    LANGGRAPH_CHECKPOINTER: 'memory',
    DATABASE_URL: 'postgresql://mock:mock@127.0.0.1:5432/mock',
    DATABASE_URL_UNPOOLED: '',
    MCP_TRANSPORT_MODE: 'in-memory',
  };
  return {
    get: jest.fn((key: string) => values[key]),
  } as unknown as ConfigService<ApiEnvConfig, true>;
}

describe('DevkitLangGraphOrchestrator (@covenant/mcp + LangGraph + RAG)', () => {
  let mcpBridge: McpDevkitBridgeService;
  let checkpointer: LangGraphCheckpointerService;
  let orchestrator: DevkitLangGraphOrchestrator;

  beforeEach(() => {
    const config = createConfigMock();
    const logger = {
      log: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    } as unknown as StructuredLoggerService;
    mcpBridge = new McpDevkitBridgeService(config);
    checkpointer = new LangGraphCheckpointerService(config, logger);
    const llmFactory = new DevkitLlmFactoryService(config, logger);
    const ragService = new DevkitRagService(
      config,
      llmFactory,
      mcpBridge,
      logger,
    );
    orchestrator = new DevkitLangGraphOrchestrator(
      mcpBridge,
      llmFactory,
      checkpointer,
      ragService,
    );
  });

  afterEach(async () => {
    await Promise.all([
      mcpBridge.onModuleDestroy(),
      checkpointer.onModuleDestroy(),
    ]);
  });

  it('lists MCP tools, resources, prompts & RAG status, and executes read-only tool via LangGraph', async () => {
    const runtime = await orchestrator.getRuntimeSnapshot();
    expect(runtime.provider).toBe('deterministic-fallback');
    expect(runtime.modelName).toBe('deterministic-router-v1');
    expect(runtime.checkpointerMode).toBe('memory');
    expect(runtime.tools.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        'simulate_havok_physics',
        'search_devkit_knowledge',
        'read_devkit_resource',
      ]),
    );
    expect(runtime.resources).toContain('covenant://devkit/architecture');
    expect(runtime.promptTemplates.length).toBeGreaterThanOrEqual(3);
    expect(runtime.rag.enabled).toBe(true);

    const result = await orchestrator.runTurn({
      threadId: '550e8400-e29b-41d4-a716-446655440101',
      prompt: 'Simule a física Havok para cápsula de personagem',
      preferredTool: 'simulate_havok_physics',
    });

    expect(result.status).toBe('COMPLETED');
    expect(result.pendingApproval).toBeNull();
    expect(result.toolTraces).toHaveLength(1);
    expect(result.toolTraces[0]?.toolName).toBe('simulate_havok_physics');
    expect(result.toolTraces[0]?.status).toBe('executed');
    expect(result.ragSources.length).toBeGreaterThan(0);
    expect(result.assistantText).toContain('simulate_havok_physics');
    expect(result.assistantText).toContain('CAPSULE');
  });

  it('does not double-count tokens or repeat prior toolTraces on Turn 2 of the same threadId', async () => {
    const threadId = '550e8400-e29b-41d4-a716-446655440199';
    const turn1 = await orchestrator.runTurn({
      threadId,
      prompt: 'Simule a física Havok para cápsula',
      preferredTool: 'simulate_havok_physics',
    });
    expect(turn1.toolTraces).toHaveLength(1);
    expect(turn1.toolTraces[0]?.toolName).toBe('simulate_havok_physics');

    const turn2 = await orchestrator.runTurn({
      threadId,
      prompt: 'Inspecione o modelo GLB adventurer-male.glb',
      preferredTool: 'inspect_glb_asset',
    });
    expect(turn2.toolTraces).toHaveLength(1);
    expect(turn2.toolTraces[0]?.toolName).toBe('inspect_glb_asset');
    expect(turn2.tokensUsed).toBeGreaterThan(0);
    expect(turn2.tokensUsed).toBeLessThan(turn1.tokensUsed + 2000);

    await orchestrator.deleteThreadCheckpoints(threadId);
  });

  it('pauses sensitive tool calls with LangGraph interrupt and resumes on human approval or rejection', async () => {
    const approveThreadId = '550e8400-e29b-41d4-a716-446655440102';
    const paused = await orchestrator.runTurn({
      threadId: approveThreadId,
      prompt: 'Execute run_workspace_check para validar typecheck:mcp',
      preferredTool: 'run_workspace_check',
    });

    expect(paused.status).toBe('AWAITING_APPROVAL');
    expect(paused.pendingApproval?.toolName).toBe('run_workspace_check');
    expect(paused.pendingApproval?.pendingCalls).toHaveLength(1);

    const rejected = await orchestrator.resumeTurn({
      threadId: approveThreadId,
      approved: false,
      note: 'Cancelar checagem agora',
    });

    expect(rejected.status).toBe('REJECTED');
    expect(rejected.pendingApproval).toBeNull();
    expect(rejected.toolTraces.some((t) => t.status === 'rejected')).toBe(true);
    expect(rejected.assistantText).toContain('Cancelar checagem agora');
  });

  it('resumes and executes MCP tool when human operator approves interrupt', async () => {
    const threadId = '550e8400-e29b-41d4-a716-446655440103';
    const paused = await orchestrator.runTurn({
      threadId,
      prompt: 'Rode workspace check no MCP',
      preferredTool: 'run_workspace_check',
    });
    expect(paused.status).toBe('AWAITING_APPROVAL');

    const resumed = await orchestrator.resumeTurn({
      threadId,
      approved: true,
      note: 'Pode validar',
    });

    expect(resumed.status).toBe('COMPLETED');
    expect(resumed.pendingApproval).toBeNull();
    expect(
      resumed.toolTraces.some(
        (t) => t.toolName === 'run_workspace_check' && t.status === 'executed',
      ),
    ).toBe(true);
  });
});
