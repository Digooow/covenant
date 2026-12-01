import { AIMessage, ToolMessage } from '@langchain/core/messages';
import type { StructuredToolInterface } from '@langchain/core/tools';
import type {
  DevkitPendingApproval,
  DevkitToolCallTrace,
} from '@covenant/shared';
import type { DevkitState, DevkitUpdate } from './devkit-graph.helpers';
import { isSensitiveDevkitToolCall } from './mcp-devkit-bridge.service';

export function buildPendingApprovalPayload(
  aiMsg: AIMessage | null,
): DevkitPendingApproval {
  const allCalls = aiMsg?.tool_calls ?? [];
  const pendingCalls = allCalls.map((tc) => {
    const args = (tc.args ?? {}) as Record<string, unknown>;
    return {
      toolName: tc.name,
      argsPreview: args,
      requiresApproval: isSensitiveDevkitToolCall(tc.name, args),
    };
  });
  const firstSensitive = allCalls.find((tc) =>
    isSensitiveDevkitToolCall(tc.name, tc.args as Record<string, unknown>),
  );
  const toolName = firstSensitive?.name ?? 'run_workspace_check';
  const argsPreview = (firstSensitive?.args ?? {}) as Record<string, unknown>;
  const sensitiveNames = pendingCalls
    .filter((c) => c.requiresApproval)
    .map((c) => c.toolName);
  const baseReason =
    toolName === 'run_workspace_check'
      ? 'Executar scripts allowlisted do repositório exige aprovação humana explícita (Onda 5 HITL).'
      : 'Gravar textura SVG gerada no workspace exige aprovação humana explícita (Onda 5 HITL).';
  const reason =
    pendingCalls.length > 1
      ? `${baseReason} Chamadas do turno (${pendingCalls.length}): ${sensitiveNames.join(', ') || toolName}.`
      : baseReason;

  return {
    interruptId: firstSensitive?.id ?? `hitl_${Date.now().toString(36)}`,
    toolName,
    reason,
    argsPreview,
    ...(pendingCalls.length > 0 ? { pendingCalls } : {}),
    requestedAt: new Date().toISOString(),
  };
}

export async function executeSingleMcpToolCall(params: {
  readonly call: {
    readonly id?: string;
    readonly name: string;
    readonly args: Record<string, unknown>;
  };
  readonly tool: StructuredToolInterface | undefined;
}): Promise<{
  readonly message: ToolMessage;
  readonly trace: DevkitToolCallTrace;
}> {
  const started = Date.now();
  const { call, tool } = params;
  const toolCallId = call.id ?? call.name;

  if (!tool) {
    const errText = `Ferramenta MCP "${call.name}" não encontrada.`;
    return {
      message: new ToolMessage({
        content: errText,
        name: call.name,
        tool_call_id: toolCallId,
      }),
      trace: {
        toolName: call.name,
        status: 'error',
        durationMs: Date.now() - started,
        summary: errText,
      },
    };
  }

  try {
    const rawOut: unknown = await tool.invoke(call.args);
    const textOut =
      typeof rawOut === 'string' ? rawOut : JSON.stringify(rawOut);
    return {
      message: new ToolMessage({
        content: textOut,
        name: call.name,
        tool_call_id: toolCallId,
      }),
      trace: {
        toolName: call.name,
        status: 'executed',
        durationMs: Date.now() - started,
        summary: textOut.slice(0, 600),
      },
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Falha na ferramenta MCP.';
    return {
      message: new ToolMessage({
        content: message,
        name: call.name,
        tool_call_id: toolCallId,
      }),
      trace: {
        toolName: call.name,
        status: 'error',
        durationMs: Date.now() - started,
        summary: message.slice(0, 600),
      },
    };
  }
}

export function buildRejectionGraphUpdate(state: DevkitState): DevkitUpdate {
  const lastAi = getLastAiMessageLocal(state.messages);
  const rejectedCalls = lastAi?.tool_calls ?? [];
  const note = state.approvalDecision?.note?.trim();
  const toolMessages = rejectedCalls.map(
    (call) =>
      new ToolMessage({
        content: note
          ? `Execução de "${call.name}" rejeitada pelo operador: ${note}`
          : `Execução de "${call.name}" rejeitada pelo operador humano.`,
        name: call.name,
        tool_call_id: call.id ?? call.name,
      }),
  );
  const traces: DevkitToolCallTrace[] = rejectedCalls.map((call) => ({
    toolName: call.name,
    status: 'rejected',
    durationMs: 0,
    summary: note
      ? `Rejeitado pelo operador (${note}).`
      : 'Rejeitado pelo operador humano (HITL).',
  }));
  const finalReply = new AIMessage({
    content: note
      ? `Ação sensível cancelada por decisão humana (${note}). Nenhuma alteração foi aplicada ao workspace.`
      : 'Ação sensível cancelada por decisão humana (Human-in-the-Loop). Nenhuma alteração foi aplicada ao workspace.',
  });

  return {
    messages: [...toolMessages, finalReply],
    turnTraces: { runId: state.runId, items: traces },
    approvalDecision: null,
    lastNode: 'rejection_summary',
  };
}

function getLastAiMessageLocal(
  messages: DevkitState['messages'],
): AIMessage | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (msg && AIMessage.isInstance(msg)) {
      return msg;
    }
  }
  return null;
}
