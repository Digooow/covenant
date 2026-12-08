# 24 — Diagnóstico Técnico: Erros, Bugs e Lacunas em Infra, RAG, MCP, LangChain e LangGraph

> **Objetivo:** Registrar com precisão cirúrgica todos os bugs reais, falhas de arquitetura, riscos de segurança e lacunas encontrados na auditoria do subsistema **Infraestrutura + RAG + MCP + LangChain + LangGraph**, junto com a causa raiz, impacto e status da resolução.

---

## Resumo Executivo

| Código | Camada | Severidade | Problema Encontrado | Status |
| :--- | :--- | :---: | :--- | :---: |
| **ERR-01** | RAG / Banco | **Crítico** | Sistema de RAG inexistente (zero `pgvector`, zero embeddings, zero retriever no grafo) | **Corrigido (Verificado)** |
| **ERR-02** | LangGraph | **Crítico** | Acúmulo duplo de `tokensUsed` e `toolTraces` em conversas multi-turno na mesma thread | **Corrigido (Verificado)** |
| **ERR-03** | LangGraph | **Alto** | Duplicação de `SystemMessage` dentro do checkpoint a cada turno + `deleteThread` ignorado em `memory` | **Corrigido (Verificado)** |
| **ERR-04** | LangGraph / HITL | **Crítico** | Card de aprovação humana (HITL) exibe apenas a 1ª tool sensível, mas executa todas as tools do turno | **Corrigido (Verificado)** |
| **ERR-05** | MCP / Segurança | **Crítico** | Transporte `stdio` repassa `...process.env` inteiro (segredos da API) + ausência de timeout por tool | **Corrigido (Verificado)** |
| **ERR-06** | MCP / Contexto | **Médio** | Os 5 MCP Resources e 3 Prompts não são lidos nem usados pelo LangGraph nem visíveis na UI | **Corrigido (Verificado)** |
| **ERR-07** | LangChain / LLM | **Alto** | Fallback exibe `modelName` falso (`gemini-2.5-flash`) e Gemini não possui timeout/resiliência contra falha externa | **Corrigido (Verificado)** |
| **ERR-08** | Infra / Docker / OTel | **Alto** | Postgres sem `pgvector`, `.dockerignore` cega MCP/RAG no container Docker e OTel não instrumenta IA/RAG/MCP | **Corrigido (Verificado)** |

---

## Detalhamento Técnico dos Erros

### `ERR-01` — Ausência Total de RAG (Retrieval-Augmented Generation)

- **Onde ocorre:** Todo o módulo [`apps/api/src/modules/devkit-agent/`](../apps/api/src/modules/devkit-agent/), [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma) e [`infra/docker/docker-compose.yml`](../infra/docker/docker-compose.yml).
- **O que está acontecendo:** O agente Devkit recebe o prompt do usuário e chama o modelo diretamente sem buscar contexto na documentação do projeto (`docs/`, `AGENTS.md`, `README.md`), nos tokens de design (`_tokens.scss`), nos contratos compartilhados (`@covenant/shared`) ou nos Resources do MCP.
- **Impacto:** O agente não consegue responder perguntas fundamentadas sobre arquitetura, regras `P0-CI`, tokens ou mecânicas reais do repositório sem alucinar ou falhar no fallback offline.
- **Correção aplicada:** Criada tabela `DevkitKnowledgeChunk` (migração `20261201120000_add_devkit_rag_knowledge`), repositório [`devkit-rag.repository.ts`](../apps/api/src/modules/devkit-agent/devkit-rag.repository.ts) e serviço [`devkit-rag.service.ts`](../apps/api/src/modules/devkit-agent/devkit-rag.service.ts) com chunking de `docs/`, tokens e MCP Resources, busca híbrida **vetorial (`pgvector`) + lexical (`ts_rank_cd`) via RRF** (e fallback `memory-hybrid` com vetores determinísticos de 768 dimensões), além do nó `retrieve_context` no início do `StateGraph` LangGraph.

### `ERR-02` — Acúmulo Duplo de Tokens e `toolTraces` entre Turnos (Bug Multi-Turno)

- **Onde ocorre:** [`devkit-graph.helpers.ts`](../apps/api/src/modules/devkit-agent/devkit-graph.helpers.ts) (`DevkitGraphState.turnTokens` e `turnTraces`) + [`devkit-agent.service.ts`](../apps/api/src/modules/devkit-agent/devkit-agent.service.ts) (`persistAndAuditOutcome`).
- **Causa raiz:** O checkpointer do LangGraph (`PostgresSaver` / `MemorySaver`) persiste o estado por `thread_id`. Como os reducers anteriores eram `prev + next` e `prev.concat(next)`, no **2º turno** da mesma thread o grafo devolvia a soma acumulada (`T1 + T2`), e o `DevkitAgentService` somava novamente em `existing.totalTokensUsed + outcome.tokensUsed` (virando `T1 + T1 + T2`) e cobrava tokens duplicados no orçamento diário do Redis (`recordTokenUsage`). O mesmo acontecia com `toolTraces`, anexando traces de turnos anteriores à nova resposta.
- **Impacto:** Consumo falso da cota diária do usuário (EDoS prematuro) e histórico visual repetido de ferramentas.
- **Correção aplicada:** Substituídos `tokensUsed` e `toolTraces` por campos isolados por execução (`turnTokens` e `turnTraces` vinculados ao `runId` do turno), resetados automaticamente a cada novo turno e validados por teste multi-turno em [`devkit-langgraph.orchestrator.spec.ts`](../apps/api/src/modules/devkit-agent/devkit-langgraph.orchestrator.spec.ts).

### `ERR-03` — `SystemMessage` Duplicado no Checkpointer e `deleteThread` Incompleto

- **Onde ocorre:** [`devkit-langgraph.orchestrator.ts`](../apps/api/src/modules/devkit-agent/devkit-langgraph.orchestrator.ts) (`runTurn`) e [`langgraph-checkpointer.service.ts`](../apps/api/src/modules/devkit-agent/langgraph-checkpointer.service.ts) (`deleteThreadCheckpoints`).
- **Causa raiz:** `runTurn` passava `[new SystemMessage(DEVKIT_SYSTEM_PROMPT), new HumanMessage(params.prompt)]` em toda invocação. Em threads com 2 ou mais turnos, o `MessagesAnnotation` guardava múltiplos `SystemMessage` intercalados no histórico, desperdiçando tokens e degradando chamadas ao Gemini. Além disso, `deleteThreadCheckpoints` retornava cedo quando `mode !== 'postgres'`, deixando checkpoints órfãos na `MemorySaver`.
- **Correção aplicada:** `state.messages` armazena apenas `HumanMessage`, `AIMessage` e `ToolMessage`, enquanto o `SystemMessage` (com o bloco de contexto RAG) é montado dinamicamente na entrada do nó planner ([`devkit-graph-nodes.util.ts`](../apps/api/src/modules/devkit-agent/devkit-graph-nodes.util.ts)); `deleteThreadCheckpoints` agora aciona `memorySaver.deleteThread(threadId)` também em modo `memory`.

### `ERR-04` — Falha de Segurança HITL em Múltiplas Tool Calls (`Confused Deputy`)

- **Onde ocorre:** [`devkit-graph.helpers.ts`](../apps/api/src/modules/devkit-agent/devkit-graph.helpers.ts) (`buildPendingApprovalPayload`) e [`devkit-langgraph.orchestrator.ts`](../apps/api/src/modules/devkit-agent/devkit-langgraph.orchestrator.ts) (`runMcpToolsNode`).
- **Causa raiz:** Se o LLM emitir 2 chamadas de ferramenta no mesmo turno (por exemplo, `inspect_glb_asset` + `run_workspace_check` ou 2 chamadas sensíveis), `buildPendingApprovalPayload` exibia apenas `firstSensitive` na interface de aprovação. Quando o operador clicava em "Aprovar", `runMcpToolsNode` executava **todas** as chamadas do array `tool_calls`.
- **Impacto:** O aprovador humano não via todas as ações que estava autorizando.
- **Correção aplicada:** Expôs a lista completa de chamadas pendentes (`pendingCalls`, com nome, argumentos sanitizados e flag `sensitive`) no schema compartilhado, no payload HITL e no cartão da interface `/devkit`, garantindo transparência total antes da execução.

### `ERR-05` — Vazamento de Segredos no Transporte MCP `stdio` e Ausência de Timeouts

- **Onde ocorre:** [`mcp-session.factory.ts`](../apps/api/src/modules/devkit-agent/mcp-session.factory.ts) (`buildAllowedStdioEnv`) e [`mcp-devkit-bridge.service.ts`](../apps/api/src/modules/devkit-agent/mcp-devkit-bridge.service.ts).
- **Causa raiz:** `createStdioMcpSession` passava `env: { ...process.env, COVENANT_REPO_ROOT }` ao subprocesso MCP, expondo credenciais sensíveis da API (`DATABASE_URL`, `APP_ENCRYPTION_KEY`, `GEMINI_API_KEY`, `RESEND_API_KEY`) ao processo filho. Além disso, chamadas via `InMemoryTransport` não tinham timeout individual no bridge.
- **Correção aplicada:** Criada allowlist estrita em `buildAllowedStdioEnv` (`PATH`, `Path`, `SystemRoot`, `ComSpec`, `HOME`, `USERPROFILE`, `TMP`, `TEMP`, `NODE_ENV` + `COVENANT_REPO_ROOT`) e timeout explícito `MCP_TOOL_TIMEOUT_MS` em toda invocação de tool no bridge.

### `ERR-06` — Resources e Prompts MCP Ignorados em Runtime

- **Onde ocorre:** [`mcp-devkit-bridge.service.ts`](../apps/api/src/modules/devkit-agent/mcp-devkit-bridge.service.ts) e [`apps/mcp/src/`](../apps/mcp/src/).
- **Causa raiz:** Embora o `@covenant/mcp` exponha 5 Resources ricos (`architecture`, `design-tokens`, `assets-manifest`, `babylon-havok-presets`, `character-catalog`) e 3 Prompts úteis, o bridge apenas listava URIs e nunca lia o conteúdo nem o expunha para o grafo LangGraph ou para o RAG.
- **Correção aplicada:** `McpDevkitBridgeService` agora lista `resourceDescriptors` e `promptDescriptors` além de ler Resources ativamente (`readAllResources` alimentando o índice RAG), expõe as tools `search_devkit_knowledge` e `read_devkit_resource` em `@covenant/mcp` e exibe Resources/status RAG na interface `/devkit`.

### `ERR-07` — Metadata Falsa do Fallback LangChain e Falta de Resiliência no Gemini

- **Onde ocorre:** [`devkit-llm-factory.service.ts`](../apps/api/src/modules/devkit-agent/devkit-llm-factory.service.ts) e [`devkit-deterministic-model.util.ts`](../apps/api/src/modules/devkit-agent/devkit-deterministic-model.util.ts).
- **Causa raiz:** `getActiveProviderMeta()` sempre retornava `modelName: this.geminiModel` (`gemini-2.5-flash`) mesmo quando o sistema estava operando offline em `deterministic-fallback`. Além disso, chamadas reais ao `ChatGoogleGenerativeAI` não possuíam timeout nem fallback controlado em caso de erro `429`/rede, derrubando a requisição com HTTP `500`.
- **Correção aplicada:** `getActiveProviderMeta()` retorna `modelName: 'deterministic-router-v1'` quando em fallback, a invocação do Gemini usa `runWithTimeout` (`AI_TIMEOUT_MS`) com fallback gracioso automático em modo `auto`, e embeddings usam `GoogleGenerativeAIEmbeddings` (`outputDimensionality: 768`) com fallback determinístico offline (`hash-ngram-768`).

### `ERR-08` — Infraestrutura Docker Cega para MCP/RAG e Observabilidade OTel Ausente na Camada de IA

- **Onde ocorre:** [`infra/docker/docker-compose.yml`](../infra/docker/docker-compose.yml), [`.dockerignore`](../.dockerignore), [`infra/docker/api.Dockerfile`](../infra/docker/api.Dockerfile) e [`opentelemetry.service.ts`](../apps/api/src/common/telemetry/opentelemetry.service.ts).
- **Causa raiz:**
  1. O banco local no `docker-compose.yml` usa `postgres:16-alpine` (sem extensão `pgvector`).
  2. O `.dockerignore` ignora `docs`, `*.md` e `apps/web/*` (exceto `package.json`), fazendo com que `_tokens.scss`, `docs/` e metadados de assets não existam dentro do container de produção da API — quebrando ferramentas MCP (`audit_hud_tokens_and_contrast`, `inspect_texture_assets`) e o futuro RAG em produção.
  3. O `OpenTelemetryService` não cria spans nem contadores/histogramas para LangGraph, RAG, MCP ou chamadas LLM.
- **Correção aplicada:** Adotado `pgvector/pgvector:pg16` no Compose, CI e Testcontainers; `.dockerignore` + `api.Dockerfile` agora liberam seletivamente `AGENTS.md`, `README.md`, `docs/*.md` (excluindo subpastas de arte/assets privados), `apps/mcp/README.md`, `_tokens.scss` e `apps/web/public/assets/{models,textures,game}`; adicionado serviço opcional `api` (`--profile app`) no Compose; e instrumentado `OpenTelemetryService` com `recordAiExecution`, métricas `ai.devkit.*` e `snapshot.ai`.

---

## Continuidade — Pendências Planejadas Pós-Auditoria (`MEL-30`, `MEL-32` e `MEL-33`)

> **Status:** **Planejado (Prioridade Máxima `P0` / `P0-CI`)** em [`00-fila-prioritaria-melhorias.md`](00-fila-prioritaria-melhorias.md) e [`14-status-e-changelog-implementacao.md`](14-status-e-changelog-implementacao.md).

1. **`MEL-30` (Concorrência por Thread & Orçamento Lua no Redis):** em [`devkit-agent.service.ts`](../apps/api/src/modules/devkit-agent/devkit-agent.service.ts) e [`devkit-thread.repository.ts`](../apps/api/src/modules/devkit-agent/devkit-thread.repository.ts), reivindicar a thread atomicamente via `updateMany` condicional por `status`/versão antes de `runTurn`/`resumeTurn` (com idempotência de ferramenta e liberação em falha transitória); em [`devkit-agent-security.service.ts`](../apps/api/src/modules/devkit-agent/devkit-agent-security.service.ts), trocar leitura prévia + `INCRBY` pós-modelo por reserva atômica do teto via Lua no Redis e estorno/liquidação no `finally`, com testes de concorrência (`Promise.all`).
2. **`MEL-32` (SQL *Tagged Template* & Telemetria de Fallback no RAG):** em [`devkit-rag.repository.ts`](../apps/api/src/modules/devkit-agent/devkit-rag.repository.ts), substituir `$queryRawUnsafe`/`$executeRawUnsafe` por `$queryRaw`/`$executeRaw` com *tagged templates* parametrizadas e emitir log sanitizado + métrica nos blocos `catch` de `syncChunks` e `queryPgVectorHybrid` (mantendo o fallback em memória sem mascarar indisponibilidade).
3. **`MEL-33` (Bloqueio Preventivo em Skills, Testes & CI/CD):** adicionar regras em ESLint/scanners locais + [`quality-gate.spec.mjs`](../scripts/quality-gate.spec.mjs) + job `verify` de [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) proibindo `*Unsafe`, `catch {}` silencioso em repositórios e dependências órfãs/CLI 3D em `dependencies` de raiz (`gltfpack` / `langchain`).
