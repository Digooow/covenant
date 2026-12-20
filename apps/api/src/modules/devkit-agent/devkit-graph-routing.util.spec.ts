import { AIMessage } from '@langchain/core/messages';
import { END } from '@langchain/langgraph';
import type { DevkitState } from './devkit-graph.helpers';
import {
  routeDevkitAfterApproval,
  routeDevkitAfterPlanner,
} from './devkit-graph-routing.util';

function stateWith(
  toolCalls: { name: string; args: Record<string, unknown> }[],
  stepsRemaining = 3,
): DevkitState {
  const aiMessage = new AIMessage({
    content: '',
    tool_calls: toolCalls.map((call, index) => ({
      id: `call-${index}`,
      name: call.name,
      args: call.args,
    })),
  });
  return {
    messages: [aiMessage],
    stepsRemaining,
    approvalDecision: null,
  } as unknown as DevkitState;
}

describe('devkit-graph-routing.util', () => {
  it('encerra o grafo quando o planner não pede ferramentas', () => {
    expect(routeDevkitAfterPlanner(stateWith([]))).toBe(END);
  });

  it('encerra o grafo quando os passos acabaram', () => {
    const state = stateWith([{ name: 'list_assets', args: {} }], 0);
    expect(routeDevkitAfterPlanner(state)).toBe(END);
  });

  it('exige aprovação humana para ferramenta sensível conforme o catálogo', () => {
    expect(
      routeDevkitAfterPlanner(
        stateWith([{ name: 'run_workspace_check', args: {} }]),
      ),
    ).toBe('approval_gate');
    expect(
      routeDevkitAfterPlanner(
        stateWith([{ name: 'generate_procedural_texture', args: {} }]),
      ),
    ).toBe('approval_gate');
  });

  it('executa direto ferramentas não sensíveis', () => {
    const state = stateWith([{ name: 'list_assets', args: {} }]);
    expect(routeDevkitAfterPlanner(state)).toBe('execute_mcp_tools');
  });

  it('segue para execução ou resumo de rejeição conforme a decisão', () => {
    const approved = {
      approvalDecision: { approved: true },
    } as unknown as DevkitState;
    const rejected = {
      approvalDecision: { approved: false },
    } as unknown as DevkitState;
    expect(routeDevkitAfterApproval(approved)).toBe('execute_mcp_tools');
    expect(routeDevkitAfterApproval(rejected)).toBe('rejection_summary');
  });
});
