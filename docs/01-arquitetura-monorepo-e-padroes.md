# 01 — Arquitetura do Monorepo e Padrões de Engenharia

## 1. Estrutura de Diretórios (`covenant`)

```text
covenant/ (Monorepo Covenant Engine)
├── apps/
│   ├── web/                               # Front-end Angular 22 Zoneless + Babylon.js 9 + Havok WASM
│   │   ├── cloudflare/                    # Proxy same-origin api-proxy.ts para Cloudflare Pages
│   │   ├── functions/                     # Pages Functions (/api/*, /health/*, /socket.io/*)
│   │   ├── public/assets/                 # backgrounds/, brand/, draco/, fonts/, game/, havok/, icons/, models/, textures/, ui-kit/
│   │   └── src/app/
│   │       ├── core/                      # AuthGuard, AdminGuard, Interceptors, Telemetry, Engine Ports (Babylon/Havok), Signal Stores
│   │       ├── shared/                    # Design System HUD (--game-* / .cov-*), sandbox-hud/, diálogos, diretivas ([covRequiresAccount])
│   │       └── features/
│   │           ├── title-screen/          # Tela Inicial (/) sem barra superior
│   │           ├── home-hub/              # Hub Inicial (/inicio)
│   │           ├── character-studio/      # Estúdio de Personagem (/personagem) + Holograma 3D + Prática + Bazar
│   │           ├── books/                 # Biblioteca de Crônicas (/biblioteca) — rascunho, assinatura e leitura
│   │           ├── combat-arena/          # Protótipo de combate (/combate/arena — MEL-21, substituído por MEL-43)
│   │           ├── world-sandbox/         # Mundo 3D (/mundo/explorar) — 274 arquivos em services/ (reorganização planejada em MEL-79)
│   │           ├── devkit-agent/          # Assistente Devkit IA (/devkit) — LangGraph + RAG + MCP HITL
│   │           ├── admin-console/         # Ops Console Admin (/admin) — 6 abas (overview, users, database, redis, kafka, telemetry)
│   │           └── under-construction/    # Pré-visualizações protegidas de /mundo e /combate
│   │
│   ├── api/                               # Back-end NestJS 11 (REST + WebSockets + Outbox Workers)
│   │   ├── prisma/                        # schema.prisma (14 modelos, 7 enums) e 10 migrações
│   │   └── src/
│   │       ├── common/                    # Guards RBAC/CSRF/Throttle, Zod Pipe, Filters, Telemetry OTel
│   │       ├── infra/                     # PrismaService, RedisService, KafkaService, S3ObjectStorageAdapter
│   │       └── modules/                   # 14 módulos:
│   │           ├── admin/                 # /api/v1/admin/* (@Roles('ADMIN'), @Scopes('ops:admin'), AdminMfaGuard)
│   │           ├── auth/                  # BFF Sessão opaca Redis, Argon2id, TOTP, Passkeys WebAuthn, Google OAuth, LGPD
│   │           ├── books/                 # /api/v1/books — livros do servidor + moderação (Postgres + MinIO/S3 + Outbox)
│   │           ├── characters/            # CRUD personagens livres + alocação atômica + vitais
│   │           ├── combat/                # Protótipo de combate (MEL-21, substituído por MEL-43 no mundo)
│   │           ├── crafting/              # Criação autoritativa via /ws/world-sync + fila Redis + XP/inventário (MEL-46; ajustes em MEL-74)
│   │           ├── devkit-agent/          # StateGraph LangGraph + RAG pgvector/FTS + bridge @covenant/mcp
│   │           ├── events/                # OutboxRelay (atomic lease) + Consumidores Kafka idempotentes
│   │           ├── health/                # /health/live e /health/ready
│   │           ├── inventory/             # Inventário real e skills salvas (MEL-46)
│   │           ├── notifications/         # Adapter SMTP/Resend para OTP cifrado via Kafka
│   │           ├── system/                # /api/v1/system/bootstrap, telemetria RUM/world-perf/errors e snapshot admin
│   │           ├── weather/               # /api/v1/world/weather — clima real Open-Meteo/NWS + cache (MEL-62)
│   │           └── world/                 # WorldGateway (/ws/world), WorldSyncGateway (/ws/world-sync), WorldPresenceStore & WorldLastPositionStore
│   │
│   └── mcp/                               # Servidor MCP Devkit (@covenant/mcp, stdio / InMemoryTransport)
│       └── src/
│           ├── services/                  # GLB Inspector, Texture Toolkit, Babylon/Havok Scaffold, HUD/WCAG, Runner
│           ├── tools/                     # 10 tools tipadas (Zod v4) incluindo RAG + checagens de workspace em allowlist (typecheck, lint, testes, build)
│           ├── resources/                 # 5 recursos covenant://devkit/* para arquitetura, tokens e assets
│           └── prompts/                   # 3 prompts guiados (HUD a partir do Figma, personagem Blender -> Babylon.js + Havok, pacote de texturas PBR)
│
├── packages/
│   └── shared/                            # Contratos únicos (@covenant/shared — Zod v4 + Domínio puro)
│       └── src/
│           ├── constants/                 # platform.constants.ts (rotas, cenários e escopos)
│           ├── domain/                    # 53 módulos puros (book-*, character-*, crafting/items, sky-*, soundtrack-*, world-*)
│           ├── schemas/                   # 21 módulos Zod (.ts) + audio-taxonomy.data.json (account-privacy, admin, audio*, auth*, book, character, combat, crafting, devkit-agent, environment, events, health, inventory, rbac, telemetry, world-perf, world-sync, world-weather)
│           ├── types/                     # AsyncState e helpers tipados
│           └── utils/                     # formatUnknownError
│
├── art-source/                            # Fontes-mestre 3D/2D preservadas fora do runtime web e do Git (`.gitignore`)
├── docs/                                  # Documentação arquitetural e guias técnicos IA/MCP/Blender
├── infra/                                 # docker/ (Compose, Dockerfile multi-stage) e observability/
├── scripts/                               # Portões quality-gate, ui-quality-gate, audit:boundaries, assets:gate, world-biome-map (mapa de biomas), blender/
├── .agents/, .claude/ & .gemini/            # Regras e skills públicas (arte-* e blender-*)
├── .vscode/mcp.json & .mcp.json           # Registro MCP (covenant-devkit + blender)
└── AGENTS.md / CLAUDE.md / GEMINI.md / README.md
```

---

## 2. Fronteira Anti-IP & Qualidade Estética (`--game-*` / `ATLAS-82`)

1. **Namespaces Exclusivos:** toda a UI do front-end utiliza exclusivamente variáveis `--game-*` em [`_tokens.scss`](../apps/web/src/styles/_tokens.scss) e classes `.cov-*` em [`_primitives.scss`](../apps/web/src/styles/_primitives.scss).
2. **Gate Automatizado (`npm run audit:boundaries`):** valida `packages/`, `apps/`, `scripts/`, `infra/`, `.github/`, `.vscode/`, `.agents/`, `.claude/`, `.gemini/` e `docs/` garantindo zero importações, tokens ou terminologia de propriedade intelectual externa.
3. **Gate de Assets (`npm run assets:gate`):** valida a paleta oficial `ATLAS-82` em texturas/sprites e conformidade de licenças CC0/autorais no manifesto [`asset-manifest.json`](../apps/web/public/assets/game/asset-manifest.json).

---

## 3. Fluxo de Compartilhamento de Contratos (`packages/shared`)

```mermaid
flowchart LR
  Zod["@covenant/shared (Schemas Zod v4 + Regras Puras)"] --> Web["covenant-web (Angular Signals & Forms)"]
  Zod --> API["covenant-api (NestJS ZodValidationPipe)"]
  Zod --> MCP["@covenant/mcp (Tools & Resources)"]
  API -->|"Persiste via Repositórios"| DB[("PostgreSQL + pgvector")]
  API -->|"Emite Outbox / Streams"| Kafka[["Redpanda / WebSockets"]]
```

A fonte única da verdade (**Single Source of Truth**) reside em `@covenant/shared`: qualquer evolução em contratos de conta (`Account`), personagem (`Character`), RAG/MCP (`DevkitAgent`) ou telemetria é propagada com segurança em tempo de compilação para API, Web e servidor MCP.

---

## 4. Padrões Inegociáveis de Código e Qualidade

Todas as regras de SOLID (SRP `<= 300`/`<= 200` linhas, OCP, LSP, ISP, DIP), trava anti-corrida (Redis Lua atômico, rollback de idempotência Kafka, *atomic lease* Outbox), SonarQube zero issues/CPD e verificação visual no browser seguem o contrato normativo em [`ARCHITECTURE.md`](ARCHITECTURE.md) e [`AGENTS.md`](../AGENTS.md).
