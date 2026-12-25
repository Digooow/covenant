import { AIMessage } from '@langchain/core/messages';
import { ConfigService } from '@nestjs/config';
import { listDevkitPromptMetadata } from '@covenant/mcp/server';
import { StructuredLoggerService } from '../../common/telemetry/structured-logger.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import { buildPendingApprovalPayload } from './devkit-graph-nodes.util';
import { DevkitLlmFactoryService } from './devkit-llm-factory.service';
import { DevkitRagService } from './devkit-rag.service';
import {
  McpDevkitBridgeService,
  buildAllowedStdioEnv,
} from './mcp-devkit-bridge.service';
import { ALLOWED_STDIO_ENV_KEYS } from './mcp-session.factory';

function createConfigStub(): ConfigService<ApiEnvConfig, true> {
  const values: Record<string, unknown> = {
    NODE_ENV: 'test',
    AI_PROVIDER_MODE: 'deterministic',
    GEMINI_API_KEY: '',
    GEMINI_MODEL: 'gemini-2.5-flash',
    GEMINI_EMBEDDING_MODEL: 'gemini-embedding-001',
    AI_MAX_OUTPUT_TOKENS: 1024,
    AI_TIMEOUT_MS: 5000,
    MCP_TOOL_TIMEOUT_MS: 5000,
    RAG_ENABLED: true,
    RAG_TOP_K: 4,
    MCP_TRANSPORT_MODE: 'in-memory',
  };
  return {
    get: jest.fn((key: string) => values[key]),
  } as unknown as ConfigService<ApiEnvConfig, true>;
}

describe('Devkit RAG Hybrid, MCP Sandbox & Multi-Call HITL', () => {
  it('strips API secrets from stdio MCP environment allowlist', () => {
    const env = buildAllowedStdioEnv('/repo', {
      PATH: '/usr/bin',
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://secret:pass@db/prod',
      APP_ENCRYPTION_KEY: 'super-secret-key',
      GEMINI_API_KEY: 'AIzaSecretKeyExample',
    });

    expect(env['COVENANT_REPO_ROOT']).toBe('/repo');
    expect(env['PATH']).toBe('/usr/bin');
    expect(env['DATABASE_URL']).toBeUndefined();
    expect(env['APP_ENCRYPTION_KEY']).toBeUndefined();
    expect(env['GEMINI_API_KEY']).toBeUndefined();
    expect(ALLOWED_STDIO_ENV_KEYS).not.toContain('DATABASE_URL');
    expect(ALLOWED_STDIO_ENV_KEYS).not.toContain('APP_ENCRYPTION_KEY');
    expect(ALLOWED_STDIO_ENV_KEYS).not.toContain('GEMINI_API_KEY');
  });

  it('builds stdio sourceEnv exclusively from ConfigService using ALLOWED_STDIO_ENV_KEYS', () => {
    const config = createConfigStub();
    const bridge = new McpDevkitBridgeService(config);
    const getSpy = config.get as jest.Mock;
    getSpy.mockClear();

    const readEnv = Reflect.get(
      bridge,
      'readAllowedStdioSourceEnv',
    ) as () => Record<string, string | undefined>;
    const sourceEnv = readEnv.call(bridge);

    expect(getSpy).toHaveBeenCalledTimes(ALLOWED_STDIO_ENV_KEYS.length);
    for (const key of ALLOWED_STDIO_ENV_KEYS) {
      expect(getSpy).toHaveBeenCalledWith(key);
    }
    expect(sourceEnv['NODE_ENV']).toBe('test');
  });

  it('exposes all pending tool calls in HITL approval payload (no hidden tools)', () => {
    const aiMsg = new AIMessage({
      content: '',
      tool_calls: [
        {
          id: 'tc-1',
          name: 'inspect_glb_asset',
          args: { relativePath: 'apps/web/public/assets/models/a.glb' },
          type: 'tool_call',
        },
        {
          id: 'tc-2',
          name: 'run_workspace_check',
          args: { check: 'typecheck:mcp' },
          type: 'tool_call',
        },
      ],
    });

    const pending = buildPendingApprovalPayload(aiMsg);
    expect(pending.toolName).toBe('run_workspace_check');
    expect(pending.pendingCalls).toHaveLength(2);
    expect(pending.pendingCalls?.[0]).toEqual({
      toolName: 'inspect_glb_asset',
      argsPreview: { relativePath: 'apps/web/public/assets/models/a.glb' },
      requiresApproval: false,
    });
    expect(pending.pendingCalls?.[1]?.requiresApproval).toBe(true);
    expect(pending.reason).toContain('Chamadas do turno (2)');
  });

  it('indexes workspace docs + MCP resources and retrieves hybrid RRF citations', async () => {
    const config = createConfigStub();
    const logger = {
      log: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    } as unknown as StructuredLoggerService;
    const mcpBridge = new McpDevkitBridgeService(config);
    const llmFactory = new DevkitLlmFactoryService(config, logger);
    const rag = new DevkitRagService(config, llmFactory, mcpBridge, logger);

    try {
      const result = await rag.retrieve(
        'Como funciona o LangGraph checkpointer PostgresSaver e HITL?',
        4,
      );
      expect(result.backend).toBe('memory-hybrid');
      expect(result.sources.length).toBeGreaterThan(0);
      expect(result.sources.some((s) => s.sourcePath.endsWith('.md'))).toBe(
        true,
      );

      const status = rag.getStatus();
      expect(status.enabled).toBe(true);
      expect(status.chunkCount).toBeGreaterThan(10);
      expect(status.embeddingMode).toBe('deterministic-lexical');
    } finally {
      await mcpBridge.onModuleDestroy();
    }
  });

  it('expõe metadados dos 3 prompts MCP para modo stdio e falha fechado em produção sem dist', async () => {
    expect(listDevkitPromptMetadata().map((p) => p.name)).toEqual([
      'create-game-hud-from-figma',
      'design-babylon-character-and-physics',
      'create-pbr-texture-pack',
    ]);

    const prodEnv: Record<string, unknown> = {
      NODE_ENV: 'production',
      MCP_TRANSPORT_MODE: 'stdio',
      MCP_TOOL_TIMEOUT_MS: 5000,
    };
    const prodConfig = {
      get: jest.fn((key: string) => prodEnv[key]),
    } as unknown as ConfigService<ApiEnvConfig, true>;
    const bridge = new McpDevkitBridgeService(prodConfig);
    Reflect.set(bridge, 'repoRoot', '/nonexistent-covenant-root');
    await expect(bridge.listToolDescriptors()).rejects.toThrow(
      'MCP_STDIO_ENTRY_MISSING',
    );
  });
});
