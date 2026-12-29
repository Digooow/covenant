# ADR-0003: Descontinuação da Versão Web 3D (Babylon.js / TypeScript) e Migração para Desktop (Unreal Engine 5.9 + C++20)

- Status: Aceito
- Data: 2026-12-28
- Sistemas afetados: `web`, `shared`, `api`, `docs`, `unreal-desktop`

## Contexto

O jogo evoluiu inicialmente como um protótipo **Web 3D** em Angular 22, Babylon.js 9, Havok Physics WASM, shaders GLSL/WGSL e Web Workers. Mesmo após otimizações sucessivas (`ADR-0001`, `ADR-0002`, docs 29/35/39/41/42), desempenho, qualidade gráfica, vista de longe e aproveitamento do hardware do PC não atingiram a régua desejada devido aos limites práticos de navegador (heap JS por aba, custo de envio até a GPU via navegador e comportamento heterogêneo de WebGPU/swapchain).

Por decisão do responsável em **2026-12-28**, formalizada no plano executável [`docs/43-plano-migracao-unreal.md`](../43-plano-migracao-unreal.md), o cliente 3D do Covenant migra para **Desktop em Unreal Engine 5.9 + C++20**, com servidor do mundo em **C# / .NET 10**.

## Decisão

1. **Plataforma oficial ativa do jogo — Desktop (Unreal Engine 5.9 + C++20):**
   - Cliente 3D em **Unreal Engine 5.9** (Windows, DirectX 12, **C++20**, Chaos, Slate em C++, MetaSounds) no repositório privado `covenant-jogo` (`C:\covenant-jogo`).
   - Servidor do mundo (movimento, combate, coleta, objetos fixos, construções, clima/vento) em **C# / .NET 10** com UDP (`GameNetworkingSockets 1.6` + `FlatBuffers`).
2. **Versão Web 3D descontinuada e congelada:**
   - `apps/web/src/app/features/world-sandbox/` (**Babylon.js 9**, **Havok WASM**, shaders GLSL/WGSL, `gpu-world/`, `vista/`, `sky-lab/`), `combat-arena/` e toda melhoria, correção visual ou otimização de cliente 3D em **Babylon.js / TypeScript** estão **descontinuados e congelados**.
3. **Código existente mantido apenas como referência:**
   - **NÃO apague** os arquivos TypeScript/Babylon.js presentes no repositório antes da Etapa 6 do [`doc 43`](../43-plano-migracao-unreal.md). Eles permanecem congelados **exclusivamente para guiar a refatoração/migração em C++ / C# / Unreal Engine**, gerar vetores de paridade (`vetores/*.json`, doc 43 §3.3) e alimentar o gerador offline até a Etapa 2 (`packages/world-gen`).
4. **O que permanece em TypeScript neste repositório (doc 43 §1–§6):**
   - API NestJS de contas, personagem, inventário, criação, livros, admin, notificações, clima e futuro chat (PostgreSQL/Neon + Redis).
   - Gerador offline do mundo (`packages/shared/src/domain/world-*.ts`).
   - GDDs em `docs/design-de-jogo/` e guia de estilo (`docs/30-guia-de-estilo-do-mundo.md`).
   - Futuro portal web reduzido apenas a **gerenciamento, inventário, criação, ficha, chat e download** (sem o mundo 3D em Babylon.js).
5. **Rotulagem obrigatória do backlog:**
   - Em [`docs/00-fila-prioritaria-melhorias.md`](../00-fila-prioritaria-melhorias.md), todas as melhorias técnicas, bugs e pendências exclusivos da versão Web 3D recebem **`[WEB-DESCONTINUADO]`** (não executar), e as features de produto do jogo recebem **`[MIGRAR UE5.9/C++ · REF. WEB DESCONTINUADA]`**.

## Alternativas consideradas

- **Continuar Web-first com WebGPU + Workers + KTX2 (`ADR-0001` / `ADR-0002`):** descartada pelo responsável; mesmo após múltiplas ondas de otimização, o custo de envio via navegador e os limites de vista longa/vegetação impediram atingir o nível alvo.
- **Empacotamento desktop via wrapper Web (Electron / WebView) sobre Babylon.js:** descartada porque mantém o mesmo motor JavaScript e gargalos de renderização/memória do navegador.
- **Unity 6.7:** registrada no `doc 43` apenas como **Plano B** caso a Etapa 1 da Unreal Engine 5.9 falhe.
- **Migração nativa para Unreal Engine 5.9 + C++20 e servidor C#/.NET 10 (escolhida):** entrega Nanite, iluminação/atmosfera nativas, streaming próprio em C++20, Slate versionável em texto e aproveitamento integral dos dados/regras já prototipados.

## Consequências

- **Positivas:**
  - Encerra esforço desperdiçado em otimizações de navegador, shims WebGPU/WebGL2 e cortes extremos de triângulos voltados a abas web.
  - Alinha o repositório ao plano executável de [`docs/43-plano-migracao-unreal.md`](../43-plano-migracao-unreal.md) sem descartar a API de contas/segurança auditada nem os GDDs.
  - Preserva o conhecimento técnico (fórmulas, biomas, astronomia, combate, economia e `ATLAS-82`) como referência e fonte de vetores de teste.
- **Negativas:**
  - Exige portar regras de mundo/combate/coleta/construção para C# e C++20 com vetores de paridade (`erro <= 1e-4`).
  - O repositório mantém código Web 3D congelado até a Etapa 6, exigindo sinalização explícita para impedir trabalho indevido em Babylon.js.
- **Riscos:**
  - Agentes futuros sugerirem melhorias ou correções em Babylon.js/TypeScript por lerem documentos antigos. Mitigado por `.agents/rules/plataforma-desktop-unreal-cpp.md` (espelhada em `.claude/rules/`), avisos no topo de `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `README.md` e rotulagem de `docs/00-fila-prioritaria-melhorias.md`.

## Regras derivadas (faça / nunca faça, verificáveis)

- **FAÇA:** use arquivos de `apps/web/src/app/features/world-sandbox/` e `packages/shared` exclusivamente como **referência** para migrar lógica, fórmulas e regras para **Unreal Engine 5.9 / C++20 / C# .NET 10** conforme [`docs/43-plano-migracao-unreal.md`](../43-plano-migracao-unreal.md).
- **FAÇA:** ignore itens `[WEB-DESCONTINUADO]` ao listar ou puxar tarefas de [`docs/00-fila-prioritaria-melhorias.md`](../00-fila-prioritaria-melhorias.md).
- **NUNCA FAÇA:** não proponha, priorize nem implemente novas features, otimizações GPU/WebGPU, correções visuais, shaders GLSL/WGSL ou refatorações em **Babylon.js** ou **TypeScript de cliente 3D**.
- **NUNCA FAÇA:** não apague `world-sandbox/` ou arquivos TS de referência antes da Etapa 6 do `doc 43` (o gerador offline ainda depende de ~40 arquivos dessa pasta até a Etapa 2).

## Validação

- [`docs/00-fila-prioritaria-melhorias.md`](../00-fila-prioritaria-melhorias.md) rotulado com `[WEB-DESCONTINUADO]` e `[MIGRAR UE5.9/C++ · C#]` sem ambiguidade.
- [`docs/adr/0001-arquitetura-web-alto-desempenho.md`](0001-arquitetura-web-alto-desempenho.md) e [`docs/adr/0002-arquitetura-multicore-workers-sab-compute.md`](0002-arquitetura-multicore-workers-sab-compute.md) marcados como substituídos por este ADR e pelo `doc 43`.
- Regras permanentes ativas em `.agents/rules/plataforma-desktop-unreal-cpp.md`, `.claude/rules/plataforma-desktop-unreal-cpp.md`, `AGENTS.md`, `CLAUDE.md` e `GEMINI.md`.
- `npm run format:check`, `npm run audit:boundaries`, `npm run audit:secrets` e `npm run verify:push` verdes.
