# 25 — Guia Completo de MCP (Model Context Protocol)

> **Para quem nunca mexeu com MCP:** Imagine que a IA (Gemini, Claude, etc.) é um arquiteto brilhante trancado numa sala sem mouse nem teclado. O **MCP (Model Context Protocol)** é o **cabo USB universal e seguro** que conecta esse arquiteto às ferramentas reais do seu projeto — sem dar acesso irrestrito ao seu computador.

---

## 1. Os 3 Pilares do MCP

Todo servidor MCP expõe até 3 tipos de capacidades padronizadas:

1. **Tools (Ferramentas — "Ações"):**
   - Funções executáveis que o modelo decide chamar passando argumentos JSON validados por **Zod**.
   - Podem ser **somente leitura** (`readOnlyHint: true`, ex.: inspecionar um arquivo `.glb`) ou **sensíveis / com efeito colateral** (ex.: gravar textura no disco ou rodar scripts de verificação — protegidas por aprovação humana **HITL**).
2. **Resources (Recursos — "Documentos e Estados ao Vivo"):**
   - Dados estruturados endereçados por URI (ex.: `covenant://devkit/design-tokens`).
   - Funcionam como arquivos virtuais somente leitura que alimentam o contexto da IA ou a base do RAG sem precisar inventar comandos.
3. **Prompts (Modelos de Receita — "Playbooks"):**
   - Receitas prontas e parametrizadas para tarefas recorrentes (ex.: `create-game-hud-from-figma`, `design-babylon-character-and-physics`).

---

## 2. Como o MCP Funciona neste Projeto (`apps/mcp`)

O pacote do servidor MCP fica em [`apps/mcp/`](../apps/mcp/README.md) e é compilado via `tsup` em dois formatos:

```mermaid
flowchart LR
  subgraph Clientes["Quem consome o MCP"]
    IDE["Editor / CLI (Antigravity, VS Code, Cursor)<br/>configurado em .mcp.json"]
    API["Back-end NestJS (McpDevkitBridgeService)<br/>conectado ao LangGraph"]
  end

  subgraph Transportes["Modos de Transporte"]
    STDIO["stdio (Subprocesso isolado)<br/>node apps/mcp/dist/index.js"]
    MEM["InMemoryTransport<br/>(Mesmo processo Node da API)"]
  end

  subgraph Server["@covenant/mcp/server (createCovenantMcpServer)"]
    T["Tools (Zod + Path Sandbox)"]
    R["Resources (JSON ao vivo)"]
    P["Prompts (Templates)"]
  end

  IDE -->|"MCP stdio"| STDIO --> Server
  API -->|"Padrão em runtime"| MEM --> Server
  API -->|"Opcional (MCP_TRANSPORT_MODE=stdio)"| STDIO
```

### Por que existem dois transportes (`in-memory` vs `stdio`)?

- **`in-memory` ([`server.ts`](../apps/mcp/src/server.ts) + `InMemoryTransport`):** usado por padrão pela API NestJS em runtime e testes. Evita custo de abrir subprocesso Node a cada boot e funciona de forma limpa dentro do container Docker (`api.Dockerfile`).
- **`stdio` ([`index.ts`](../apps/mcp/src/index.ts)):** usado por editores/IDEs (como VS Code e Antigravity via [`.mcp.json`](../.mcp.json) e [`.vscode/mcp.json`](../.vscode/mcp.json)) ou pela API quando `MCP_TRANSPORT_MODE=stdio`. **Regra de segurança:** ao iniciar via `stdio` a partir da API, apenas uma *allowlist* mínima de variáveis de ambiente (`PATH`, `NODE_ENV`, raiz do repo) é repassada — **nunca** `process.env` completo com senhas ou chaves de API.

---

## 3. Catálogo de Tools, Resources e Prompts do Servidor Devkit

### Tools (`10` ao todo: [`register-asset-tools.ts`](../apps/mcp/src/tools/register-asset-tools.ts), [`register-engine-tools.ts`](../apps/mcp/src/tools/register-engine-tools.ts) e [`register-knowledge-tools.ts`](../apps/mcp/src/tools/register-knowledge-tools.ts))

| Tool | Tipo | O que faz na prática | Segurança / Limite |
| :--- | :---: | :--- | :--- |
| `inspect_glb_asset` | Leitura | Faz parse binário de `.glb` 2.0 (sem decodificador nativo) e audita meshes, vértices, triângulos, ossos (`<= 64`), Draco/KTX2 e orçamento WebGL mobile. | Sandbox de caminho relativo (`resolveSafeWorkspacePath`) |
| `inspect_texture_assets` | Leitura | Escaneia `.webp`, `.png`, `.jpg`, `.svg`, `.ktx2`, lê dimensões reais e alerta sobre *power-of-two* e VRAM. | Somente leitura dentro do repo |
| `generate_procedural_texture` | Leitura ou Escrita (**HITL**) | Gera textura SVG determinística (`grid`, `hex-holo`, `metal-brushed`, `scanline-hud`, `checker-uv`). | Escrita restrita a `apps/web/public/assets/textures/generated/` + exige **HITL** quando grava arquivo |
| `simulate_havok_physics` | Leitura | Calcula altura de salto, tempo no ar, energia cinética e gera snippet `@babylonjs/havok` (`PhysicsAggregate`). | Argumentos estritos `.strict()` via Zod |
| `scaffold_babylon_scene` | Leitura | Gera esqueleto TypeScript *tree-shaken* para cenas Babylon.js + Havok compatível com Angular lazy loading e CSP. | Validação de módulo e `hardwareTier` |
| `build_character_blueprint` | Leitura | Monta e valida ficha de personagem sem classe (atributos, vitais, treino em cascata e contrato de rig GLB). | Usa domínio puro do `shared` |
| `audit_hud_tokens_and_contrast` | Leitura | Calcula contraste WCAG 2.2 AA/AAA entre dois hex, filtra design tokens e verifica limite de linhas por componente. | Somente leitura |
| `run_workspace_check` | Execução (**HITL**) | Executa script `npm run <check>` da *allowlist* (`typecheck:*`, `lint:*`, `audit:duplication`, `test:*`, `build:*`). | Sem shell (`shell: false`), timeout `120s`, **sempre exige aprovação humana (HITL)** |
| `search_devkit_knowledge` | Leitura | Busca por relevância na documentação pública do repositório (`README.md`, `AGENTS.md`, `apps/mcp/README.md`, `docs/*.md`, `_tokens.scss`) para respostas fundamentadas. | Somente leitura dentro da *allowlist* pública (`listAllowlistedKnowledgeFiles`) |
| `read_devkit_resource` | Leitura | Lê sob demanda o payload JSON ao vivo de qualquer Resource MCP registrado (`covenant://devkit/*`). | Restrito às URIs registradas em `register-devkit-resources.ts` |

### Resources (`5` URIs — [`register-devkit-resources.ts`](../apps/mcp/src/resources/register-devkit-resources.ts))

| URI | Nome | Conteúdo JSON Exposto |
| :--- | :--- | :--- |
| `covenant://devkit/architecture` | `devkit-architecture` | Stack oficial (Babylon.js, Havok WASM, Draco, Angular 22 `--game-*`, Blender/Figma MCP e portões de qualidade) |
| `covenant://devkit/design-tokens` | `design-tokens` | Propriedades CSS `--game-*` extraídas de `_tokens.scss` + orçamentos Web |
| `covenant://devkit/assets-manifest` | `assets-manifest` | Auditoria ao vivo das texturas e assets públicos em `apps/web/public/assets` |
| `covenant://devkit/babylon-havok-presets` | `babylon-havok-presets` | Presets físicos de cápsula de personagem e projétil para `@babylonjs/havok` |
| `covenant://devkit/character-catalog` | `character-catalog` | Origens, modelos 3D, presets, arquétipos emergentes e árvore de skills de `@covenant/shared` |

### Prompts (`3` Receitas — [`register-devkit-prompts.ts`](../apps/mcp/src/prompts/register-devkit-prompts.ts))

| Prompt | Parâmetro | Objetivo |
| :--- | :--- | :--- |
| `create-game-hud-from-figma` | `featureName` | Planejar e implementar overlay HUD Angular acessível (`WCAG AA`, `--game-*`, `<= 200` linhas) |
| `design-babylon-character-and-physics` | `characterName` | Fluxo completo Blender → `.glb` (Draco/WebP, `<= 64` ossos) → Babylon.js + cápsula Havok |
| `create-pbr-texture-pack` | `surfaceName` | Inspecionar, gerar/assar e empacotar texturas otimizadas (`WebP`/`KTX2`, `power-of-two`) |

> **Nota sobre Blender MCP (`mcp-for-blender`):** além do servidor próprio do repositório, `.mcp.json` configura o servidor externo `blender` (`uvx mcp-for-blender`), permitindo que agentes no editor controlem o Blender aberto localmente (câmera, materiais, cena, exportação). Veja os detalhes no [doc 28](28-guia-blender-e-ferramentas-do-projeto.md).

---

## 4. Como Testar e Depurar o MCP Localmente

1. **Compilar o servidor MCP:**

   ```bash
   npm run build:mcp
   ```

2. **Rodar a suíte de testes MCP (inclui handshake completo via `InMemoryTransport`):**

   ```bash
   npm run test:unit:mcp
   ```

3. **Inspecionar em modo CLI `stdio`:**

   ```bash
   node apps/mcp/dist/index.js
   ```

   *(Aguardará mensagens JSON-RPC 2.0 via entrada padrão e imprimirá `[covenant-devkit] stdio transport connected.` no `stderr`.)*

---

## 5. Checklist de Segurança para Novas Ferramentas MCP

1. Toda tool deve validar argumentos com `z.object(...).strict()` e descrições claras.
2. Qualquer acesso a disco deve passar obrigatoriamente por `resolveSafeWorkspacePath` ([`path-sandbox.util.ts`](../apps/mcp/src/utils/path-sandbox.util.ts)) bloqueando `..`, caminhos absolutos, bytes nulos e symlinks que escapem do repositório.
3. Nunca monte comandos via string concatenada (`exec`), use sempre `execFile` com `shell: false` e *allowlist* fixa.
4. Ferramentas que escrevem arquivos ou executam comandos devem exigir confirmação humana explícita (**HITL**) no orquestrador LangGraph.
5. Mantenha novas ferramentas e recursos alinhados ao namespace exclusivo `covenant-devkit` / `covenant://devkit/*` e à fronteira Anti-IP (`npm run audit:boundaries`).
