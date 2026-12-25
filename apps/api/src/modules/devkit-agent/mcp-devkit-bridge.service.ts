import * as fs from 'node:fs';
import * as path from 'node:path';
import type { StructuredToolInterface } from '@langchain/core/tools';
import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { findRepoRoot } from '@covenant/mcp/server';
import {
  DEVKIT_SENSITIVE_MCP_TOOLS,
  type DevkitMcpPromptDescriptor,
  type DevkitMcpResourceDescriptor,
  type DevkitMcpToolDescriptor,
  type DevkitMcpToolName,
} from '@covenant/shared';
import {
  TELEMETRY_METRICS_PORT,
  type TelemetryMetricsPort,
} from '../../common/telemetry/telemetry.port';
import type { ApiEnvConfig } from '../../config/env.schema';
import { runWithTimeout } from './devkit-rag-embedding.util';
import {
  ALLOWED_STDIO_ENV_KEYS,
  type McpSessionHandle,
  createInMemoryMcpSession,
  createStdioMcpSession,
} from './mcp-session.factory';

export { buildAllowedStdioEnv } from './mcp-session.factory';

export interface McpResourceSnapshot {
  readonly uri: string;
  readonly name: string;
  readonly title: string;
  readonly text: string;
}

export function isSensitiveDevkitToolCall(toolName: string): boolean {
  return DEVKIT_SENSITIVE_MCP_TOOLS.includes(toolName as DevkitMcpToolName);
}

@Injectable()
export class McpDevkitBridgeService implements OnModuleDestroy {
  private readonly logger = new Logger(McpDevkitBridgeService.name);
  private readonly configuredMode: 'in-memory' | 'stdio';
  private activeMode: 'in-memory' | 'stdio';
  private readonly isProduction: boolean;
  private readonly toolTimeoutMs: number;
  private readonly repoRoot: string;
  private sessionPromise: Promise<McpSessionHandle> | null = null;

  constructor(
    private readonly configService: ConfigService<ApiEnvConfig, true>,
    @Optional()
    @Inject(TELEMETRY_METRICS_PORT)
    private readonly telemetry?: TelemetryMetricsPort,
  ) {
    this.configuredMode = this.configService.get('MCP_TRANSPORT_MODE', {
      infer: true,
    });
    this.activeMode = this.configuredMode;
    this.isProduction =
      this.configService.get('NODE_ENV', { infer: true }) === 'production';
    this.toolTimeoutMs = this.configService.get('MCP_TOOL_TIMEOUT_MS', {
      infer: true,
    });
    this.repoRoot = findRepoRoot(process.cwd());
  }

  getTransportMode(): 'in-memory' | 'stdio' {
    return this.activeMode;
  }

  async getLangChainTools(): Promise<StructuredToolInterface[]> {
    const session = await this.ensureSession();
    return session.tools;
  }

  async listToolDescriptors(): Promise<DevkitMcpToolDescriptor[]> {
    const session = await this.ensureSession();
    return session.descriptors;
  }

  async listResourceUris(): Promise<string[]> {
    const session = await this.ensureSession();
    return session.resourceUris;
  }

  async listResourceDescriptors(): Promise<DevkitMcpResourceDescriptor[]> {
    const session = await this.ensureSession();
    return session.resourceDescriptors;
  }

  async listPromptDescriptors(): Promise<DevkitMcpPromptDescriptor[]> {
    const session = await this.ensureSession();
    return session.promptDescriptors;
  }

  async readAllResources(): Promise<readonly McpResourceSnapshot[]> {
    const session = await this.ensureSession();
    const contents = await Promise.all(
      session.resourceDescriptors.map(async (desc) => ({
        uri: desc.uri,
        name: desc.name,
        title: desc.title,
        text: await session.readResource(desc.uri).catch(() => ''),
      })),
    );
    return contents.filter((entry) => entry.text.length > 0);
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.sessionPromise) {
      return;
    }
    const handle = await this.sessionPromise.catch(() => null);
    this.sessionPromise = null;
    if (handle) {
      await handle.close().catch(() => undefined);
    }
  }

  private ensureSession(): Promise<McpSessionHandle> {
    this.sessionPromise ??= this.createSession().catch((err) => {
      this.sessionPromise = null;
      throw err;
    });
    return this.sessionPromise;
  }

  private createSession(): Promise<McpSessionHandle> {
    const invokeWithTelemetry = (
      toolName: string,
      callFn: () => Promise<string>,
    ) => this.invokeToolWithTelemetry(toolName, callFn);

    if (this.configuredMode === 'stdio') {
      const cliEntry = path.join(
        this.repoRoot,
        'apps',
        'mcp',
        'dist',
        'index.js',
      );
      if (fs.existsSync(cliEntry)) {
        this.activeMode = 'stdio';
        return createStdioMcpSession({
          repoRoot: this.repoRoot,
          cliEntry,
          sourceEnv: this.readAllowedStdioSourceEnv(),
          invokeWithTelemetry,
        });
      }
      if (this.isProduction) {
        return Promise.reject(
          new Error(`MCP_STDIO_ENTRY_MISSING: ${cliEntry}`),
        );
      }
      this.logger.warn(
        `MCP_STDIO_FALLBACK_IN_MEMORY: ${cliEntry} ausente; operando em memória.`,
      );
    }
    this.activeMode = 'in-memory';
    return createInMemoryMcpSession({
      repoRoot: this.repoRoot,
      invokeWithTelemetry,
    });
  }

  private readAllowedStdioSourceEnv(): Record<string, string | undefined> {
    const sourceEnv: Record<string, string | undefined> = {};
    for (const key of ALLOWED_STDIO_ENV_KEYS) {
      sourceEnv[key] = this.configService.get<string | undefined>(
        key as keyof ApiEnvConfig,
      );
    }
    return sourceEnv;
  }

  private async invokeToolWithTelemetry(
    toolName: string,
    callFn: () => Promise<string>,
  ): Promise<string> {
    const started = Date.now();
    try {
      const output = await runWithTimeout(
        callFn(),
        this.toolTimeoutMs,
        `Timeout (${this.toolTimeoutMs}ms) na ferramenta MCP "${toolName}".`,
      );
      this.telemetry?.recordAiExecution?.({
        stage: 'mcp',
        outcome: 'ok',
        durationMs: Date.now() - started,
        provider: this.activeMode,
      });
      return output;
    } catch (error) {
      this.telemetry?.recordAiExecution?.({
        stage: 'mcp',
        outcome: 'error',
        durationMs: Date.now() - started,
        provider: this.activeMode,
      });
      throw error;
    }
  }
}
