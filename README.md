<!-- markdownlint-disable MD033 MD041 -->

# Covenant Engine

**Plataforma e RPG autoral estilizado ("Atlas Vivo") construída em arquitetura full-stack distribuída:** interface **Angular 22 (Standalone + Signals + Zoneless)**, renderização 3D em **Babylon.js 9 + Havok Physics WASM**, contratos **Zod v4** em [`@covenant/shared`](packages/shared/README.md), servidor MCP [`@covenant/mcp`](apps/mcp/README.md) integrado ao **Blender**, orquestração **LangChain + LangGraph + Gemini + RAG Híbrido (`pgvector` + FTS)** e back-end **NestJS 11** BFF stateless sobre PostgreSQL 16, Redis 7, Kafka/Redpanda e MinIO/S3.

> **Ambiente online (Produção):** [`https://covenant-game.pages.dev`](https://covenant-game.pages.dev) (Cloudflare Pages + proxy same-origin -> Azure Container Apps `covenant-api` em `rg-covenant-prod`, Neon Postgres, Upstash Redis, Aiven Kafka e Resend; detalhes em [Infraestrutura e Deploy](docs/10-infraestrutura-docker-ci-cd-e-deploy.md)).

---

## Sumário

1. [Módulos e rotas](#módulos-e-rotas)
2. [Arquitetura e modelo de dados](#arquitetura-e-modelo-de-dados)
3. [Pipeline 3D, `ATLAS-82` e Devkit IA](#pipeline-3d-atlas-82-e-devkit-ia)
4. [Qualidade, portões e segurança](#qualidade-portões-e-segurança)
5. [Como executar](#como-executar)
6. [Estrutura do repositório](#estrutura-do-repositório)
7. [Documentação](#documentação)

---

## Módulos e rotas

| Módulo                        | Rota                                                                                        |                                 Acesso                                 | Estado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| :---------------------------- | :------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------: | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tela Inicial & Hub**        | `/` e `/inicio`                                                                             |                                Público                                 | **Ativo** (`TitleScreenComponent` sem topbar e com rodapé compacto `Créditos & Engines · Cookies & LGPD` exclusivo da Tela de Título → `HomeHubComponent` `/inicio` sem rodapé, sem jargão técnico de engine e com créditos/privacidade no menu `Configurações`; identidade Obsidian & Champagne Gold `#0B0D11` / `#12161E` frosted glass + `#D4AF37`, vidro translúcido oficial `.cov-glass-panel` e botões em vidro dourado `.cov-btn--primary`, escuro `.cov-btn--secondary` e pílula champanhe `Jogar`, selo e logotipo oficiais via `<img>` em `assets/brand/`, favicon `icon-covenant.png`, botão `Música: Ligada/Desligada`, fontes OFL auto-hospedadas `Cinzel`, `Plus Jakarta Sans`, `JetBrains Mono`, UI kit 9-slice em `ui-kit/`, 36 ícones em `icons/`, 6 cenários WebP responsivos gerados por `npm run assets:backdrops` a partir de `art-source/backgrounds/` e trava `Travar fundo e música por tela` nas Configurações)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Estúdio de Personagem 3D**  | `/personagem`                                                                               |                   Público (prévia) / Conta (salvar)                    | **Ativo** (Palco 3D em tela cheia `100vw×100vh` Babylon.js 9 + Havok WASM sobre o Pavilhão da Forja sem topbar/rodapé, selo SVG geométrico flutuante, dois painéis laterais translúcidos `320px` com cantos SVG, separadores finos, input sublinhado, barras `2px` e tooltips no hover, cenário travado no Pavilhão da Forja e personagem humano modular `chr_kit_*` na versão de perto (~4.500 triângulos com mapas de normal gravados) alinhado ao arco, controle direto no canvas sem botões de giro sob o avatar — arraste com o botão esquerdo para girar, roda para zoom e botão direito para voltar à posição inicial da câmera e travar/destravar o auto-giro —, com escolha de pele, cabelo, cor do cabelo e traje no painel _Identidade & Origem_; `Ficha & Prática` em vidro translúcido com modelo 3D isolado (fundo transparente), radar heptagonal, prática sem nível, caminhos emergentes e botões `Voltar ao Portal` / `Entrar no Mundo`; `Bazar de Chars`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Assistente Devkit IA**      | `/devkit`                                                                                   | `ADMIN` em produção (`authGuard` + `devkitGuard`) / Livre em `dev:web` | **Ativo** (exibido na UI apenas em modo dev ou para contas `ADMIN`; `StateGraph` LangGraph + Gemini/fallback + `@covenant/mcp/server` + `PostgresSaver` + RAG híbrido `pgvector`/FTS)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Biblioteca de Crônicas**    | `/biblioteca`, `/biblioteca/escrever`, `/biblioteca/:bookId` e `/biblioteca/:bookId/editar` |    Conta autenticada em produção (`authGuard`) / Livre em `dev:web`    | **MVP** (livros escritos por jogadores: rascunho privado → assinatura por personagem → publicação + evento Outbox `book.published`; texto versionado no MinIO/S3 e metadados no PostgreSQL via `BooksModule` em `/api/v1/books`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Exploração 3D (Protótipo)** | `/mundo/explorar`                                                                           |    Conta autenticada em produção (`authGuard`) / Livre em `dev:web`    | **Ativo (Protótipo)** (mundo persistente compartilhado _Terras de Porto Alvor_: grade hexagonal de cerca de 10 km que dá a volta nas duas direções, sem borda, com relevo suave sem degraus e chão pintado à mão (grama, terra, rocha nas encostas, areia na beira da água e terra batida em volta da praça), mar raso, árvores e pedras gerados por pedaços em volta do jogador, céu em degradê e sombras (exceto no tier `lite`), colisão Havok, praça de spawn com o pátio de treino e retorno à última posição; personagem humano modular `chr_kit_*` (corpo, cabelo, tom de pele e roupas por slot com animações de esqueleto; o seu personagem usa a versão de perto, ~4.500 triângulos, e os outros jogadores a versão de longe, ~1.800, ambas com mapas de normal gravados), controlador em Babylon.js 9 + Havok `PhysicsCharacterController` com arranque/parada firmes, pulo com tolerância de borda e degraus baixos, câmera livre contínua (arrastar com botão direito ou do meio gira, giro e inclinação amplos, zoom de 2 a 30 m) que não atravessa o relevo, andar clicando ou segurando o botão esquerdo no chão (1 clique direito para e 2 cliques direitos recentram a câmera), andar a 4,95 m/s, correr com `Shift` a 7,56 m/s, super corrida (`Shift` duas vezes ou clique duplo) a 11,25 m/s gastando Fôlego no HUD, dash com `W`/`A`/`S`/`D` duas vezes, botão `Recentrar câmera` que só alinha a direção (mantém zoom e inclinação), menu do navegador e botões voltar/avançar do mouse bloqueados no mundo, direcional de toque no celular, HUD sandbox `cov-sandbox-hud`, jogo ocupando a janela inteira com botões de minimizar (volta ao site com o mundo ainda conectado e aviso **Voltar ao jogo**), tela cheia real e sair, sync em `/ws/world-sync`, Redis Lua + Redpanda `covenant.world.presence.v1`) |
| **Mundo & Combate**           | `/mundo` e `/combate`                                                                       |    Conta autenticada em produção (`authGuard`) / Livre em `dev:web`    | **Em construção** (pré-visualizações de status, atalho para `/mundo/explorar`, HUD com nome do personagem ativo, hotbar `1`–`0` exclusiva para magias/habilidades/consumíveis e barra lateral retrátil de sistemas com hover + pin)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

---

## Arquitetura e modelo de dados

- **Monorepo npm Workspaces (`4` workspaces):**
  - `@covenant/shared` (`packages/shared`) — Contratos Zod v4 (`AccountProfileSchema`, `GoogleOAuthStartQuerySchema`, `AccountRoleSchema`, `Character*`, `Book*`, `WorldSync*`, `DevkitAgent*`, `audio.schemas`, `audio-taxonomy.schemas`, `events.schemas`, `rbac.schemas`, `telemetry.schemas`, `platform.constants`), utilitários (`formatUnknownError`) e domínio puro (regras de livros, validação de movimento autoritativo, catálogo, cenários/eventos, player personalizado com isolamento estrito e resolvedor adaptativo de trilha sonora em `soundtrack-{catalog,director,events,player,scenarios,selection}.ts`).
  - `@covenant/mcp` (`apps/mcp`) — Servidor MCP (`stdio` e `InMemoryTransport`) com `10` ferramentas, `5` resources (`covenant://devkit/*`) e `3` prompts.
  - `covenant-api` (`apps/api`) — API NestJS 11 BFF stateless com cookies `HttpOnly`, Argon2id, TOTP, Passkeys WebAuthn, Google OAuth2 PKCE, LGPD (`AccountGdprService`), `CharactersModule`, `BooksModule` (livros dos jogadores com conteúdo no MinIO/S3), `WorldModule` (`/ws/world` e `/ws/world-sync`), `DevkitAgentModule`, `EventsModule` (Outbox _atomic lease_ -> Kafka -> `/ws/world`) e `12` modelos / `5` enums no [`schema.prisma`](apps/api/prisma/schema.prisma) ([migração inicial](apps/api/prisma/migrations/20261201000000_init_covenant_schema/migration.sql) + [livros](apps/api/prisma/migrations/20261205120000_add_player_books/migration.sql)).
  - `covenant-web` (`apps/web`) — SPA Angular 22 Zoneless com tokens exclusivos `--game-*`, primitivos `.cov-*` (9-slice em `apps/web/public/assets/ui-kit/`), `cov-sandbox-hud` (`apps/web/src/app/shared/sandbox-hud/`), 36 ícones line-art (`icons/`), emblemas (`brand/`), fontes `.woff2` OFL em `fonts/`, motor musical dual-deck (`MusicPlayerService` + `MusicCrossfadeController` + `GameAudioDirectorStore` com `38` faixas curadas por audição real em `11` categorias e `19` subcategorias em `apps/web/public/assets/game/audio/`, separação estrita entre **Chilling / Relaxante** [`27`] e **Batalha & Fúria** [`11`], player personalizado `MusicPlayerDialogComponent` + `MusicTrackBrowserComponent` com listas independentes, filtros _Todas / Só Calmas / Só Energéticas_, bloqueio _"Nunca tocar"_, modos `Repetir` / `Playlist em ordem` / `Playlist aleatória` por lista para evitar repetição ao permanecer parado, seletor agrupado por subcategoria em Configurações, alternância `Ao fim: Repetir` / `Ao fim: Trocar`, `Travar fundo e música por tela`, e escolha **Parar / Diminuir / Continuar** ao minimizar via `AudioQuickMenuComponent` / `HudSettingsMenuComponent`) e CSP estrita (`'self'`, `blob:`, `'wasm-unsafe-eval'`).

---

## Pipeline 3D, `ATLAS-82` e Devkit IA

- **Renderização 3D Self-Hosted:** `/assets/draco/` e `/assets/havok/HavokPhysics.wasm` copiados no `postbuild` via [`scripts/sync-draco-assets.mjs`](scripts/sync-draco-assets.mjs), com fallback 2D/SVG para `webglcontextlost` e perfil `LITE`.
- **Pipeline Blender & Paleta `ATLAS-82`:** [`scripts/blender/atlas_studio_addon.py`](scripts/blender/atlas_studio_addon.py) + [`scripts/blender/atlas-palette.json`](scripts/blender/atlas-palette.json) + portão [`scripts/game-assets-gate.mjs`](scripts/game-assets-gate.mjs) (`npm run assets:gate`).
- **Configuração MCP & Skills Blender:** [`.mcp.json`](.mcp.json) e [`.vscode/mcp.json`](.vscode/mcp.json) registram `covenant-devkit` (`COVENANT_REPO_ROOT`) e `blender` (`uvx mcp-for-blender`); as skills `blender-core`, `blender-stylized-npr`, `blender-character-rigging`, `blender-animation`, `blender-game-optimization`, `blender-export-pipelines` e `blender-asset-qa` (`EL4CTEO/blender-skills`) ficam instaladas em `.agents/skills/`, `.claude/skills/` e `.gemini/skills/` junto às instruções de [`GEMINI.md`](GEMINI.md).

---

## Qualidade, portões e segurança

- **Precedência `P0-CI` (`AGENTS.md §0`):**
  - `npm run audit:boundaries` — Scanner Anti-IP e fronteira limpa (`0` violações permitidas).
  - `npm run assets:gate` — Valida paleta `ATLAS-82` e [`asset-manifest.json`](apps/web/public/assets/game/asset-manifest.json).
  - `npm run audit:sonar:local` — Paridade local integral SonarQube (`npm run lint` nos 4 workspaces TS + `lint:scripts` sobre `scripts/**/*.mjs` via [`eslint.config.mjs`](eslint.config.mjs), `jscpd` + `sonar-cpd-parity` Type-1/Type-2 `0%` e motores estáticos em `scripts/sonar-*-parity.mjs`, cobrindo `S3863`, `S9383`, `S1313`, `S4036`, `S6551`, `S7737`, `S7764`, `S7776`, `S7778`, `S7785`, `Web:S6842`, `Web:S6850`, `docker:S7020`, `secrets:S6698`, Python `python:S101`, `S107`, `S117`, `S1066`, `S1172`, `S1192`, `S1244`, `S3358`, `S3776`, `S6035`, `S7498`, `S7504`, `S8513`, `S8786`, `BLE001`/`RUF046`/`RUF100`, Markdown `MD*`, conflitos Git e bare imports Babylon via [`quality-gate-python.spec.mjs`](scripts/quality-gate-python.spec.mjs)).
  - `npm run format:check`, `npm run audit:secrets` (incluindo [`security-parity-checks.mjs`](scripts/security-parity-checks.mjs) contra ReDoS, cookies sem `secure: true` e hash não chaveado), `npm run audit:prisma`, `npm run audit:ui` (Desktop `1440×900` & Mobile `375×812` sem erros de console ou overflow), SAST CodeQL (`--codeql-sarif`), `npm run audit:ci` ([`ci-remote-status.mjs`](scripts/ci-remote-status.mjs) via API GitHub em Node + `.env`), `npm run audit:sonar` ([`.sonarcloud.properties`](.sonarcloud.properties) + leitura automática de `.env` via [`remote-env.mjs`](scripts/remote-env.mjs)) e `npm run verify:push` (incluindo [`world-sync.e2e-spec.ts`](apps/api/test/world-sync.e2e-spec.ts) e jornada Playwright de `/mundo/explorar`).

---

## Como executar

```bash
# 1. Instalar dependências e hooks Git
npm install

# 2. Subir infraestrutura local (Postgres pgvector, Redis, Redpanda, MinIO, Mailpit)
npm run infra:up

# 3. Gerar Prisma Client e aplicar migração inicial
npm run prisma:generate --workspace=covenant-api
npm run prisma:deploy --workspace=covenant-api

# 4. Compilar pacotes compartilhados e servidor MCP
npm run build:shared
npm run build:mcp

# 5. Iniciar API (porta 3000) e Front-end (porta 4200)
npm run dev:api
npm run dev:web
```

---

## Estrutura do repositório

```text
covenant/
├── apps/
│   ├── api/                 # covenant-api (NestJS 11 + Prisma 6.19 + LangGraph + Outbox)
│   ├── mcp/                 # @covenant/mcp (Tools, Resources covenant://devkit/* e Prompts)
│   └── web/                 # covenant-web (Angular 22 + Babylon.js 9 + Havok WASM + --game-*)
├── packages/
│   └── shared/              # @covenant/shared (Zod v4 + domínio puro)
├── .agents/                 # Regras e skills públicas: direção visual (`arte-*`), design de jogo (`jogo-*`), `arquitetura-adr` e Blender (`blender-*`)
├── .claude/                 # Espelho para Claude Code (`rules/`, `skills/` e `agents/` com 4 especialistas de jogo)
├── .gemini/                 # Espelho de skills Blender para Gemini CLI (`skills/blender-*`)
├── art-source/              # Fontes-mestre 3D/2D e mockups de UI de referência (ui-mockups/) fora do runtime web
├── assets/krita-imagens/    # Fontes autorais Krita
├── docs/                    # Documentação arquitetural e guias técnicos
├── infra/                   # Docker Compose, api.Dockerfile e stack Grafana/OTel/Prometheus/Loki/Tempo
├── eslint.config.mjs        # Config ESLint + SonarJS + Prettier para scripts/**/*.mjs (`lint:scripts`)
└── scripts/                 # Portões CI/Sonar/Docker/Secrets/UI/Assets/Anti-IP, inspeção remota (`audit:ci`) e Blender
```

---

## Documentação

- [Contrato de Engenharia (`ARCHITECTURE.md`)](docs/ARCHITECTURE.md)
- [Fila Prioritária de Melhorias](docs/00-fila-prioritaria-melhorias.md)
- [Visão Geral e Roadmap](docs/00-visao-geral-e-roadmap.md)
- [Arquitetura do Monorepo](docs/01-arquitetura-monorepo-e-padroes.md)
- [Front-end Angular e HUD](docs/02-frontend-angular-hud-e-estado.md)
- [Motores Gráficos Babylon.js 9 & Havok](docs/03-motores-graficos-phaser-e-threejs.md)
- [Back-end NestJS, Auth e Segurança](docs/04-backend-nestjs-auth-e-seguranca.md)
- [PostgreSQL e Prisma](docs/05-banco-de-dados-postgresql-e-prisma.md)
- [Redis e Kafka/Redpanda](docs/06-cache-redis-e-eventos-kafka.md)
- [Infraestrutura Docker, CI/CD e Deploy](docs/10-infraestrutura-docker-ci-cd-e-deploy.md)
- [Status Real e Changelog](docs/14-status-e-changelog-implementacao.md)
- [Registro da Separação Arquitetural](docs/23-plano-separacao-e-evolucao-ia-infra.md)
- [Guias IA / MCP / RAG / LangGraph / Blender (`docs/24..28`)](docs/25-guia-mcp-model-context-protocol.md)
