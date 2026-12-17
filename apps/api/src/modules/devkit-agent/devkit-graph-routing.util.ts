import type { StructuredToolInterface } from '@langchain/core/tools';
import { END } from '@langchain/langgraph';
import { executeSingleMcpToolCall } from './devkit-graph-nodes.util';
import {
  type DevkitState,
  type DevkitUpdate,
  getLastAiMessage,
} from './devkit-graph.helpers';
import { isSensitiveDevkitToolCall } from './mcp-devkit-bridge.service';

export async function runDevkitMcpToolsNode(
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

export function routeDevkitAfterPlanner(
  state: DevkitState,
): 'approval_gate' | 'execute_mcp_tools' | typeof END {
  const lastAi = getLastAiMessage(state.messages);
  const calls = lastAi?.tool_calls ?? [];
  if (calls.length === 0 || state.stepsRemaining <= 0) return END;
  const requiresApproval = calls.some((call) =>
    isSensitiveDevkitToolCall(call.name, call.args as Record<string, unknown>),
  );
  return requiresApproval ? 'approval_gate' : 'execute_mcp_tools';
}

export function routeDevkitAfterApproval(
  state: DevkitState,
): 'execute_mcp_tools' | 'rejection_summary' {
  return state.approvalDecision?.approved
    ? 'execute_mcp_tools'
    : 'rejection_summary';
}
