# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

**[AGENTS.md](AGENTS.md) is the binding rulebook for this repo. Read it first.** It is backed by [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (the code-quality contract, with forbidden and approved examples) and [docs/21-qualidade-de-codigo-sonarqube-e-regras.md](docs/21-qualidade-de-codigo-sonarqube-e-regras.md) (the Sonar rule catalog). Docs, UI strings, exception messages and commit context are in Brazilian Portuguese; keep new user-facing text and docs in pt-BR.

> **Plataforma Oficial (`ADR-0003`, 2026-12-28 — [docs/43-plano-migracao-unreal.md](docs/43-plano-migracao-unreal.md)):** o jogo 3D agora é **Desktop em Unreal Engine 5.9 (C++20, Slate, Chaos)** + **servidor do mundo em C# / .NET 10** (`C:\covenant-jogo`). A **versão Web 3D** (`world-sandbox/`, **Babylon.js 9**, **Havok WASM**, shaders GLSL/WGSL, `combat-arena/`) está **DESCONTINUADA e CONGELADA** — **não proponha nem implemente melhorias ou features nela**; mantenha o código apenas como referência para migração em C++/C#/Unreal Engine até a Etapa 6 do `doc 43`. Permanecem em TypeScript neste repo apenas a API NestJS (contas/inventário/criação/livros/admin/clima/futuro chat), o gerador offline do mundo (`packages/shared/src/domain/world-*.ts`), os GDDs e o futuro portal web de gerenciamento/chat sem 3D.

## Project

Covenant Engine is a stylized RPG platform ("Atlas Vivo") in an npm-workspaces monorepo:

| Workspace          | Path              | Stack                                                                                       | Tests                                                 |
| :----------------- | :---------------- | :------------------------------------------------------------------------------------------ | :---------------------------------------------------- |
| `@covenant/shared` | `packages/shared` | Zod v4 contracts + pure domain, built with tsup                                             | Vitest                                                |
| `@covenant/mcp`    | `apps/mcp`        | MCP server (stdio + `./server` export for in-memory use)                                    | Vitest                                                |
| `covenant-api`     | `apps/api`        | NestJS 11 stateless BFF, Prisma 6 (Postgres 16 + pgvector), Redis, Kafka/Redpanda, MinIO/S3 | Jest 30                                               |
| `covenant-web`     | `apps/web`        | Angular 22 (standalone, signals, zoneless), Babylon.js 9 + Havok WASM                       | Vitest through `@angular/build:unit-test`, Playwright |

`@covenant/shared` and `@covenant/mcp` are consumed from their **built `dist/`**. Run `npm run build:shared` (and `build:mcp` for the API or devkit work) before typechecking, testing or running `api`/`web`, and again after changing them.

## Commands

```bash
npm install                     # also installs the git hooks (.githooks) via `prepare`
npm run infra:up                # local Postgres(pgvector)/Redis/Redpanda/MinIO/Mailpit (infra/docker/docker-compose.yml, needs .env)
npm run prisma:generate --workspace=covenant-api
npm run prisma:deploy   --workspace=covenant-api   # prisma:migrate for new dev migrations
npm run build:shared && npm run build:mcp
npm run dev:api                 # Nest on :3000
npm run dev:web                 # ng serve on :4200; proxy.conf.json forwards /api, /health, /socket.io to :3000
```

Per-workspace scripts follow the pattern `<task>:<shared|api|web|mcp>`, for example `typecheck:api`, `lint:web` or `test:unit:shared`. Plain `typecheck`, `lint` and `test:unit` run every workspace.

Running a single test:

```bash
npm run test --workspace=covenant-api -- auth.service              # Jest path/regex, rootDir src, *.spec.ts
npm run test --workspace=@covenant/shared -- soundtrack            # Vitest filter (same for @covenant/mcp)
npm run test --workspace=covenant-web -- --watch=false --include src/app/core/stores/auth-iam.spec.ts
npm run test:e2e --workspace=covenant-api -- characters            # test/*.e2e-spec.ts, Supertest with mocked infra
npm run test:integration:tc --workspace=covenant-api               # Testcontainers: real PG/Redis/Redpanda/S3
npm run test:e2e --workspace=covenant-web -- e2e/<file>.e2e.ts     # Playwright (testMatch **/*.e2e.ts)
node --test --test-name-pattern="<name>" scripts/quality-gate.spec.mjs
```

### Gates (CI parity)

- `npm test` runs `scripts/run-verify-suite.mjs --mode=test`: all static gates plus unit tests, in parallel waves.
- `npm run verify:commit` is the pre-commit hook. It checks secrets, plus Sonar parity rules, Prettier and CPD on **staged** files, and runs `audit:prisma` when Prisma files change.
- `npm run verify:push` is the pre-push hook and gives full CI parity: secrets, boundaries, Sonar LOC budget, Prisma and format checks, deps audit, typecheck, lint, duplication, quality-gate tests, unit tests, API E2E, builds, `audit:ui`, web E2E and the Docker build. Results are cached by tree SHA.
- Before any push, `npm run audit:sonar` checks the remote SonarCloud gate.
- The other gates are `audit:sonar:local` (lint + CPD), `format:check`, `audit:duplication` (0% Type-1/Type-2 CPD), `audit:boundaries` (anti-IP scanner, must report 0), `assets:gate` (ATLAS-82 palette + asset manifest), `audit:ui` (contrast/overflow/typography at 1440×900 and 375×812) and `audit:secrets`/`audit:prisma`.

ESLint runs with `--max-warnings=0`. The shared config [eslint.base.mjs](eslint.base.mjs) includes SonarJS plus complexity and size limits. The Sonar zero-issue policy covers every severity, including INFO.

**"Never fail twice":** when a new CI, Sonar, lint, Docker or E2E failure gets fixed, the same change must add a local check in `eslint.base.mjs`, `scripts/sonar-parity-rules.mjs`, `scripts/sonar-cpd-parity.mjs` or `scripts/ci-parity-checks.mjs`, **plus** a regression case in `scripts/quality-gate.spec.mjs`.

## Architecture

### Contracts flow from `@covenant/shared`

All Zod schemas, enums, constants and event payloads (`schemas/`, `constants/`, `domain/`, `types/`) live only in `packages/shared/src`. API and web both import them, and duplicating them in an app is forbidden. The API validates every boundary (body, query, params, WS events, Kafka messages) with `ZodValidationPipe` using `.strict()` schemas. Env vars are validated fail-fast in `apps/api/src/config/env.schema.ts`.

### API layering (`apps/api/src`)

A request passes through the global guard chain in `common/guards/global-guard-chain.ts` (`CsrfOriginGuard`, then the IP throttler, then the session guard, where routes are private unless marked `@Public()`, then RBAC, then the per-account throttler), then `ZodValidationPipe`, then a **thin controller**, then a **service** (business rules), then a **repository** (the only layer that uses `PrismaService`).

- `common/` holds the guards, pipes, filters (`GlobalExceptionFilter`), decorators, middleware, security and telemetry.
- `infra/` holds the Prisma, Redis and Kafka services, plus `object-storage.port.ts` with its S3 adapter. Services depend on ports, not concrete infra.
- `modules/`:
  - `auth` is split by concern: credentials, session issuing and refresh, OTP, TOTP MFA, passkeys/WebAuthn, Google OAuth PKCE, recovery, GDPR/LGPD and an outbox publisher.
  - The others are `admin`, `books`, `characters`, `devkit-agent`, `events`, `notifications`, `world` (Socket.IO gateways `/ws/world` and `/ws/world-sync`), `system` (telemetry ingestion) and `health`.
- Unit tests mock Prisma with `createDeepPrismaMock()` from `src/testing/prisma-mock.helper.ts`.

### State and concurrency invariants (enforced in review)

- The backend is stateless. Sessions are opaque BFF sessions in Redis behind `HttpOnly` `__Host-`/`__Secure-` cookies, with no JWT in the browser. OTPs, WebAuthn and OAuth challenges, and rate-limit counters also live in Redis.
- Security counters use atomic `INCR`+`EXPIRE` Lua scripts, never get-then-set.
- Never write or delete Redis keys before the Postgres `UNIQUE` insert or update succeeds. A `P2002` must not erase another account's state.
- **Transactional Outbox:** each domain mutation and its `OutboxEvent` share one short transaction. `OutboxRelayService` claims batches with an atomic-lease CTE (`FOR UPDATE SKIP LOCKED` inside `UPDATE ... RETURNING`, lease stored in `processedAt`), then publishes to Kafka.
- Kafka consumers extend `base-idempotent-kafka.consumer.ts`: an `SET NX` idempotency key per `eventId`. The lock is **released in `catch`** before rethrowing a transient failure so retry or DLQ (`covenant.dlq.v1`) works.
- No external I/O (HTTP, S3, Kafka) inside `prisma.$transaction`. Use `$queryRaw` with tagged templates only, never `$queryRawUnsafe`.
- Queries use an explicit `select`, avoid N+1 (no queries in loops), and list endpoints are always paginated (`findMany` needs `take`, page size capped at 50 or less, e.g. `ADMIN_MAX_PAGE_LIMIT = 50` in `@covenant/shared`, cursor pagination for feeds and rankings). Heavy files go to MinIO/S3 through presigned URLs; Postgres stores metadata only.

### Devkit AI agent

`apps/api/src/modules/devkit-agent` runs a LangGraph `StateGraph` (`devkit-langgraph.orchestrator.ts`). It uses Gemini, with a deterministic fallback model when there is no key, and `PostgresSaver` checkpoints that make human-in-the-loop resumable runs possible. Hybrid RAG combines pgvector and full-text search (`devkit-rag.*`). Tools come from `@covenant/mcp/server` over an in-memory transport (`mcp-devkit-bridge.service.ts`). The same MCP server runs as stdio `covenant-devkit` in `.mcp.json`, next to a `blender` MCP server, and needs `npm run build:mcp` first.

### Web (`apps/web/src`)

- `app/core/` holds the signal-based stores (`*.store.ts`: auth, audio, quality, world ticker, privacy consent…), interceptors (auth, trace), `authGuard`, telemetry, audio (dual-deck `MusicPlayerService` + `GameAudioDirectorStore`) and `engine-ports/` (Babylon/Havok stage utilities behind an `avatar-stage.port.ts` abstraction).
- `app/features/` holds the lazy-loaded routes: `title-screen` (`/`), `home-hub` (`/inicio`), `character-studio` (`/personagem`, full-screen 3D), `devkit-agent` (`/devkit`, behind auth + `devkitGuard`), `books` (`/biblioteca`), `world-sandbox` (`/mundo/explorar`), `admin-console` (`/admin`, behind auth + `adminGuard`) and `under-construction` (`/mundo`, `/combate`).
- Stores and services must not touch the DOM (`document.querySelector`). Use directives and `viewChild`.
- Styling uses only the `--game-*` tokens in `src/styles/_tokens.scss` and the `.cov-*` primitives. The strict CSP allows no `innerHTML` and no inline scripts.
- Draco decoders and the Havok WASM are copied into `public/assets` by `scripts/sync-draco-assets.mjs`, which runs automatically as `prestart`/`prebuild`.
- Production runs on Cloudflare Pages. `apps/web/functions/` and `cloudflare/api-proxy.ts` proxy `/api`, `/health` and `/socket.io` same-origin to the Azure Container Apps API.

## Game-studio skills and agents

Game design work uses the pt-BR skills in `.claude/skills/` (mirrored in `.agents/skills/`) and the subagents in `.claude/agents/`, adapted from Claude Code Game Studios (MIT):

- Skills: `covenant-entrega-continua` (auto-commit + push / PR at task completion after `P0-CI` gates and `npm run audit:ci`, mirrored with `.agents/rules/entrega-push-automatico.md`), `covenant-blindagem-tecnica` (concurrency CAS/Lua, Babylon `dispose()` cleanup, zero `$queryRawUnsafe`, zero silent `catch {}`, clean deps, Compose loopback & CI guards — see `MEL-30`–`MEL-33`), `jogo-design-sistema` (one GDD in `docs/design-de-jogo/`), `jogo-revisao-design`, `jogo-balanceamento`, `arquitetura-adr` (ADRs in `docs/adr/`) and `jogo-auditoria-seguranca` (cheats and exploits).
- Terrain: `terreno-3d-pbr` (mirrored in `.agents/skills/`) holds the world-ground manual adapted to Babylon.js: what exists vs. what is new, GPU cost per tier, hex-tiling/height-blend GLSL, a Python cavity + channel-packing script, and the flow for generating new terrain layers. Read it before touching the terrain shader, mesh or textures.
- Agents: `designer-de-jogo`, `designer-de-economia`, `programador-de-rede`, `lider-de-qa`.

- Blender skills (copied from EL4CTEO/blender-skills, MIT, each with a pt-BR "No Covenant" section that wins on conflict, mirrored across `.agents/skills/`, `.claude/skills/` and `.gemini/skills/`, integrated with `GEMINI.md`): `blender-core` (start here), `blender-asset-qa`, `blender-stylized-npr`, `blender-character-rigging`, `blender-animation`, `blender-game-optimization`, `blender-export-pipelines`. Their scripts need Blender 5.2+; export to the web with `--preset web --draco` (Babylon only decodes Draco). The live bridge is the `blender` MCP server in `.mcp.json`, which needs Blender open on the owner's PC with the MCP for Blender add-on running.

These never override `AGENTS.md` or `docs/ARCHITECTURE.md`.

## Regras de Pipeline 3D (Covenant)

1. PROIBIDO editar vértices manualmente via `bmesh` ou `mesh.vertices` para corrigir anatomia facial. Use apenas Shape Keys, Rig/Bones ou assets modulares pré-existentes.
2. NÃO use texturas difusas geradas pelo Tripo3D diretamente. Aplique materiais procedurais/estilizados com paletas de cor controladas. Exceção (decisão de 2026-12-11): personagens jogáveis entram como **modelo inteiro** do Tripo (variações feitas pela edição do próprio Tripo), com a textura original; o Blender só faz rig, LOD e exportação.
3. Antes de aprovar qualquer variação facial, renderize um close-up em alta resolução (1024x1024) em visão frontal e 3/4 com iluminação neutra e compare explicitamente com `refs/estilo_alvo.png`.
4. Se um ajuste de malha gerar clipping ou buracos após 2 tentativas, pare e reporte o problema ao responsável.

## Rules that commonly trip up changes

- **UI Rule Zero:** never replace, simplify or redesign an existing screen, 3D scene, material or animation without explicit user approval. A UI change counts as done only after a real browser before/after check at 1440×900 and 375×812, with no console errors and no horizontal overflow.
- Leave `art-source/` (git-ignored) and `apps/web/public/assets/` alone unless asked. New game assets must pass `npm run assets:gate`. Visual and art work follows `.agents/rules/arte-identidade-visual.md` and the `.agents/skills/arte-*` skills (mirrored for Claude Code in `.claude/rules/` and `.claude/skills/`); 3D Blender workflows also follow `GEMINI.md` and the 7 `blender-*` skills (`blender-core`, `blender-stylized-npr`, `blender-character-rigging`, `blender-animation`, `blender-game-optimization`, `blender-export-pipelines`, `blender-asset-qa`) installed in `.agents/skills/`, `.claude/skills/` and `.gemini/skills/`. Never reference `docs/direcao-de-arte/privado/` in public docs or commits.
- **Size limits:** services and stores stay around 300 lines or less, and components around 150–200. Use guard clauses with early returns, no `any`, and no magic strings or numbers (use typed constants or enums). Generic names such as `dataHandler`, `processor`, `manager`, `temp` or `res` are banned. Add new providers or strategies through registration, not growing `if`/`switch` chains.
- Avoid Type-2 clones. Never write arrays of 5 or more same-shaped object literals; use tuples plus `.map()` or a typed factory.
- Every new or changed controller, service, repository, guard, pipe, store or component ships with its `.spec.ts`.
- **Docs in the same change:** functional, structural, endpoint, script or removal changes must update `README.md`, `docs/14-status-e-changelog-implementacao.md` and the affected topic guides in `docs/`. Cross-check `docs/04`, `06`, `10` and `13`. The product backlog is `docs/00-fila-prioritaria-melhorias.md`.
- **Keep changes small, atomic, and automatically published:** unless the user explicitly asks to keep changes local or a `P0-CI` gate fails, finish every file-modifying task with `npm run verify:push` (and `npm run audit:sonar` when configured), an atomic `git commit`, and `git push` (or `git push -u` + `gh pr create --base main --fill` on feature branches) — never using `--no-verify` or force-push on `main` — then run `npm run audit:ci` and report the commit SHA, branch/PR, and CI/deploy status.
