import { randomUUID } from 'node:crypto';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import type { StructuredToolInterface } from '@langchain/core/tools';
import {
  Command,
  END,
  START,
  StateGraph,
  interrupt,
} from '@langchain/langgraph';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type {
  DevkitAgentProvider,
  DevkitPendingApproval,
  DevkitPreferredTool,
} from '@covenant/shared';
import {
  TELEMETRY_METRICS_PORT,
  type TelemetryMetricsPort,
} from '../../common/telemetry/telemetry.port';
import {
  buildPendingApprovalPayload,
  buildRejectionGraphUpdate,
  executeSingleMcpToolCall,
} from './devkit-graph-nodes.util';
import {
  type ApprovalResumePayload,
  DevkitGraphState,
  type DevkitOrchestratorOutcome,
  type DevkitState,
  type DevkitUpdate,
  MAX_GRAPH_STEPS,
  buildSystemPromptWithRag,
  extractTotalTokens,
  getLastAiMessage,
  getLastHumanPrompt,
  mapGraphOutcome,
} from './devkit-graph.helpers';
import { DevkitLlmFactoryService } from './devkit-llm-factory.service';
import { DevkitRagService } from './devkit-rag.service';
import { LangGraphCheckpointerService } from './langgraph-checkpointer.service';
import {
  McpDevkitBridgeService,
  isSensitiveDevkitToolCall,
} from './mcp-devkit-bridge.service';

export type { DevkitOrchestratorOutcome } from './devkit-graph.helpers';

@Injectable()
export class DevkitLangGraphOrchestrator {
  constructor(
    private readonly mcpBridge: McpDevkitBridgeService,
    private readonly llmFactory: DevkitLlmFactoryService,
    private readonly checkpointerService: LangGraphCheckpointerService,
    private readonly ragService: DevkitRagService,
    @Optional()
    @Inject(TELEMETRY_METRICS_PORT)
    private readonly telemetry?: TelemetryMetricsPort,
  ) {}

  async getRuntimeSnapshot() {
    const meta = this.llmFactory.getActiveProviderMeta();
    const [tools, resources, resourceDetails, promptTemplates] =
      await Promise.all([
        this.mcpBridge.listToolDescriptors(),
        this.mcpBridge.listResourceUris(),
        this.mcpBridge.listResourceDescriptors(),
        this.mcpBridge.listPromptDescriptors(),
      ]);
    return {
      provider: meta.provider,
      modelName: meta.modelName,
      checkpointerMode: this.checkpointerService.getEffectiveMode(),
      mcpTransport: this.mcpBridge.getTransportMode(),
      tools,
      resources,
      resourceDetails,
      promptTemplates,
      rag: this.ragService.getStatus(),
    };
  }

  deleteThreadCheckpoints(threadId: string): Promise<void> {
    return this.checkpointerService.deleteThreadCheckpoints(threadId);
  }

  runTurn(params: {
    readonly threadId: string;
    readonly prompt: string;
    readonly preferredTool: DevkitPreferredTool;
  }): Promise<DevkitOrchestratorOutcome> {
    return this.executeWithTelemetry('run', async () => {
      const { compiled, provider, modelName } = await this.buildCompiledGraph(
        params.preferredTool,
      );
      const runId = randomUUID();
      const result = await compiled.invoke(
        {
          messages: [new HumanMessage(params.prompt)],
          runId,
          preferredTool: params.preferredTool,
          provider,
          modelName,
          ragSources: [],
          turnTraces: { runId, items: [] },
          turnTokens: { runId, total: 0 },
          approvalDecision: null,
          stepsRemaining: MAX_GRAPH_STEPS,
        },
        { configurable: { thread_id: params.threadId }, recursionLimit: 16 },
      );
      return mapGraphOutcome(result, provider, modelName);
    });
  }

  resumeTurn(params: {
    readonly threadId: string;
    readonly approved: boolean;
    readonly note?: string;
    readonly preferredTool?: DevkitPreferredTool;
  }): Promise<DevkitOrchestratorOutcome> {
    return this.executeWithTelemetry('resume', async () => {
      const { compiled, provider, modelName } = await this.buildCompiledGraph(
        params.preferredTool ?? 'auto',
      );
      const result = await compiled.invoke(
        new Command({
          resume: {
            approved: params.approved,
            ...(params.note ? { note: params.note } : {}),
          },
        }),
        { configurable: { thread_id: params.threadId }, recursionLimit: 16 },
      );
      return mapGraphOutcome(result, provider, modelName);
    });
  }

  private async executeWithTelemetry(
    mode: 'run' | 'resume',
    fn: () => Promise<DevkitOrchestratorOutcome>,
  ): Promise<DevkitOrchestratorOutcome> {
    const started = Date.now();
    const runWork = async () => {
      const outcome = await fn();
      let metricOutcome: 'ok' | 'hitl' | 'rejected' = 'ok';
      if (outcome.status === 'AWAITING_APPROVAL') metricOutcome = 'hitl';
      else if (outcome.status === 'REJECTED') metricOutcome = 'rejected';
      this.telemetry?.recordAiExecution?.({
        stage: 'graph',
        outcome: metricOutcome,
        durationMs: Date.now() - started,
        tokensUsed: outcome.tokensUsed,
        fallback: outcome.provider === 'deterministic-fallback',
        provider: outcome.provider,
      });
      return outcome;
    };
    if (!this.telemetry) return runWork();
    return this.telemetry.withSpan(
      `ai.langgraph.${mode}`,
      { 'ai.graph.mode': mode },
      runWork,
    );
  }

  private async buildCompiledGraph(preferredTool: DevkitPreferredTool) {
    const [tools, checkpointer] = await Promise.all([
      this.mcpBridge.getLangChainTools(),
      this.checkpointerService.getCheckpointer(),
    ]);
    const toolByName = new Map<string, StructuredToolInterface>(
      tools.map((tool) => [tool.name, tool]),
    );
    const { provider, modelName, runnable } =
      this.llmFactory.createToolBoundModel(tools, preferredTool);

    const workflow = new StateGraph(DevkitGraphState)
      .addNode('retrieve_context', (state) => this.runRetrieveNode(state))
      .addNode('agent_planner', (state) =>
        this.runPlannerNode(state, runnable, provider, modelName),
      )
      .addNode('approval_gate', (state) => this.runApprovalGateNode(state))
      .addNode('execute_mcp_tools', (state) =>
        this.runMcpToolsNode(state, toolByName),
      )
      .addNode('rejection_summary', (state) => buildRejectionGraphUpdate(state))
      .addEdge(START, 'retrieve_context')
      .addEdge('retrieve_context', 'agent_planner')
      .addConditionalEdges('agent_planner', (state) =>
        this.routeAfterPlanner(state),
      )
      .addConditionalEdges('approval_gate', (state) =>
        this.routeAfterApproval(state),
      )
      .addEdge('execute_mcp_tools', 'agent_planner')
      .addEdge('rejection_summary', END);

    return {
      compiled: workflow.compile({ checkpointer }),
      provider,
      modelName,
    };
  }

  private async runRetrieveNode(state: DevkitState): Promise<DevkitUpdate> {
    const prompt = getLastHumanPrompt(state.messages);
    if (!prompt) return { ragSources: [], lastNode: 'retrieve_context' };
    const { sources } = await this.ragService.retrieve(prompt);
    return { ragSources: sources, lastNode: 'retrieve_context' };
  }

  private async runPlannerNode(
    state: DevkitState,
    runnable: ReturnType<
      DevkitLlmFactoryService['createToolBoundModel']
    >['runnable'],
    provider: DevkitAgentProvider,
    modelName: string,
  ): Promise<DevkitUpdate> {
    const systemPrompt = buildSystemPromptWithRag(state.ragSources);
    const conversation = state.messages.filter(
      (msg) => !SystemMessage.isInstance(msg),
    );
    const aiReply = await runnable.invoke([
      new SystemMessage(systemPrompt),
      ...conversation,
    ]);
    return {
      messages: [aiReply],
      provider,
      modelName,
      lastNode: 'agent_planner',
      turnTokens: { runId: state.runId, total: extractTotalTokens(aiReply) },
      stepsRemaining: Math.max(0, state.stepsRemaining - 1),
    };
  }

  private runApprovalGateNode(state: DevkitState): DevkitUpdate {
    const lastAi = getLastAiMessage(state.messages);
    const pendingPayload = buildPendingApprovalPayload(lastAi);
    const decision = interrupt<DevkitPendingApproval, ApprovalResumePayload>(
      pendingPayload,
    );
    return {
      approvalDecision: {
        approved: Boolean(decision?.approved),
        ...(decision?.note ? { note: decision.note } : {}),
      },
      lastNode: 'approval_gate',
    };
  }

  private async runMcpToolsNode(
    state: DevkitState,
    toolByName: ReadonlyMap<string, StructuredToolInterface>,
  ): Promise<DevkitUpdate> {
    const lastAi = getLastAiMessage(state.messages);
    const calls = lastAi?.tool_calls ?? [];
    const outcomes = await Promise.all(
      calls.map((call) =>
        executeSingleMcpToolCall({
          call: {
            id: call.id,
            name: call.name,
            args: call.args as Record<string, unknown>,
          },
          tool: toolByName.get(call.name),
        }),
      ),
    );
    return {
      messages: outcomes.map((entry) => entry.message),
      turnTraces: {
        runId: state.runId,
        items: outcomes.map((entry) => entry.trace),
      },
      approvalDecision: null,
      lastNode: 'execute_mcp_tools',
    };
  }

  private routeAfterPlanner(
    state: DevkitState,
  ): 'approval_gate' | 'execute_mcp_tools' | typeof END {
    const lastAi = getLastAiMessage(state.messages);
    const calls = lastAi?.tool_calls ?? [];
    if (calls.length === 0 || state.stepsRemaining <= 0) return END;
    const requiresApproval = calls.some((call) =>
      isSensitiveDevkitToolCall(
        call.name,
        call.args as Record<string, unknown>,
      ),
    );
    return requiresApproval ? 'approval_gate' : 'execute_mcp_tools';
  }

  private routeAfterApproval(
    state: DevkitState,
  ): 'execute_mcp_tools' | 'rejection_summary' {
    return state.approvalDecision?.approved
      ? 'execute_mcp_tools'
      : 'rejection_summary';
  }
}
