# 04 — Back-end NestJS, Autenticação e Segurança

> **Nota de Estado Real (Arquitetura BFF + Decomposição SOLID + Repositórios Isolados — Doc 13 / `ARCHITECTURE.md`):** O `AuthModule` opera integralmente com **sessões BFF opacas no Redis + cookies `HttpOnly` (`__Host-` / `__Secure-`)**, máquina de estados `MFA_PENDING -> AUTHENTICATED`, `CsrfOriginGuard`, `RedisThrottlerStorage`, contadores atômicos em Lua (zero TOCTOU), `MailService` em tabela OCP, além da decomposição SOLID completa com 5 repositórios isolados por ISP (`AccountRepository`, `AuthTokenRepository`, `MfaTotpRepository`, `PasskeyRepository`, `AccountOAuthRepository`), `totp-crypto.util.ts` e validação Zod na borda HTTP (`GoogleOAuthStartQuerySchema`, `GoogleOAuthCallbackQuerySchema`, `PasskeyIdParamSchema`). As seções 2–5 refletem a arquitetura corrente da API; detalhes de segurança e histórico estão em [13 — Dossiê de Segurança](13-dossie-de-seguranca-e-blindagem.md), [14 — Status Real](14-status-e-changelog-implementacao.md) e [Contrato de Qualidade (`ARCHITECTURE.md`)](ARCHITECTURE.md).

## 1. Arquitetura Interna do Back-end (`apps/api`)

O back-end em **NestJS (TypeScript estrito)** concentra regras de negócio autoritativas, persistência relacional, integração com cache/storage/mensageria e comunicação em tempo real via WebSockets.

Cada módulo segue separação estrita em camadas conforme o **[Contrato de Qualidade](ARCHITECTURE.md)** para evitar acoplamento com HTTP ou ORM:

- **Controllers finos (SoC):** apenas recebem requisições já validadas na borda (`ZodValidationPipe`), delegam aos Services de negócio e devolvem HTTP status codes/cookies BFF — nenhuma regra de negócio pode residir em Controllers.
- **Services desacoplados & Repositórios isolados:** consultas diretas via Prisma não poluem os Services de negócio, ficando isoladas em Repositórios/Portas dedicadas; o backend permanece estritamente **Stateless** (estado transitório no Redis; arquivos pesados via URLs MinIO/S3).

```mermaid
flowchart LR
  Client["Angular / WebSockets"] --> Controller["Controllers REST & WS Gateways"]
  Controller -->|"Validação Zod"| Pipe["ZodValidationPipe"]
  Pipe --> UseCase["Services / Use Cases (Domínio)"]
  UseCase --> Ports["Ports / Repositories"]
  Ports --> Prisma["Prisma ORM (PostgreSQL)"]
  Ports --> Redis["Redis Client (Cache & Ranking)"]
  Ports --> Kafka["Kafka Producer (Transactional Outbox)"]
  Ports --> S3["S3 Client (MinIO / R2)"]
```

### Catálogo de Módulos NestJS (Implementados vs. Planejados)

| Módulo | Status | Responsabilidade Principal | Acesso |
| :--- | :---: | :--- | :--- |
| **`AuthModule`** | **Implementado + Refatorado SOLID & Repos** | Fachada `AuthService` + `CredentialsAuthService`, `TokenRefreshService`, `AccountRecoveryService`, `SessionManagementService` (`distinct: ['familyId']` + `take` + expurgo `OutboxStatus.PUBLISHED`), `AccountGdprService` (`/me/export`, `DELETE /me`), `AccountSessionIssuerService`, `AuthOutboxPublisher` (`OutboxStatus.PENDING`), `GoogleOAuthService` (`GoogleOAuthHttpClient`, `GoogleOidcVerifier`, `GoogleAccountLinker` + `google-oauth-redirect.util.ts` + `google-username.util.ts`), `MfaTotpService` + `totp-crypto.util.ts` + `mfa-lockout.util.ts`, `PasskeyService` + `passkey-webauthn.util.ts`, `OtpService`, `SessionService`, 5 repositórios Prisma isolados (`AccountRepository`, `AuthTokenRepository`, `MfaTotpRepository`, `PasskeyRepository`, `AccountOAuthRepository`) e borda Zod (`GoogleOAuthStartQuerySchema`, `GoogleOAuthCallbackQuerySchema`, `PasskeyIdParamSchema`) com retorno seguro `returnTo` e bloqueio de duplo vínculo Google por conta | `@Public()` em `/providers`, `/session`, `/register`, `/login`, `/refresh`, `/logout`, `/verify-email`, `/resend-verification`, `/forgot-password`, `/reset-password`, `/google/*`, `/passkeys/login/*` + BFF/CSRF no restante |
| **`CharactersModule`** | **Implementado (Passo 1)** | Criação livre (*classless*) e Ficha Viva em [`CharactersController`](../apps/api/src/modules/characters/characters.controller.ts), [`CharactersService`](../apps/api/src/modules/characters/characters.service.ts) e [`CharacterRepository`](../apps/api/src/modules/characters/character.repository.ts) com limite de 5 personagens por conta, unicidade por `normalizedName`, alocação atômica concorrente de atributos (`availableAttributePoints >= totalPoints`) e recálculo de vitais, troca de aparência/modelo (`PATCH /characters/:id/appearance`) | Protegido (`SessionAuthGuard` + `RbacGuard` + `@Roles('PLAYER', 'MODERATOR', 'ADMIN')` + escopo `character:read`/`character:write`, IDOR-safe via `accountId` da sessão) |
| **`InventoryModule`** | **Implementado (`MEL-46`, leitura)** | Inventário real e skills salvas em [`InventoryController`](../apps/api/src/modules/inventory/inventory.controller.ts), [`InventoryService`](../apps/api/src/modules/inventory/inventory.service.ts) e [`CharacterSkillsService`](../apps/api/src/modules/inventory/character-skills.service.ts): `GET /characters/:id/inventory` (dá o kit inicial da origem uma única vez, com marca atômica `starterKitGrantedAt`) e `GET /characters/:id/skills` (todas as skills treináveis com posto e XP salvos) | Protegido (`SessionAuthGuard` + `RbacGuard` + `@Roles('PLAYER', 'MODERATOR', 'ADMIN')` + escopo `character:read`, IDOR-safe via `accountId` da sessão) |
| **`BooksModule`** | **MVP (Livros dos Jogadores)** | Livros/crônicas escritos in-game em [`BooksController`](../apps/api/src/modules/books/books.controller.ts), [`BooksService`](../apps/api/src/modules/books/books.service.ts) e [`BookRepository`](../apps/api/src/modules/books/book.repository.ts): ciclo `DRAFT` → `SIGNED` (assinatura com personagem da própria conta, nome congelado em `authorCharacterName`) → `PUBLISHED` (com evento Outbox `book.published` emitido na mesma transação em `covenant.world.events.v1`); trava otimista por `revision` (`409` em edição concorrente), limite de `20` rascunhos por conta, texto Markdown versionado em `S3_BUCKET_SAVES` (`books/{id}/rev-{n}-{nonce}.md`) via porta enxuta [`BookContentStoragePort`](../apps/api/src/modules/books/book-content.storage.ts), conferência SHA-256 na leitura e remoção do objeto órfão quando o PostgreSQL rejeita a revisão. Rotas: `GET /api/v1/books` (publicados), `GET /books/mine`, `GET /books/:id`, `POST /books`, `PUT /books/:id`, `POST /books/:id/sign`, `POST /books/:id/publish`, `DELETE /books/:id` (só rascunho). Exige `S3_ENABLED=true` (responde `503` sem storage) | Protegido (`SessionAuthGuard` + `RbacGuard` + `@Roles('PLAYER', 'MODERATOR', 'ADMIN')` + `@Scopes('character:read' / 'character:write')`, `@Throttle` `30/min` nas escritas, listagens paginadas com teto `30`, leitura restrita a publicados ou ao próprio autor) |
| **`AdminModule`** | **Implementado (`MEL-09`)** | Ops Console administrativo em [`AdminController`](../apps/api/src/modules/admin/admin.controller.ts), [`AdminService`](../apps/api/src/modules/admin/admin.service.ts), [`AdminRepository`](../apps/api/src/modules/admin/admin.repository.ts) (projeções e mapeadores em [`admin.mapper.ts`](../apps/api/src/modules/admin/admin.mapper.ts)) e [`AdminMfaGuard`](../apps/api/src/modules/admin/admin-mfa.guard.ts): KPIs consolidados (`/overview`), lista paginada de contas com e-mail mascarado sem hashes (`/users`), contagem das 12 tabelas + Outbox/AuditLog + reprocessamento de eventos `FAILED` (`/database/*`), resumo Redis via `SCAN` limitado com bloqueio de valores sensíveis e `UNLINK` restrito a `world:presence:` / `world:last-position:` (`/redis/*`), metadados e lag Kafka (`/kafka/summary`) e telemetria + probes (`/telemetry`) | Protegido (`SessionAuthGuard` + `RbacGuard` `@Roles('ADMIN')` `@Scopes('ops:admin')` + `AdminMfaGuard` exigindo 2FA ativo em produção/teste + `AccountThrottlerGuard` `30/min` + trilha `AuditLog`) |
| **`DevkitAgentModule`** | **Implementado (LangGraph + MCP + Blindagem `MEL-30`/`MEL-32`/`MEL-36`)** | Orquestrador agêntico em [`DevkitAgentController`](../apps/api/src/modules/devkit-agent/devkit-agent.controller.ts), [`DevkitAgentService`](../apps/api/src/modules/devkit-agent/devkit-agent.service.ts), [`DevkitLangGraphOrchestrator`](../apps/api/src/modules/devkit-agent/devkit-langgraph.orchestrator.ts) (rotas condicionais e nó MCP em [`devkit-graph-routing.util.ts`](../apps/api/src/modules/devkit-agent/devkit-graph-routing.util.ts); persistência do turno em [`devkit-outcome-persistence.util.ts`](../apps/api/src/modules/devkit-agent/devkit-outcome-persistence.util.ts)), [`DevkitLlmFactoryService`](../apps/api/src/modules/devkit-agent/devkit-llm-factory.service.ts) (`ChatGoogleGenerativeAI` + `DevkitDeterministicChatModel`), [`LangGraphCheckpointerService`](../apps/api/src/modules/devkit-agent/langgraph-checkpointer.service.ts) (`PostgresSaver` / `MemorySaver`), [`McpDevkitBridgeService`](../apps/api/src/modules/devkit-agent/mcp-devkit-bridge.service.ts) (`@covenant/mcp/server` via `InMemoryTransport`/`stdio` com `@langchain/mcp-adapters`, allowlist de ambiente e bloqueio de ferramentas mutáveis/runner em `production`), [`DevkitAgentSecurityService`](../apps/api/src/modules/devkit-agent/devkit-agent-security.service.ts) (Onda 5 + `MEL-30`: scrub PII/segredos, anti-*prompt-injection*, DLP na saída e reserva/liquidação/estorno atômico do orçamento diário Lua `ai:devkit:budget:*`), [`DevkitRagRepository`](../apps/api/src/modules/devkit-agent/devkit-rag.repository.ts) (`MEL-32`: `$queryRaw`/`$executeRaw` com *tagged templates* + log sanitizado nos fallbacks) e [`DevkitThreadRepository`](../apps/api/src/modules/devkit-agent/devkit-thread.repository.ts) + [`devkit-turn-claim.util.ts`](../apps/api/src/modules/devkit-agent/devkit-turn-claim.util.ts) (`MEL-30`/`MEL-37`: claim atômico via `updateMany` condicional com reclaim TTL `90s` antes de `runTurn`/`resumeTurn`) com checkpoint **HITL** (`interrupt` / `Command({ resume })`) | Protegido (`SessionAuthGuard` + `RbacGuard` + `@Roles('ADMIN')` + `@UseGuards(AdminMfaGuard)` + `@Scopes('devkit:run')`, `@Throttle` `15/min`, opt-in LGPD `aiAssistantOptIn`, `AuditLog` e posse estrita por `accountId`) |
| **`WorldModule`, `EventsModule` & `NotificationsModule`** | **Implementado (`M7-World` + Outbox)** | `OutboxRelayService` (*atomic lease* `UPDATE ... RETURNING`) -> Redpanda -> `BaseIdempotentKafkaConsumer` (`WorldEventsConsumerService` + `EmailNotificationsConsumerService`, rollback de idempotência no `catch`) -> `WorldGateway` (`/ws/world`), `WorldSyncGateway` (`/ws/world-sync` com cookie de sessão BFF + `CORS_ORIGINS` + Redis Lua `world:presence:{mapId}` + `WorldLastPositionStore` em `world:last-position:{mapId}:{accountId}`, evento `world:spawn` e âncora anti-teleporte iniciada no spawn) e `MailService` via porta `EmailTransport` (`SmtpEmailTransport` / `ResendEmailTransport` + tabela OCP) | `/ws/world` público read-only; `/ws/world-sync` autenticado por sessão BFF |
| **`HealthModule` & `SystemModule`** | **Implementados (Doc 19 & `MEL-08` / `MEL-27`)** | Endpoints `/health/live`, `/health/ready` (via `ObjectStoragePort` / `S3ObjectStorageAdapter`), `/api/v1/system/bootstrap` (`COVENANT_PHASE` dinâmico), snapshot de telemetria (métricas RED + contadores `business_*` sem PII + snapshot OpenTelemetry) só em `/api/v1/admin/telemetry` desde 2026-12-17, túneis BFF `POST /api/v1/telemetry/rum`, `/telemetry/world-perf` e `/telemetry/errors` (`ClientTelemetryController` + `TelemetryIngestionService`) e registro de 5xx como erro estruturado (`errorCode`, `traceId`) + métrica `recordUnhandledError` no `GlobalExceptionFilter` | `@Public()` em `/health/*`, `/system/bootstrap` e `/telemetry/{rum,world-perf,errors}` (throttle 30/min + Zod `.strict()`); `@Roles('ADMIN')` + `@Scopes('ops:admin')` + MFA em `/admin/telemetry` |
| **Evolução Multi-Réplica & Gameplay (`MEL-18`, `MEL-43`, `MEL-35`)** | **Planejado (Backlog Ativo)** | Adapter Redis do Socket.IO em `/ws/world-sync` (`MEL-18`), persistência autoritativa de estruturas/plantio/vilas/cidades (`MEL-35`) e combate em tempo real no mundo sobre `/ws/world-sync` (`MEL-43` / `MEL-14`; o `CombatModule` REST por turnos do `MEL-21` é um protótipo a substituir) | Protegido (`SessionAuthGuard` + `RbacGuard` / cookie BFF no WS) |

---

## 2. Fluxo de Autenticação, Sessão e RBAC

### Política de Sessão BFF (Estado Real em Produção)

- **Hashing de Senha:** **Argon2id** com *salt* criptográfico por usuário e **verificação dummy (hash fictício gerado sob demanda em `CredentialsAuthService.getDummyHash()`)** no `login()` para impedir *timing enumeration* de e-mails.
- **Sessão Opaca no Redis (`900s`) + Cookie `HttpOnly` (`__Host-covenant_session` em HTTPS):** zero token JWT ou bearer exposto ao JavaScript do navegador; revogação imediata no `/logout`, na troca/redefinição de senha e no `DELETE /auth/me`.
- **Máquina de Estados `MFA_PENDING -> AUTHENTICATED`:** contas com 2FA ativo recebem sessão restrita `MFA_PENDING` (bloqueada por padrão no `SessionAuthGuard` até conclusão em `/auth/mfa/verify` ou Passkey, liberando apenas rotas com `@AllowMfaPending()`, além das `@Public()`).
- **Refresh Token Opaco (`7 dias`):** armazenado exclusivamente em cookie `HttpOnly` (`__Secure-covenant_refresh` restrito ao path `/api/v1/auth`), com digest HMAC-SHA256 chaveado (`CryptoService.sha256Hex`) e `familyId` no PostgreSQL, grace window de `10s` no Redis e revogação integral da família + sessões ativas em caso de reuso; emissão centralizada em [`session-cookies.util.ts`](../apps/api/src/modules/auth/session-cookies.util.ts) sempre com flags literais `httpOnly: true` e `secure: true` (e `COOKIE_SECURE=true` obrigatório em `NODE_ENV=production` no [`env.schema.ts`](../apps/api/src/config/env.schema.ts)).

```mermaid
sequenceDiagram
  actor Account as "Jogador (Angular)"
  participant API as "NestJS AuthController"
  participant Redis as "Redis 7 (Sessões BFF)"
  participant DB as "PostgreSQL (Prisma)"

  Account->>API: "POST /api/v1/auth/login (email, senha)"
  API->>DB: "Busca Account por email (ou executa Argon2id dummy)"
  API->>Redis: "SET sess:{sidHash} (AUTHENTICATED ou MFA_PENDING, EX 900)"
  API->>DB: "Salva RefreshToken SHA-256 + familyId (quando AUTHENTICATED)"
  API-->>Account: "200 OK JSON { account, sessionState } + Set-Cookie HttpOnly"

  Account->>API: "POST /api/v1/auth/refresh (Cookie HttpOnly + Origin válido)"
  API->>DB: "Valida hash, checa revogação e rotaciona RefreshToken"
  API->>Redis: "Cria nova sessão opaca e grava grace window 10s"
  API-->>Account: "200 OK JSON + Novos Cookies HttpOnly"
```

### Matriz RBAC (`@Public()` vs. `SessionAuthGuard`) e Evolução por Escopos

- O `SessionAuthGuard` é registrado como **Guard Global (`APP_GUARD`)** no NestJS (*Secure by Default*): toda rota exige cookie de sessão válido no Redis em estado `AUTHENTICATED`.
- Endpoints abertos a **Visitantes** recebem explicitamente `@Public()` (ex.: login/cadastro, bootstrap de sessão e health checks).
- Endpoints de conclusão de 2FA recebem `@AllowMfaPending()` (hoje só `POST /auth/mfa/verify`); o logout é `@Public()`.
- Toda mutação autenticada (`Character`, `DevkitAgentThread` e futuras entidades de gameplay) deriva `accountId` exclusivamente da sessão validada no servidor e aplica-o na cláusula `where` da consulta (**IDOR / BOLA zero**).
- **RBAC Granular & Escopos (`REQ-SEC-02` — Ativo):** além de `@Public()` e `SessionAuthGuard`, o [`RbacGuard`](../apps/api/src/common/guards/rbac.guard.ts) aplica política *deny-by-default* em todas as rotas privadas exigindo `@Roles(...)` (`VISITOR`, `PLAYER`, `MODERATOR`, `ADMIN`) e `@Scopes(...)` (`world:read`, `character:read`, `character:write`, `account:read`, `account:manage`, `devkit:run`, `ops:audit`, `ops:admin`), preservando `Account.role` na sessão Redis inclusive após `/auth/refresh` e login por Passkey e rotacionando o `sid` na promoção `MFA_PENDING -> AUTHENTICATED`. No `AdminModule`, [`AdminMfaGuard`](../apps/api/src/modules/admin/admin-mfa.guard.ts) exige adicionalmente 2FA ativo (`mfaEnabled: true`) em produção/teste.
- **Evolução de Governança (`REQ-SEC-01`, `16`, `20`, `23`, `28`, `33`, `34`):** autenticação M2M assinada/mTLS para eventual gateway de IA (Onda 5), WAF/DDoS gerenciado na borda, rotina trimestral de revisão de permissões de terceiros, controle estrito de acesso aos consoles de logs/métricas e restrição contínua de CSP/CORS ([doc 13 §9](13-dossie-de-seguranca-e-blindagem.md#9-governança-ampliada-de-segurança-privacidade-operações-e-ia-35-controles) e [doc 16 §4.3](16-cookies-lgpd-e-requisitos.md#43-catálogo-normativo-de-requisitos-de-segurança-req-sec-01-a-req-sec-35)).

---

## 3. Segurança de Aplicação (AppSec & OWASP Top 10)

1. **Validação Estrita na Fronteira (`ZodValidationPipe` + `bodyParser: false`):**
   - Nenhuma entrada de `body`, `query` ou `params` chega aos serviços sem passar por schemas **Zod** de `@covenant/shared` (com `.strict()`).
   - `main.ts` desabilita o body-parser implícito (`bodyParser: false`) para que `app.setup.ts` aplique exclusivamente `express.json({ limit: '64kb' })`, com respostas padronizadas `413` / `400` no `GlobalExceptionFilter`.
2. **Prevenção contra Injeção:**
   - Queries relacionais via Prisma parametrizado; SQL bruto excepcional usa exclusivamente `$queryRaw` com *tagged template literals* parametrizadas (jamais `$queryRawUnsafe`).
3. **Rate Limiting Distribuído (`RedisThrottlerStorage`) & Consumo Atômico (`GETDEL`):**
   - `AccountThrottlerGuard` sobre `RedisThrottlerStorage` usa script Lua atômico (`INCR` + `PEXPIRE`) chaveando por `account:{id}` quando autenticado ou `ip:{addr}` (com fallback limitado a `2.000` entradas em memória caso o Redis falhe), com limites específicos em `/register`, `/login` (`10/min` + trava `(IP, email)`), `/refresh` (`20/min`), OTP (`5–10/min`), `/mfa/totp/{enable,disable}` (`5/min` + bloqueio acumulado de falhas), `/passkeys/*` (`10–20/min`), `DELETE /auth/me` (`5/min`), `GET /auth/me/export` (`10/min`), `/devkit-agent/{runs,threads/:threadId/resume}` (`15/min` + orçamento diário de tokens em `ai:devkit:budget:*`) conforme `REQ-SEC-03` e `REQ-SEC-29`.
   - [`IpThrottlerGuard`](../apps/api/src/common/guards/ip-throttler.guard.ts) roda depois do `CsrfOriginGuard` e antes de `SessionAuthGuard` e `RbacGuard` (ordem completa `CsrfOriginGuard` → `IpThrottlerGuard` → `SessionAuthGuard` → `RbacGuard` → `AccountThrottlerGuard` em [`global-guard-chain.ts`](../apps/api/src/common/guards/global-guard-chain.ts)), chaveando por `edge-ip:{addr}` com 5× o limite da rota. Assim, rajadas de cookies inválidos (GET no Redis) e de 403 no RBAC (INSERT no `AuditLog`) também têm teto; a cota por conta continua no `AccountThrottlerGuard`, depois da sessão.
   - Desafios single-use de Google OAuth PKCE e Passkeys WebAuthn são consumidos atomicamente com `GETDEL` (`consumeString` / `consumeJson`), eliminando janelas TOCTOU.
4. **Hardening HTTP, CSRF, DLP & Redação de Logs:**
   - **Helmet:** `defaultSrc: 'none'`, `frameAncestors: 'none'`, `baseUri: 'none'`, `CORP: same-site`, `Permissions-Policy` e ocultação de `X-Powered-By`.
   - **CsrfOriginGuard:** valida `Sec-Fetch-Site`, `Origin`/`Referer` contra `CORS_ORIGINS` e bloqueia `Content-Type` de formulário HTML simples em mutações.
   - **GlobalExceptionFilter & StructuredLoggerService:** retorna apenas `{ code, message, correlationId }`, loga somente `req.path` (sem query string OAuth/token) e aplica redação automática de campos e headers sensíveis (`password`, `token`, `cookie`, `authorization`, `otp`).
   - **DLP, Anti-SSRF, Auditoria Imutável & Gate Pré-IA (`REQ-SEC-06..17, 21, 22, 24, 29, 30, 33, 35`):** redação ampliada DLP (JWT/PEM/e-mail em scanners lineares $O(n)$ anti-ReDoS em [`log-redactor.util.ts`](../apps/api/src/common/telemetry/log-redactor.util.ts) usados por [`StructuredLoggerService`](../apps/api/src/common/telemetry/structured-logger.service.ts)), `assertSafeOutboundUrl` pós-DNS nos clientes HTTP externos (Google OAuth e Resend; o Gemini usa o SDK `ChatGoogleGenerativeAI`, sem esse utilitário), trilha `AuditLog` append-only no PostgreSQL com trigger contra `UPDATE`/`DELETE` via `AuditTrailService` e controles de runtime da **Onda 5** no `DevkitAgentModule` (`scrubPromptPii` pré-modelo, bloqueio de *prompt injection*, DLP na saída, orçamento EDoS em Redis Lua, opt-in `aiAssistantOptIn`, `AuditLog` em `devkit.agent.*` e **HITL** via LangGraph `interrupt()`/`Command({ resume })`) já ativos; permanecem para governança cloud/evoluções futuras cofre centralizado de segredos, alertas automatizados + playbooks IRP, moderação semântica de saída, monitoramento de *drift*, *Red Teaming* periódico e assinatura criptográfica de respostas críticas.

---

## 4. Arquitetura dos Gateways WebSocket

- **`/ws/world` (`WorldGateway` — Ativo):**
  - Entrega eventos globais públicos consumidos do Kafka (`world:recent-events` e `world:global-event`) para o Ticker da topbar.
  - Em `NODE_ENV=production`, `isAllowedWebSocketOrigin` **rejeita conexões sem cabeçalho `Origin`** e valida pertencimento exato a `CORS_ORIGINS` (com normalização de barra final).
  - Aplica cota simultânea por IP (`10` conexões/IP) e global (`1000` conexões), desconectando excedentes com `WS_CONNECTION_LIMIT_HIT`.
- **`/ws/world-sync` (`WorldSyncGateway` — Ativo em `/mundo/explorar`):**
  - Autenticado no handshake via [`WorldSocketSessionResolver`](../apps/api/src/modules/world/world-socket-session.resolver.ts) (cookie opaco BFF + sessão `AUTHENTICATED` no Redis + verificação estrita de `Origin`), emitindo `world:sync-error` e desconectando sessões inválidas.
  - Aplica validação Zod `.strict()` em `world:join`, `world:move` (máx. `20 msg/s`) e `world:teleport` (restrito a `ADMIN` via `canTeleportInWorld` em `@covenant/shared`), persistindo presença coalescida em Redis Lua (`world:presence:{mapId}`) e última posição (`world:last-position:{mapId}:{accountId}`), com evolução multi-instância prevista no `MEL-18` (adapter Redis Socket.IO).
- **Combate em tempo real no mundo (Planejado em `MEL-43` / `MEL-14`):**
  - Sem gateway nem salas separadas: o combate acontece no próprio mundo, com eventos de intenção (`combat:attack`, `combat:guard`, `combat:dodge`) validados por Zod `.strict()` e um laço de simulação no servidor que move as criaturas, resolve acertos e dano e publica o resultado para quem está perto. Contratos e fases no [GDD do combate](design-de-jogo/combate-em-tempo-real.md).

---

## 5. Referência Completa de Segurança e Higiene Temporal

Para o mapa completo de ameaças STRIDE, status atualizado controle a controle, política Redis/Kafka, containers não-root e portões DevSecOps no CI/CD, consulte o **[13 — Dossiê Completo de Segurança e Blindagem](13-dossie-de-seguranca-e-blindagem.md)**. O expurgo de `RefreshToken` expirados/revogados e `OutboxEvent` publicados roda periodicamente em runtime a cada `6h` via `SessionManagementService` (checagem a cada `15 min`; só roda se a API teve tráfego recente, para não acordar o banco).
