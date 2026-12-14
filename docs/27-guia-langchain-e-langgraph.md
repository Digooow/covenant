# 27 — Guia Completo de LangChain e LangGraph (Do Zero ao Grafo HITL)

> **Diferença fundamental em 1 frase:**
>
> - **LangChain** = a caixa de peças padronizadas para falar com modelos de IA, embeddings, prompts e ferramentas (`LLM + bindTools`).
> - **LangGraph** = o maestro/fluxograma com memória que decide **qual nó roda depois**, faz **loops** entre IA e ferramentas e sabe **pausar no banco de dados** esperando aprovação humana (**HITL**).

---

## 1. O Papel do LangChain (`@langchain/core` + `@langchain/google-genai`)

Sem um framework como o LangChain, cada provedor (Google Gemini, OpenAI, Anthropic, Ollama) teria um SDK e um formato de resposta completamente diferentes. O LangChain unifica isso em contratos padrão:

1. **Mensagens Tipadas:**
   - `SystemMessage`: regras fixas de comportamento e contexto RAG para o turno.
   - `HumanMessage`: o que o usuário pediu.
   - `AIMessage`: a resposta do modelo — pode conter texto final **ou** pedidos estruturados de ferramenta (`tool_calls`).
   - `ToolMessage`: a resposta da ferramenta MCP devolvida ao modelo para ele interpretar e responder em linguagem humana.
2. **Modelos de Chat (`BaseChatModel`) e Tool Calling (`bindTools`):**
   - No arquivo [`devkit-llm-factory.service.ts`](../apps/api/src/modules/devkit-agent/devkit-llm-factory.service.ts), `DevkitLlmFactoryService` cria:
     - `ChatGoogleGenerativeAI` com `bindTools(tools)` quando há `GEMINI_API_KEY`;
     - ou `DevkitDeterministicChatModel` (que também estende `BaseChatModel`) para funcionar offline e nos testes determinísticos do CI.
3. **Embeddings (`GoogleGenerativeAIEmbeddings`):**
   - Interface unificada (`embedQuery`, `embedDocuments`) usada pelo módulo de RAG para transformar perguntas e trechos de documentação em vetores.

---

## 2. O Papel do LangGraph (`@langchain/langgraph`)

Quando um agente precisa **buscar contexto (RAG) -> pensar -> chamar uma ferramenta MCP -> analisar o resultado -> chamar outra ou responder -> ou pausar para um humano aprovar**, uma chamada simples ao LangChain não basta. É aí que entra o **LangGraph**, modelando o agente como um **Grafo de Estados (`StateGraph`)**.

### Os 4 Conceitos Essenciais do LangGraph

1. **State (`Annotation.Root`):**
   - É a "prancheta compartilhada" que passa de mão em mão entre os nós do grafo.
   - Cada campo tem um **reducer** que define como atualizações são combinadas (ex.: `MessagesAnnotation` concatena mensagens novas ao histórico; contadores **por turno** nunca devem somar em cima de valores de turnos antigos salvos no checkpointer!).
2. **Nodes (Nós):**
   - Funções que recebem o `state` atual e retornam apenas os campos alterados:
     - `retrieve_context`: busca os top-K trechos relevantes no RAG híbrido;
     - `agent_planner`: invoca o LLM (LangChain) com a `SystemMessage` + contexto RAG + histórico da conversa;
     - `approval_gate`: chama `interrupt(payload)` para pausar a execução quando há ferramenta sensível;
     - `execute_mcp_tools`: executa as ferramentas no `@covenant/mcp` com timeout e OTel;
     - `rejection_summary`: registra rejeição limpa quando o humano nega a ação.
3. **Edges & Conditional Edges (Arestas):**
   - Conectam os nós. Arestas condicionais (`addConditionalEdges`) leem o `state` e decidem o próximo destino (ex.: ir para `approval_gate`, `execute_mcp_tools` ou `END`).
4. **Checkpointer (`PostgresSaver` / `MemorySaver`) + Human-in-the-Loop (`interrupt`):**
   - Ao identificar uma `thread_id` (UUID da conversa), o Checkpointer salva um *snapshot* do estado do grafo a cada passo no PostgreSQL (`checkpoints`, `checkpoint_blobs`, `checkpoint_writes`).
   - Quando `approval_gate` chama `interrupt(...)`, o grafo retorna imediatamente para o usuário com status `AWAITING_APPROVAL`.
   - Horas ou dias depois, quando o operador aprova ou rejeita na interface `/devkit`, a API chama `compiled.invoke(new Command({ resume: { approved, note } }), { configurable: { thread_id } })` e o LangGraph retoma exatamente daquele nó!

---

## 3. Diagrama do Grafo Corrigido (com RAG + HITL Transparente)

```mermaid
flowchart TB
  START((START)) --> RAG["1. retrieve_context<br/>(RAG Híbrido: pgvector + FTS + MCP Resources)"]
  RAG --> Planner["2. agent_planner<br/>(LangChain Gemini / Fallback com SystemMessage dinâmica)"]
  Planner -->|"Sem tool_calls ou stepsRemaining=0"| END((END))
  Planner -->|"Alguma tool sensível"| Gate["3. approval_gate<br/>(interrupt com TODAS as calls do turno)"]
  Planner -->|"Apenas tools de leitura"| Exec["4. execute_mcp_tools<br/>(@covenant/mcp + timeout + span OTel)"]
  Gate -->|"Humano aprova (Command resume)"| Exec
  Gate -->|"Humano rejeita"| Reject["5. rejection_summary"] --> END
  Exec -->|"Devolve ToolMessage e incrementa trace do turno"| Planner
```

---

## 4. Armadilhas Clássicas (Que Corrigimos Neste Repositório)

| Armadilha | Por que acontece | Solução definitiva aplicada |
| :--- | :--- | :--- |
| **Tokens e traces multiplicados no 2º turno** | `Checkpointer` recarrega o `state` do turno 1; reducers `prev + next` somam o turno 1 de novo no turno 2 | Rastrear apenas os tokens e traces **gerados na execução atual** (ou resetar acumuladores de turno no início do `runTurn`) |
| **`SystemMessage` repetido no histórico** | Passar `new SystemMessage(...)` na entrada de todo `runTurn` empilha múltiplos prompts de sistema no `MessagesAnnotation` | Guardar no `state.messages` apenas `Human`/`AI`/`Tool` e compor a `SystemMessage` (+ RAG) dinamicamente dentro do `agent_planner` |
| **HITL ocultando segunda tool call** | Exibir apenas `firstSensitive` quando o modelo pede 2 ferramentas no mesmo turno | Listar **todas** as chamadas pendentes do turno no payload `pendingApproval` |
| **Loop infinito de ferramentas** | LLM chama tools indefinidamente em caso de erro repetido | `stepsRemaining` (`MAX_GRAPH_STEPS = 6`) + `recursionLimit: 16` |
