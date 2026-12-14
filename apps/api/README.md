# Covenant API (`covenant-api`)

Back-end **NestJS 11** da plataforma **Covenant Engine**, projetado como **IAM Enterprise BFF** stateless sobre PostgreSQL 16 (Prisma `6.19.3`), Redis 7 (`ioredis` + scripts Lua atômicos), Apache Kafka / Redpanda (`kafkajs`) e Socket.IO.

> Documentação completa da arquitetura, contratos e segurança em [`../../README.md`](../../README.md), [`../../docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md), [`../../docs/04-backend-nestjs-auth-e-seguranca.md`](../../docs/04-backend-nestjs-auth-e-seguranca.md) e [`../../docs/13-dossie-de-seguranca-e-blindagem.md`](../../docs/13-dossie-de-seguranca-e-blindagem.md).

## Camadas de Segurança e Domínio Ativas

- **Sessão BFF & Autenticação:** cookies opacos `HttpOnly` (`__Host-covenant_session`, `__Secure-covenant_refresh` com `familyId` e grace de `10s`), Argon2id com mitigação de timing, TOTP RFC 6238 cifrado em AES-256-GCM + 8 backup codes HMAC, Passkeys WebAuthn FIDO2 e Google OAuth2 OIDC (`RS256` JWKS + PKCE + `GETDEL`).
- **Guards Globais:** `CsrfOriginGuard` (`Sec-Fetch-Site`, `Origin`, `Referer`, bloqueio de `Content-Type` inseguro), `SessionAuthGuard` (`AUTHENTICATED` vs. `@AllowMfaPending()`), `RbacGuard` *deny-by-default* (`@Roles`/`@Scopes`) e `AccountThrottlerGuard` distribuído em Redis Lua (`accountId` / IP).
- **Persistência, Auditoria & Eventos:** `12` modelos e `5` enums no [`schema.prisma`](prisma/schema.prisma) (`2` migrações: `20261201000000_init_covenant_schema` e `20261205120000_add_player_books`) cobrindo `Account`, `RefreshToken`, `MfaBackupCode`, `AccountOAuthAccount`, `AccountPasskey`, `OutboxEvent`, `AuditLog` (*append-only* imutável por trigger PostgreSQL [`REQ-SEC-35`]), `Character`, `CharacterAttribute`, `DevkitAgentThread`, `DevkitKnowledgeChunk` e `Book`, além de consumidores Kafka idempotentes (`covenant.*`) com criptografia obrigatória em e-mails e rollback de lock no `catch`.
- **Domínio de Personagens (`/api/v1/characters`), Biblioteca (`/api/v1/books`), Ops Admin (`/api/v1/admin/*`) e Mundo (`/ws/world`, `/ws/world-sync`):** criação, seleção, progressão sem nível por skills em cascata e bazar (`CharactersModule`); livros de jogadores com armazenamento no MinIO/S3 e publicação via Outbox (`BooksModule`); console operacional com `@Roles('ADMIN')`, `@Scopes('ops:admin')` e `AdminMfaGuard` (`AdminModule`); e presença/movimento autoritativo em tempo real (`WorldModule`), todos validados com [`@covenant/shared`](../../packages/shared/README.md).
- **Agente Devkit (LangChain + LangGraph + Gemini + MCP):** [`DevkitAgentModule`](src/modules/devkit-agent/devkit-agent.module.ts) orquestra `StateGraph` (`agent_planner` -> `approval_gate` / `execute_mcp_tools` / `rejection_summary`) com [`@langchain/google-genai`](https://js.langchain.com/) (e fallback determinístico offline quando `GEMINI_API_KEY` está ausente), checkpointer persistente [`PostgresSaver`](src/modules/devkit-agent/langgraph-checkpointer.service.ts) (`MemorySaver` em testes), ponte [`@covenant/mcp/server`](../mcp/README.md) (`InMemoryTransport` / `stdio` via `@langchain/mcp-adapters`), opt-in LGPD (`aiAssistantOptIn`), sanitização de PII/segredos e anti-*prompt-injection*, orçamento diário de tokens em Redis Lua (`ai:devkit:budget:*`) e aprovação humana (**HITL** via `interrupt()` / `Command({ resume })`) nas rotas `/api/v1/devkit-agent/*`.
- **Proteção HTTP & Externa:** `helmet()`, `bodyParser: false` (`64kb` JSON / `16kb` URL-encoded), `ZodValidationPipe` com contratos `@covenant/shared` e validação anti-SSRF pós-DNS (`assertSafeOutboundUrl`).

## Comandos Principais (a partir da raiz ou do workspace)

```bash
# Subir serviços locais (Postgres, Redis, Redpanda, S3, Mailpit)
npm run infra:up

# Aplicar migrações e gerar Prisma Client
npm run prisma:deploy --workspace=covenant-api
npm run prisma:generate --workspace=covenant-api

# Executar em modo desenvolvimento (porta 3000)
npm run dev:api

# Qualidade, testes unitários, E2E de borda HTTP e integração real
npm run typecheck --workspace=covenant-api
npm run lint --workspace=covenant-api
npm run test --workspace=covenant-api
npm run test:e2e --workspace=covenant-api
npm run test:integration --workspace=covenant-api

# Build de produção
npm run build:api
```
