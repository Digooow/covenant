import * as fs from 'node:fs';
import * as path from 'node:path';
import type { StructuredToolInterface } from '@langchain/core/tools';
import { Inject, Injectable, OnModuleDestroy, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { findRepoRoot } from '@covenant/mcp/server';
import type {
  DevkitMcpPromptDescriptor,
  DevkitMcpResourceDescriptor,
  DevkitMcpToolDescriptor,
} from '@covenant/shared';
import {
  TELEMETRY_METRICS_PORT,
  type TelemetryMetricsPort,
} from '../../common/telemetry/telemetry.port';
import type { ApiEnvConfig } from '../../config/env.schema';
import { runWithTimeout } from './devkit-rag-embedding.util';
import {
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

export function isSensitiveDevkitToolCall(
  toolName: string,
  args: Record<string, unknown>,
): boolean {
  if (toolName === 'run_workspace_check') {
    return true;
  }
  if (toolName === 'generate_procedural_texture') {
    const targetPath = args['outputRelativePath'];
    return typeof targetPath === 'string' && targetPath.trim().length > 0;
  }
  return false;
}

@Injectable()
export class McpDevkitBridgeService implements OnModuleDestroy {
  private readonly transportMode: 'in-memory' | 'stdio';
  private readonly toolTimeoutMs: number;
  private readonly repoRoot: string;
  private sessionPromise: Promise<McpSessionHandle> | null = null;

  constructor(
    config: ConfigService<ApiEnvConfig, true>,
    @Optional()
    @Inject(TELEMETRY_METRICS_PORT)
    private readonly telemetry?: TelemetryMetricsPort,
  ) {
    this.transportMode = config.get('MCP_TRANSPORT_MODE', { infer: true });
    this.toolTimeoutMs = config.get('MCP_TOOL_TIMEOUT_MS', { infer: true });
    this.repoRoot = findRepoRoot(process.cwd());
  }

  getTransportMode(): 'in-memory' | 'stdio' {
    return this.transportMode;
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

    if (this.transportMode === 'stdio') {
      const cliEntry = path.join(
        this.repoRoot,
        'apps',
        'mcp',
        'dist',
        'index.js',
      );
      if (fs.existsSync(cliEntry)) {
        return createStdioMcpSession({
          repoRoot: this.repoRoot,
          cliEntry,
          invokeWithTelemetry,
        });
      }
    }
    return createInMemoryMcpSession({
      repoRoot: this.repoRoot,
      invokeWithTelemetry,
    });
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
        provider: this.transportMode,
      });
      return output;
    } catch (error) {
      this.telemetry?.recordAiExecution?.({
        stage: 'mcp',
        outcome: 'error',
        durationMs: Date.now() - started,
        provider: this.transportMode,
      });
      throw error;
    }
  }
}
