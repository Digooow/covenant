# 14 — Status Real da Implementação e Changelog — Covenant Engine

> **Última atualização:** **Marco Inicial do Repositório Independente Covenant (`covenant`)** — separação concluída com nomenclatura original (`Account`, `AccountRole`, `@covenant/shared`, `@covenant/mcp`, `covenant-api`, `covenant-web`), schema Prisma único (`11` modelos, `4` enums), tokens CSS exclusivos `--game-*`, classes `.cov-*` e gate automatizado `npm run audit:boundaries` garantindo zero acoplamento a propriedades externas.

---

## 1. Marcos Arquiteturais Ativos

| Marco | Módulo / Frente | Status | Evidências Verificadas no Repositório |
| :--- | :--- | :---: | :--- |
| **M1** | **Monorepo & Contratos `@covenant/shared`** | **Concluído** | Workspaces `packages/shared`, `apps/mcp`, `apps/api` e `apps/web` com Zod v4 (`AccountProfileSchema`, `Character*`, `DevkitAgent*`, `KAFKA_TOPICS` `covenant.*`, `PLATFORM_MODULES` `['character', 'world', 'combat']`, cenários `'floresta'` e `'cidade'`). |
| **M2** | **Back-end NestJS BFF + Prisma + Redis + Kafka** | **Concluído** | [`schema.prisma`](../apps/api/prisma/schema.prisma) com **`11` modelos** e **`4` enums** em migração inicial limpa ([`20261201000000_init_covenant_schema`](../apps/api/prisma/migrations/20261201000000_init_covenant_schema/migration.sql)); IAM BFF completo (`Account`, Argon2id, cookies `__Host-covenant_session` / `__Secure-covenant_refresh`, TOTP AES-256-GCM + backup codes, Passkeys WebAuthn, Google OAuth2 PKCE, LGPD export/delete); `AccountThrottlerGuard` em Redis Lua; Outbox com *atomic lease* (`UPDATE ... RETURNING`) -> Redpanda -> consumidores idempotentes com rollback no `catch` -> `/ws/world`. |
| **M3** | **Estúdio de Personagem & Babylon.js 9 + Havok** | **Concluído** | [`CharactersModule`](../apps/api/src/modules/characters/characters.module.ts) (`5` personagens por conta, `normalizedName` único, alocação atômica); Angular [`CharacterStudioPageComponent`](../apps/web/src/app/features/character-studio/character-studio-page.component.ts) com Holograma 3D [`CharacterHologramBabylonRenderer`](../apps/web/src/app/features/character-studio/services/character-hologram-babylon.renderer.ts), prática de skills sem nível (`cov-character-skill-practice`), bazar, `/assets/draco/` e `/assets/havok/`. |
| **M4** | **Devkit IA (LangGraph + RAG Híbrido + `@covenant/mcp`)** | **Concluído** | [`DevkitAgentModule`](../apps/api/src/modules/devkit-agent/devkit-agent.module.ts) (`StateGraph`, `PostgresSaver` HITL, `@langchain/google-genai` + fallback determinístico offline, RAG `pgvector` + FTS `tsvector` + RRF, allowlist `stdio`/`InMemoryTransport` sobre `@covenant/mcp/server`, orçamento diário Lua `covenant:ai:budget:*` e UI `/devkit`). |
| **M5** | **Pipeline Blender `ATLAS-82` & Observabilidade** | **Concluído** | Add-on [`atlas_studio_addon.py`](../scripts/blender/atlas_studio_addon.py), gate [`game-assets-gate.mjs`](../scripts/game-assets-gate.mjs), [`covenant-overview.json`](../infra/observability/grafana/dashboards/covenant-overview.json) + alertas Prometheus/Tempo/Loki/Sentry + `audit:boundaries`. |
| **M6** | **Mundo (`/mundo`), Combate (`/combate`) & Admin (`/admin`)** | **Planejado** | Pré-visualizações protegidas em produção e liberadas em `dev:web` em `/mundo` e `/combate` prontas para expansão de gameplay e Ops Console administrativo (`MEL-08`, `MEL-09`, `MEL-14`). |
| **M6-Fix** | **Assets Atlas, Auth UX & Acesso Dev** | **Concluído** | Substituição integral de fundos legados e favicon por cenários vetoriais `ATLAS-82` (`atlas-bosque-alvor.svg`, `atlas-cidade-central.svg`) e brasão Covenant (`favicon.svg` + `favicon.ico`) + trava anti-regressão em `audit:boundaries`; validação por campo em `VisitorLockDialog` (senhas fortes sem restrição de caracteres, espaços simples permitidos em `Nome de Jogador` sem espaços duplos e atributos `autocomplete="nickname"` / `autocomplete="username"` no e-mail para evitar captura errônea pelo gerenciador de senhas); botão Google visível em `Entrar` e `Criar Conta`; desbloqueio de rotas em desenvolvimento via `AUTH_ACCESS_POLICY`. |

---

## 2. Inventário Técnico Resumido

### 2.1. Banco de Dados ([`schema.prisma`](../apps/api/prisma/schema.prisma))

- **11 Modelos:** `Account`, `RefreshToken`, `MfaBackupCode`, `AccountOAuthAccount`, `AccountPasskey`, `OutboxEvent`, `AuditLog` (*append-only* via trigger SQL `prevent_audit_log_mutation()`), `Character`, `CharacterAttribute`, `DevkitAgentThread`, `DevkitKnowledgeChunk`.
- **4 Enums:** `OutboxStatus`, `AccountRole` (`VISITOR`, `PLAYER`, `MODERATOR`, `ADMIN`), `CharacterPresenceMode`, `DevkitThreadStatus`.
- **Migração Inicial Única:** `apps/api/prisma/migrations/20261201000000_init_covenant_schema/migration.sql` (com extensão `vector` condicional, índice parcial `"idx_outbox_pending"` e trigger imutável de auditoria).

### 2.2. Infraestrutura & Portões CI/CD ([`ci.yml`](../.github/workflows/ci.yml))

- Docker Compose (`infra/docker/docker-compose.yml`): `covenant-postgres` (`pgvector/pgvector:pg16`), `covenant-redis`, `covenant-redpanda`, `covenant-redpanda-console`, `covenant-minio` (buckets `covenant-assets` e `covenant-saves`), `covenant-mailpit` e stack OTel + Prometheus + Loki + Tempo + Grafana.
- Preparativos Cloud em andamento ([doc 10](10-infraestrutura-docker-ci-cd-e-deploy.md#5-estado-atual--checklist-da-migração-oficial-github-pages---produção)): projeto Neon `covenant` (`floral-heart-71252126`, `aws-sa-east-1`, Postgres 16 + `pgvector` `0.8.7`) provisionado com migração inicial aplicada (`12` tabelas); projeto Cloudflare Pages `covenant-game` reservado em `https://covenant-game.pages.dev`; aguardando criação do repositório privado no GitHub, Redis (Upstash), Kafka (Aiven), Resend e Azure Container Apps para concluir o go-live.
- Portões locais e de CI: `npm run audit:boundaries`, `npm run assets:gate`, `npm run audit:sonar:local` (ESLint + SonarJS + Type-1/Type-2 CPD + regras HTML/SCSS/TS), `npm run test:quality-gates`, testes unitários (Shared, MCP, API, Web), `npm run test:e2e:api`, `npm run audit:ui` e Playwright E2E ([`covenant-journey.e2e.ts`](../apps/web/e2e/covenant-journey.e2e.ts)).
