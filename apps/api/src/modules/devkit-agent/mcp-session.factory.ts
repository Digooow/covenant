import {
  DynamicStructuredTool,
  type StructuredToolInterface,
} from '@langchain/core/tools';
import { MCPAdapter } from '@langchain/mcp-adapters';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  createCovenantMcpServer,
  listDevkitPromptMetadata,
  listDevkitResourceMetadata,
} from '@covenant/mcp/server';
import {
  DEVKIT_SENSITIVE_MCP_TOOLS,
  type DevkitMcpPromptDescriptor,
  type DevkitMcpResourceDescriptor,
  type DevkitMcpToolDescriptor,
  type DevkitMcpToolName,
} from '@covenant/shared';

export interface McpSessionHandle {
  readonly mode: 'in-memory' | 'stdio';
  readonly tools: StructuredToolInterface[];
  readonly descriptors: DevkitMcpToolDescriptor[];
  readonly resourceUris: string[];
  readonly resourceDescriptors: DevkitMcpResourceDescriptor[];
  readonly promptDescriptors: DevkitMcpPromptDescriptor[];
  readResource(uri: string): Promise<string>;
  close(): Promise<void>;
}

type ToolInvokeFn = (
  toolName: string,
  callFn: () => Promise<string>,
) => Promise<string>;

export const ALLOWED_STDIO_ENV_KEYS = [
  'PATH',
  'Path',
  'SystemRoot',
  'ComSpec',
  'HOME',
  'USERPROFILE',
  'TMP',
  'TEMP',
  'NODE_ENV',
] as const;

export function buildAllowedStdioEnv(
  repoRoot: string,
  sourceEnv: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const safeEnv: Record<string, string> = {
    COVENANT_REPO_ROOT: repoRoot,
  };
  for (const key of ALLOWED_STDIO_ENV_KEYS) {
    const val = sourceEnv[key];
    if (typeof val === 'string' && val.length > 0) {
      safeEnv[key] = val;
    }
  }
  return safeEnv;
}

function formatMcpContentResult(result: {
  readonly content?: ReadonlyArray<{
    readonly type: string;
    readonly text?: string;
  }>;
}): string {
  const parts = (result.content ?? [])
    .map((block) =>
      typeof block.text === 'string' ? block.text : JSON.stringify(block),
    )
    .filter(Boolean);
  return parts.join('\n') || '{}';
}

function buildInMemoryLangChainTools(
  client: Client,
  tools: Awaited<ReturnType<Client['listTools']>>['tools'],
  invokeWithTelemetry: ToolInvokeFn,
): StructuredToolInterface[] {
  return tools.map(
    (mcpTool) =>
      new DynamicStructuredTool({
        name: mcpTool.name,
        description: mcpTool.description ?? mcpTool.name,
        schema: mcpTool.inputSchema,
        func: (args: Record<string, unknown>) =>
          invokeWithTelemetry(mcpTool.name, async () => {
            const response = await client.callTool({
              name: mcpTool.name,
              arguments: args,
            });
            const content = Array.isArray(response.content)
              ? (response.content as ReadonlyArray<{
                  readonly type: string;
                  readonly text?: string;
                }>)
              : undefined;
            const formatted = formatMcpContentResult({ content });
            if (response.isError) throw new Error(formatted);
            return formatted;
          }),
      }),
  );
}

export async function createInMemoryMcpSession(params: {
  readonly repoRoot: string;
  readonly invokeWithTelemetry: ToolInvokeFn;
}): Promise<McpSessionHandle> {
  const server: McpServer = createCovenantMcpServer(params.repoRoot);
  const client = new Client({
    name: 'covenant-api-langgraph',
    version: '0.1.0',
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);

  const [toolList, resourceList, promptList] = await Promise.all([
    client.listTools(),
    client.listResources(),
    client.listPrompts(),
  ]);

  const tools = buildInMemoryLangChainTools(
    client,
    toolList.tools,
    params.invokeWithTelemetry,
  );
  const descriptors = toolList.tools.map((tool) => ({
    name: tool.name,
    title: tool.title ?? tool.name,
    description: tool.description ?? tool.name,
    requiresApproval: DEVKIT_SENSITIVE_MCP_TOOLS.includes(
      tool.name as DevkitMcpToolName,
    ),
  }));
  const resourceDescriptors = resourceList.resources.map((res) => ({
    uri: res.uri,
    name: res.name,
    title: res.title ?? res.name,
    description: res.description ?? res.uri,
  }));
  const promptDescriptors = promptList.prompts.map((prompt) => ({
    name: prompt.name,
    title: prompt.title ?? prompt.name,
    description: prompt.description ?? prompt.name,
    argumentNames: (prompt.arguments ?? []).map((arg) => arg.name),
  }));

  return {
    mode: 'in-memory',
    tools,
    descriptors,
    resourceUris: resourceDescriptors.map((res) => res.uri),
    resourceDescriptors,
    promptDescriptors,
    readResource: async (uri: string) => {
      const res = await client.readResource({ uri });
      return res.contents
        .map((c) => ('text' in c ? c.text : ''))
        .filter(Boolean)
        .join('\n');
    },
    close: async () => {
      await Promise.all([client.close(), server.close()]);
    },
  };
}

function buildStdioToolWrappers(
  rawTools: Awaited<ReturnType<MCPAdapter['listTools']>>,
  invokeWithTelemetry: ToolInvokeFn,
): {
  readonly tools: StructuredToolInterface[];
  readonly descriptors: DevkitMcpToolDescriptor[];
} {
  const tools = rawTools.map(
    (tool) =>
      new DynamicStructuredTool({
        name: tool.name,
        description: tool.description,
        schema: tool.schema,
        func: (args: Record<string, unknown>) =>
          invokeWithTelemetry(tool.name, async () => {
            const out: unknown = await tool.invoke(args);
            return typeof out === 'string' ? out : JSON.stringify(out);
          }),
      }),
  );
  const descriptors = rawTools.map((tool) => ({
    name: tool.name,
    title: tool.name,
    description: tool.description,
    requiresApproval: DEVKIT_SENSITIVE_MCP_TOOLS.includes(
      tool.name as DevkitMcpToolName,
    ),
  }));
  return { tools, descriptors };
}

export async function createStdioMcpSession(params: {
  readonly repoRoot: string;
  readonly cliEntry: string;
  readonly sourceEnv: Readonly<Record<string, string | undefined>>;
  readonly invokeWithTelemetry: ToolInvokeFn;
}): Promise<McpSessionHandle> {
  const mcpClient = new MCPAdapter({
    throwOnLoadError: true,
    prefixToolNameWithServerName: false,
    servers: {
      'covenant-devkit': {
        transport: 'stdio',
        command: process.execPath,
        args: [params.cliEntry],
        env: buildAllowedStdioEnv(params.repoRoot, params.sourceEnv),
      },
    },
  });

  const [rawTools, resourcesMap] = await Promise.all([
    mcpClient.listTools(),
    mcpClient.listResources('covenant-devkit'),
  ]);
  const { tools, descriptors } = buildStdioToolWrappers(
    rawTools,
    params.invokeWithTelemetry,
  );
  const resourceUris = Object.values(resourcesMap)
    .flat()
    .map((entry) => entry.uri);
  const fallbackMeta = listDevkitResourceMetadata();
  const resourceDescriptors = resourceUris.map((uri) => {
    const meta = fallbackMeta.find((m) => m.uri === uri);
    return {
      uri,
      name: meta?.name ?? uri,
      title: meta?.title ?? uri,
      description: meta?.description ?? uri,
    };
  });

  return {
    mode: 'stdio',
    tools,
    descriptors,
    resourceUris,
    resourceDescriptors,
    promptDescriptors: listDevkitPromptMetadata().map((p) => ({
      ...p,
      argumentNames: [...p.argumentNames],
    })),
    readResource: async (uri: string) => {
      const contents = await mcpClient.readResource('covenant-devkit', uri);
      return contents
        .map((item) =>
          'text' in item && typeof item.text === 'string' ? item.text : '',
        )
        .filter(Boolean)
        .join('\n');
    },
    close: async () => {
      await mcpClient.close();
    },
  };
}
