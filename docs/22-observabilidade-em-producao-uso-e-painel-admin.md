# 22 — Observabilidade em Produção, Guia de Uso Operacional e Painel Admin (`/admin`)

> **Estado atual:** no [doc 19](19-observabilidade-telemetria-e-monitoramento.md), estruturamos a stack local de observabilidade (`OpenTelemetry`, `Grafana`, `Prometheus`, `Loki`, `Tempo` e `Datadog`). Em produção, **`MEL-08` (contadores `business_*` + `world.perf.*`), `MEL-09` (Ops Console `/admin` com 6 abas e 8 endpoints) e `MEL-08-INFRA` (Cloud Deploy `#178` em `main@18ae86d`, Grafana Cloud Prometheus/Tempo validados em `2026-12-21` após as `17:00`, Cloudflare Web Analytics ativo e monitor Better Stack em `/health/live`)** já estão **concluídos** (logs de erro no Loki seguem a conferir quando ocorrer erro real).
> Este documento consolida: (1) **o diagnóstico atual e como consultar os provedores em nuvem**, (2) **as métricas de negócio (`MEL-08`) e world-perf (`MEL-27`) ativas**, e (3) **a especificação executada do Painel Admin (`/admin` — `MEL-09`)**.

---

## Sumário

1. [Diagnóstico Atual: Código Implementado vs. Operação Cloud (`MEL-08-INFRA`)](#1-diagnóstico-atual-código-implementado-vs-operação-cloud-mel-08-infra)
2. [Parte 1 — Guia Prático: Como Ver Usuários e Infra nos Provedores Cloud](#2-parte-1--guia-prático-como-ver-usuários-e-infra-nos-provedores-cloud)
3. [Parte 2 — Métricas de Negócio (`MEL-08`) & `world-perf` (`MEL-27`) Implementadas](#3-parte-2--métricas-de-negócio-mel-08--world-perf-mel-27-implementadas)
4. [Parte 3 — Arquitetura Implementada do Painel Admin / Ops Console (`/admin` — `MEL-09`)](#4-parte-3--arquitetura-implementada-do-painel-admin--ops-console-admin--mel-09)
5. [Histórico de Entregas Realizadas (`MEL-08` e `MEL-09`)](#5-histórico-de-entregas-realizadas-mel-08-e-mel-09)

---

## 1. Diagnóstico Atual: Código Implementado vs. Operação Cloud (`MEL-08-INFRA`)

| Camada | O que já funciona no código / infra | Status Operacional (`MEL-08-INFRA`) |
| :--- | :--- | :--- |
| **Back-end NestJS** | [`OpenTelemetryService`](../apps/api/src/common/telemetry/opentelemetry.service.ts), [`AdminModule`](../apps/api/src/modules/admin/admin.module.ts) (`/api/v1/admin/*` com `@Roles('ADMIN')`, `@Scopes('ops:admin')`, `AdminMfaGuard`, `AccountThrottlerGuard` e trilha `AuditLog`), contadores `business_*` (`MEL-08`) e `world.perf.*` (`MEL-27`). | **Concluído (`2026-12-21`):** OTLP ativo na Azure (`OTEL_ENABLED=true`, `OTEL_EXPORTER_OTLP_ENDPOINT` e segredo `otel-otlp-headers`), pré-carregamento [`instrumentation.ts`](../apps/api/src/instrumentation.ts) publicado no `Cloud Deploy #178` (`main@18ae86d`) e métricas no **Prometheus** + traces no **Tempo** confirmados no Grafana Cloud após as `17:00` (logs Loki a conferir quando ocorrer erro real). |
| **Front-end Angular** | [`WebTelemetryService`](../apps/web/src/app/core/telemetry/web-telemetry.service.ts) (`LCP`/`CLS`/`LONG_TASK`), [`WorldPerfStore`](../apps/web/src/app/core/stores/world-perf.store.ts) (`POST /api/v1/telemetry/world-perf`), [`GlobalErrorHandler`](../apps/web/src/app/core/telemetry/global-error-handler.ts) (sob opt-in LGPD), [`telemetryTraceInterceptor`](../apps/web/src/app/core/interceptors/telemetry-trace.interceptor.ts) e rota lazy **`/admin`** ([`AdminConsolePageComponent`](../apps/web/src/app/features/admin-console/admin-console-page.component.ts) com `adminGuard`). | **Concluído (`2026-12-21`):** Cloudflare Web Analytics ativo com CSP publicada no `Cloud Deploy #178` e monitor **Better Stack** atualizado para `https://covenant-game.pages.dev/health/live` (preservando *scale-to-zero* do Neon no `MEL-42`). |
| **PostgreSQL (Neon)** | 14 modelos no [`schema.prisma`](../apps/api/prisma/schema.prisma) (`Account`, `RefreshToken`, `MfaBackupCode`, `AccountOAuthAccount`, `AccountPasskey`, `OutboxEvent`, `AuditLog` append-only, `Character`, `CharacterAttribute`, `CharacterSkill`, `InventoryItem`, `Book`, `DevkitAgentThread`, `DevkitKnowledgeChunk`). | Visível tanto no SQL Editor do Neon quanto na aba **Banco de Dados** do `/admin`. |
| **Redis (Upstash)** | Sessões opacas BFF (`sess:*`), OTP, cota diária de IA (`ai:devkit:budget:*`), presença do mundo (`world:presence:*`) e Throttler em TLS (`rediss://`). | Visível no console Upstash e na aba **Redis** do `/admin` (`SCAN`/`UNLINK` seguro). |
| **Kafka (desligado na produção desde 2026-12-25)** | `OutboxRelayService` + `@covenant/shared` definindo `5` tópicos (`covenant.world.events.v1`, `covenant.notifications.email.v1`, `covenant.character.events.v1`, `covenant.combat.results.v1`, `covenant.dlq.v1`). | Produção com `KAFKA_ENABLED=false`: eventos entregues no próprio processo; DLQ no log (`KAFKA_LOCAL_DLQ`). Com broker, aba **Kafka** do `/admin`. |

---

## 2. Parte 1 — Guia Prático: Como Ver Usuários e Infra nos Provedores Cloud

Além do painel `/admin` integrado à aplicação, você também pode consultar cada provedor provisionado ([doc 10](10-infraestrutura-docker-ci-cd-e-deploy.md#5-estado-atual--checklist-da-migração-oficial-github-pages---produção)) diretamente:

### 2.1. Visitantes e Tráfego do Site (Cloudflare Pages)

1. Acesse o **Cloudflare Dashboard** → **Workers & Pages** → projeto **`covenant-game`** (`https://covenant-game.pages.dev`).
2. Na aba **Analytics & Logs** → **Web Analytics**, clique em **Enable Web Analytics** (gratuito, *privacy-first*, sem cookies e compatível com a LGPD).
   - *Atenção ao CSP:* o projeto possui `Content-Security-Policy` estrito em [`apps/web/public/_headers`](../apps/web/public/_headers). O beacon do Cloudflare (`static.cloudflareinsights.com`) já está liberado em `script-src` e `https://cloudflareinsights.com` em `connect-src` de `_headers` (travado por `quality-gate.spec.mjs`, sem `'unsafe-inline'`/`'unsafe-eval'` em `script-src`); após o deploy, valide no Console do navegador que não há bloqueio de CSP.
3. Na aba **Functions**, acompanhe quantas chamadas passaram pelo proxy `/api/*`, `/health/*` e `/socket.io/*` e se houve erros `5xx`/`502`.

### 2.2. Contas Criadas, Personagens, Outbox e Auditoria (Neon PostgreSQL)

1. Acesse o console do **Neon** → projeto **`covenant`** (`floral-heart-71252126`) → branch **`production`** → **SQL Editor**.
2. Execute os blocos **somente leitura** abaixo (nunca leia `passwordHash` ou `totpSecretEncrypted`):

```sql
-- 1) Resumo geral de usuarios, verificacao, MFA e OAuth
SELECT
  COUNT(*) AS total_accounts,
  COUNT(*) FILTER (WHERE "emailVerifiedAt" IS NOT NULL) AS verified_emails,
  COUNT(*) FILTER (WHERE "mfaEnabled" = true) AS mfa_enabled_count,
  COUNT(*) FILTER (WHERE role <> 'PLAYER') AS privileged_accounts,
  MAX("createdAt") AS latest_signup_at
FROM "Account";

-- 2) Novos cadastros por dia (ultimos 14 dias)
SELECT
  DATE_TRUNC('day', "createdAt")::date AS day,
  COUNT(*) AS new_accounts
FROM "Account"
WHERE "createdAt" >= NOW() - INTERVAL '14 days'
GROUP BY 1
ORDER BY 1 DESC;

-- 3) Ultimos 20 jogadores cadastrados (projeção segura sem segredos)
SELECT
  id,
  username,
  role,
  ("emailVerifiedAt" IS NOT NULL) AS email_verified,
  "mfaEnabled",
  "createdAt"
FROM "Account"
ORDER BY "createdAt" DESC
LIMIT 20;

-- 4) Distribuicao de personagens por origem
SELECT
  "originKey",
  COUNT(*) AS total
FROM "Character"
GROUP BY "originKey"
ORDER BY total DESC
LIMIT 15;

-- 5) Saude da fila Transactional Outbox (Kafka relay)
SELECT
  status,
  COUNT(*) AS total,
  MAX("createdAt") AS newest_event_at
FROM "OutboxEvent"
GROUP BY status;

-- 6) Eventos Outbox com falha ou pendentes antigos (se houver)
SELECT id, "aggregateType", "eventType", status, "retryCount", "lastError", "createdAt", "processedAt"
FROM "OutboxEvent"
WHERE status <> 'PUBLISHED' OR "retryCount" > 0
ORDER BY "createdAt" DESC
LIMIT 25;

-- 7) Ultimos 30 registros de auditoria (RBAC, login, LGPD, tokens)
SELECT id, "actorAccountId", "actorRole", action, resource, outcome, "traceId", "createdAt"
FROM "AuditLog"
ORDER BY "createdAt" DESC
LIMIT 30;
```

### 2.3. Sessões Ativas e Namespaces (Upstash Redis)

1. Acesse o **Upstash Console** → banco **`covenant-redis`** (`saved-ewe-133250.upstash.io`).
2. Na aba **Metrics**, confira comandos/dia, taxa de *hit/miss* e uso de memória (atenção à cota gratuita de `500k` comandos/mês).
3. Na aba **Data Browser** ou **CLI** do Upstash, use apenas `SCAN` (nunca `KEYS *` em produção, pois bloqueia o event loop do Redis):

```redis
DBSIZE
INFO memory
SCAN 0 MATCH sess:* COUNT 100
SCAN 0 MATCH world:* COUNT 100
```

> **Regra de segurança:** nunca leia nem copie valores inteiros de `sess:*` ou `otp:*` para logs ou prints; apenas valide existência/contagem via `SCAN` e `TTL`.

### 2.4. Eventos do Outbox e DLQ (produção sem Kafka desde 2026-12-25)

A produção roda com `KAFKA_ENABLED=false` (a Aiven encerra o Kafka grátis em 16/01/2027): o relay entrega os eventos no próprio processo ([doc 06, seção 2.1](06-cache-redis-e-eventos-kafka.md)).

1. No `/admin`, o card **Outbox** mostra `pending`, `published` e `failed`; `failed` acima de `0` indica evento que esgotou as `5` tentativas.
2. A DLQ vira log: procure `KAFKA_LOCAL_DLQ` no **Log stream** da Azure (seção 2.5); a linha traz só o tópico de origem e o motivo.
3. O `/health/ready` mostra `kafka: up` com `detail: "disabled: in-process delivery"`, e a aba **Kafka** do `/admin` aparece como indisponível.
4. Com `KAFKA_ENABLED=true` (local com Redpanda, ou um broker gerenciado de novo), a aba **Kafka** volta a mostrar tópicos, lag dos consumer groups e a DLQ `covenant.dlq.v1`.

### 2.5. Logs, Erros 5xx e Snapshot de Telemetria (Azure Container Apps)

1. No **Portal Azure**, abra o Container App **`covenant-api`** (Resource Group **`rg-covenant-prod`**) → **Monitoring** → **Log stream** para acompanhar os logs JSON do `StructuredLoggerService` ao vivo (filtrando por `"level":"error"`).
2. Pelo terminal local autenticado no Azure CLI:

   ```bash
   az containerapp logs show \
     --name covenant-api \
     --resource-group rg-covenant-prod \
     --follow
   ```

3. **Endpoint protegido já existente (`GET /api/v1/admin/telemetry`):**
   - Já implementado no [`AdminModule`](../apps/api/src/modules/admin/admin.module.ts), exigindo `@Roles('ADMIN')`, `@Scopes('ops:admin')` e MFA; é o mesmo dado que a aba de telemetria do `/admin` mostra (a rota antiga `/api/v1/system/telemetry` saiu em 2026-12-17).
   - Para consultar com sua própria conta em produção:
     1. Crie sua conta normalmente em `https://covenant-game.pages.dev/`, verifique o e-mail e ative o **MFA (TOTP ou Passkey)**.
     2. Promova apenas a **sua** conta no SQL Editor do Neon (bootstrap administrativo seguro, sem rota HTTP pública):

        ```sql
        UPDATE "Account" SET role = 'ADMIN' WHERE username = 'seu_username';
        ```

     3. Faça **logout e login novamente** (para emitir nova sessão Redis com `role = 'ADMIN'`) e acesse `/admin` (ou `https://covenant-game.pages.dev/api/v1/admin/telemetry`) autenticado no navegador.

### 2.6. Entregabilidade de E-mails (Resend)

1. Acesse o painel **Resend** → **Emails** para confirmar se os OTPs de verificação, boas-vindas e reset de senha estão sendo entregues (`Delivered`) ou bloqueados (`Bounced` / restrição de destinatário enquanto o remetente usar `onboarding@resend.dev` antes do domínio próprio).

---

## 3. Parte 2 — Métricas de Negócio (`MEL-08`) & `world-perf` (`MEL-27`) Implementadas

O endpoint `GET /api/v1/admin/telemetry` retorna o snapshot em memória da réplica (HTTP, Redis, Prisma, Kafka, WS, RUM, `worldPerf`, IA e contadores de negócio), enquanto a exportação OTLP mantém histórico persistente na nuvem (Grafana Cloud).

### 3.1. Decisões de Infraestrutura Aplicadas (`MEL-08-INFRA`)

1. **Sentry: fora do escopo por ora (decisão de evitar ferramentas duplicadas).** Erros `5xx` e crashes do Angular (via `/api/v1/telemetry/errors`, com opt-in LGPD) ficam nos logs estruturados (`errorCode`, `traceId`) em Loki/Grafana Cloud, com alertas por `errorCode` e `alerts.yml`. O reporter `SentryErrorReporterService`, o `ErrorReporterPort` e as variáveis `SENTRY_*` foram removidos (campo `sentryEnabled` saiu do `TelemetrySnapshotSchema`). Reavaliar quando houver tráfego real, por causa do agrupamento de erros e dos stack traces legíveis do front (source maps).
2. **OTLP no Grafana Cloud Free:** configurado na Azure (`OTEL_ENABLED=true`, `OTEL_EXPORTER_OTLP_ENDPOINT` e segredo `OTEL_EXPORTER_OTLP_HEADERS`) com pré-carregamento via `instrumentation.ts` / `otel-preload.ts` para reter métricas, logs e traces na nuvem fora do container efêmero.
3. **Monitor de Uptime Externo:** check gratuito no **Better Stack** (`GET` a cada `3 min`, alerta por e-mail), inicialmente criado em `/health/ready` e **atualizado em `2026-12-21` para `https://covenant-game.pages.dev/health/live`**, validando Cloudflare, proxy e container sem tocar em nenhuma dependência ([doc 31 INF-4](31-auditoria-do-projeto.md)) e garantindo o *scale-to-zero* do Neon (`MEL-42`). Desde o `MEL-42` (2026-12-16), sem tráfego real nos últimos 4 min `/health/ready` também **não consulta o Postgres** (repete o último resultado saudável: `detail: 'idle: scale-to-zero, last probe up'`; se a última sonda falhou, continua consultando até o banco voltar), mantendo-se como verificação pós-deploy do [`deploy.yml`](../.github/workflows/deploy.yml) para confirmar banco, Redis, Kafka e S3 logo após a publicação.

### 3.2. Métricas de Negócio Instrumentadas (`MEL-08` + `MEL-27` — Concluído)

Estendidos em [`TelemetryMetricsPort`](../apps/api/src/common/telemetry/telemetry.port.ts), [`OpenTelemetryService`](../apps/api/src/common/telemetry/opentelemetry.service.ts) e [`TelemetrySnapshotSchema`](../packages/shared/src/schemas/health.schemas.ts) com contadores de baixa cardinalidade (zero PII nos labels):

| Métrica | Tipo OTel | Labels permitidos | Onde é registrada |
| :--- | :--- | :--- | :--- |
| `business_account_registrations_total` | Counter | `method=password\|google` | `AccountSessionIssuer` (`CredentialsAuthService` / `GoogleAccountLinker`) |
| `business_account_logins_total` | Counter | `method=password\|google\|passkey`, `mfa=true\|false` | `AccountSessionIssuer` (`CredentialsAuthService` / `GoogleAccountLinker` / `PasskeyService`) |
| `business_character_created_total` | Counter | `origin` | `CharactersService` |
| `business_devkit_runs_total` | Counter | `status` | `DevkitAgentService` |
| `world.perf.fps_avg` / `world.perf.frame_p99` | Histogram | `hardware.profile`, `hardware.tier`, `perf.below_target` | `TelemetryIngestionService` (`POST /api/v1/telemetry/world-perf`, `MEL-27`) |

---

## 4. Parte 3 — Arquitetura Implementada do Painel Admin / Ops Console (`/admin` — `MEL-09`)

O painel administrativo está implementado em [`AdminModule`](../apps/api/src/modules/admin/admin.module.ts) e [`admin-console/`](../apps/web/src/app/features/admin-console/) seguindo estritamente [`AGENTS.md`](../AGENTS.md) e [`REQ-SEC-01..35`](16-cookies-lgpd-e-requisitos.md#43-catálogo-normativo-de-requisitos-de-segurança-req-sec-01-a-req-sec-35).

### 4.1. Arquitetura de Fluxo e Segurança

```mermaid
flowchart LR
  AdminUser(["Operador (ADMIN + MFA)"]) -->|"Rota lazy /admin<br/>(adminGuard)"| WebAdmin["Angular AdminConsolePageComponent<br/>(apps/web)"]
  WebAdmin -->|"HTTPS same-origin + Cookie HttpOnly"| Proxy["Cloudflare Pages Proxy<br/>/api/v1/admin/*"]
  Proxy --> Guards["NestJS Guards:<br/>SessionAuthGuard -> RbacGuard (@Roles ADMIN, @Scopes ops:admin) -> AccountThrottlerGuard -> AdminMfaGuard"]
  Guards --> AdminCtrl["AdminController + AdminService<br/>(apps/api/src/modules/admin)"]
  AdminCtrl -->|"AdminRepository (sem hashes)"| PG[("PostgreSQL / Prisma<br/>Account, OutboxEvent, AuditLog")]
  AdminCtrl -->|"SCAN limitado + INFO"| RD[("Upstash Redis<br/>Namespaces & Cache")]
  AdminCtrl -->|"kafka-admin.util.ts"| KF[["Kafka (quando KAFKA_ENABLED=true)<br/>Tópicos, Lag & DLQ"]]
  AdminCtrl -->|"Snapshot + Probes"| OTel["OpenTelemetry & Health"]
  AdminCtrl -->|"Registra toda ação"| Audit[("AuditLog append-only")]
```

### 4.2. Regras Aplicadas de Blindagem (`REQ-SEC`)

1. **Escopo `ops:admin` em `@covenant/shared`:**
   - `PermissionScopeSchema` e `ROLE_DEFAULT_SCOPES` em [`rbac.schemas.ts`](../packages/shared/src/schemas/rbac.schemas.ts) atribuem `'ops:admin'` exclusivamente ao perfil `ADMIN` (mantendo `'ops:audit'` para `MODERATOR` e `ADMIN`).
2. **Dupla barreira de acesso (`@Roles('ADMIN')` + `@Scopes('ops:admin')` + `AdminMfaGuard`):**
   - Mesmo um usuário com `role = 'ADMIN'` só acessa `/api/v1/admin/*` se a conta estiver com `mfaEnabled === true` (ou em ambiente local `NODE_ENV=development` quando permitido).
   - Rate limit dedicado via `AccountThrottlerGuard` (`30 req/min` por `accountId`) para proteger o Upstash Redis.
3. **Proibição Absoluta de Exposição de Segredos ou SQL Arbitrário:**
   - Sem terminal SQL livre nem comandos `EVAL`/`FLUSHALL` no Redis.
   - **Projeção estrita no Prisma (`select`):** jamais retorna `passwordHash`, `totpSecretEncrypted`, `tokenHash`, `codeHash`, `publicKey` ou `ipHash` bruto.
   - **Redis seguro:** `GET /admin/redis/summary` lê apenas `INFO`, `DBSIZE`, contagem por prefixo via `SCAN` limitado com cache curto; valores de `sess:*`, `otp:*` e `rl:*` nunca são expostos.
   - **Kafka seguro:** exibe apenas tópicos, partições, offsets, *consumer group lag* e metadados sanitizados da DLQ; nunca exibe payloads de `covenant.notifications.email.v1`.
4. **Auditoria Imutável (`AuditLog`):**
   - Leituras sensíveis (`admin.users.listed`, `admin.database.viewed`, `admin.kafka.viewed`) e mutações (`admin.outbox.retried`, `admin.redis.cache.purged`) gravam registro append-only em `AuditLog` com `actorAccountId`, `traceId` e metadados.
5. **Bootstrap de Admin fora da API:**
   - Nenhum endpoint HTTP público promove usuário a `ADMIN` — a promoção inicial ocorre via SQL direto no Neon.

### 4.3. Contratos de API Ativos (`apps/api/src/modules/admin/`)

Os contratos de query e resposta residem em [`admin.schemas.ts`](../packages/shared/src/schemas/admin.schemas.ts), validados por `ZodValidationPipe` e com **paginação obrigatória** (`limit`/`offset` com teto máximo `50`):

| Método & Rota | Descrição | Guardas & Observações |
| :--- | :--- | :--- |
| `GET /api/v1/admin/overview` | KPIs consolidados: total de contas, novos nas últimas 24h/7d/30d, verificados, MFA ativo, `charactersTotal`, `booksTotal`, `devkitThreadsTotal`, status do Outbox, memória Redis, lag Kafka e uptime da API. | `ADMIN` + `ops:admin` + `AdminMfaGuard` |
| `GET /api/v1/admin/users?limit=20&offset=0&q=&role=&verified=` | Lista paginada de contas (`id`, `username`, `email` mascarado, `role`, `emailVerified`, `mfaEnabled`, contagem de `passkeys`/`oauthAccounts`/`characters`, `createdAt`). | Sem colunas de hash/segredo; grava `AuditLog`. |
| `GET /api/v1/admin/database/summary?outboxStatus=&limit=20&offset=0` | Contagem exata das `12` tabelas do schema, lista paginada de `OutboxEvent` (`PENDING`/`PUBLISHED`/`FAILED`; `limit`/`offset` valem só para ela) e os `limit` registros mais recentes de `AuditLog`, sem paginação. | Consultas tipadas via `AdminRepository` (zero `$queryRawUnsafe`). |
| `POST /api/v1/admin/database/outbox/:eventId/retry` | Reenfileira um `OutboxEvent` com status `FAILED` resetando `status = 'PENDING'`, `processedAt = null` e `retryCount = 0` para o `OutboxRelayService` reprocessar. | Ação auditada + confirmação explícita na UI. |
| `GET /api/v1/admin/redis/summary?prefix=world:&limit=25` | `DBSIZE`, uso de memória (`used_memory_human`), taxa hit/miss do Redis e contagem por prefixo sem expor valores sensíveis. | Cache curto para proteger cota Upstash. |
| `DELETE /api/v1/admin/redis/cache` | Invalida chaves públicas em lote controlado (`SCAN` + `UNLINK` restrito a `world:presence:` / `world:last-position:`). | Exige confirmação na UI e grava `AuditLog`. |
| `GET /api/v1/admin/kafka/summary` | Lista tópicos (`KAFKA_TOPICS`), partições, *watermarks*, *consumer groups* e lag total por grupo via `kafka.admin()`, além da `covenant.dlq.v1`. | Timeout curto para não travar a tela se o broker oscilar. |
| `GET /api/v1/admin/telemetry` | Agrega `TelemetrySnapshot` atual (incluindo métricas `worldPerf` por perfil), `/health/ready`, saúde do PostgreSQL/Redis/Kafka/S3, métricas de IA e conexões WebSocket ativas. | Reutiliza `TelemetryMetricsPort` + `InfraProbesService`. |

### 4.4. Arquitetura Front-end Ativa (`apps/web/src/app/features/admin-console/`)

Carregada em chunk lazy para não impactar o orçamento inicial (`750 kB` aviso / `950 kB` erro em `angular.json`):

1. **Rota Lazy + Guard Dedicado:**
   - Rota `{ path: 'admin', canActivate: [authGuard, adminGuard], loadComponent: ... }` em [`app.routes.ts`](../apps/web/src/app/app.routes.ts).
   - `adminGuard` verifica `AuthStore.isAdmin()` (`AuthStore.account()?.role === 'ADMIN'`, redirecionando silenciosamente para `/inicio`).
   - No [`HudUserMenuComponent`](../apps/web/src/app/shared/hud/hud-user-menu.component.ts), o botão **"Painel Admin"** aparece apenas quando `isAdmin()` é verdadeiro.
   - `SeoMetaService` aplica `<meta name="robots" content="noindex, nofollow">` em `/admin`.
2. **Decomposição SOLID:**
   - `admin-console.store.ts` + `admin-api.client.ts` (estado por Signal com *Discriminated Unions*).
   - `admin-console-page.component.ts` com 6 abas segmentadas usando tokens `--game-*` e primitivos `.cov-*`:
     1. **Visão Geral:** cards de métricas (Contas, Verificados, MFA, Personagens, Livros, Devkit Threads, Outbox, Redis, Kafka, Erros 5xx) + série diária dos últimos `14` dias.
     2. **Usuários & Contas:** busca, filtros (`role` e `verified`) e tabela paginada.
     3. **Banco de Dados & Auditoria:** saúde das `12` tabelas, fila `OutboxEvent` filtrável por status, com botão **Reprocessar** (`FAILED`), e trilha `AuditLog` com os eventos mais recentes.
     4. **Redis & Cache:** consumo de memória, hit ratio e limpeza controlada (`world:presence:` / `world:last-position:`).
     5. **Kafka & Mensageria:** tópicos, partições, *high watermark* e contagem estimada da DLQ (`covenant.dlq.v1`), sem payloads (o lag total dos consumidores aparece na Visão Geral).
     6. **Telemetria & Saúde:** leitura viva de `/api/v1/admin/telemetry` (incluindo tabela `world-perf` por perfil), probes (`Postgres`, `Redis`, `Kafka`, `S3`) e métricas de IA/WebSocket.
3. **Estados Completos e Acessibilidade (WCAG 2.2 AA):**
   - Todas as 6 abas tratam *Loading*, *Empty*, *Error* (com *Tentar novamente*), *Success* e *Mutating* com confirmação explícita em duas etapas.

---

## 5. Histórico de Entregas Realizadas (`MEL-08` e `MEL-09`)

1. **Etapa 1 — Operação Cloud (`MEL-08-INFRA` — Concluído em `2026-12-21`):** `Cloud Deploy #178` (`50886124077`, `main@18ae86d`) concluído, OTLP ativo no Azure com métricas no **Prometheus** e traces no **Tempo** confirmados no Grafana Cloud após as `17:00`, Web Analytics ativo no Cloudflare e monitor Better Stack atualizado para `https://covenant-game.pages.dev/health/live` (logs Loki a conferir quando ocorrer erro real).
2. **Etapa 2 — Métricas de Negócio & `world-perf` (`MEL-08` + `MEL-27` — Concluídos):** contadores `business_*` em `OpenTelemetryService`, `world.perf.*` em `TelemetryIngestionService`, `'ops:admin'` em `rbac.schemas.ts` e `admin.schemas.ts` em `@covenant/shared`.
3. **Etapa 3 — Back-end `AdminModule` (`MEL-09` — Concluído):** [`AdminController`](../apps/api/src/modules/admin/admin.controller.ts), [`AdminService`](../apps/api/src/modules/admin/admin.service.ts), [`AdminRepository`](../apps/api/src/modules/admin/admin.repository.ts), [`AdminMfaGuard`](../apps/api/src/modules/admin/admin-mfa.guard.ts), [`redis-admin.util.ts`](../apps/api/src/infra/redis-admin.util.ts) e [`kafka-admin.util.ts`](../apps/api/src/infra/kafka-admin.util.ts) com testes unitários e [`admin.e2e-spec.ts`](../apps/api/test/admin.e2e-spec.ts).
4. **Etapa 4 — Front-end `/admin` (`MEL-09` — Concluído):** `admin-console/` em chunk lazy, 6 abas em conformidade com ESLint/SonarQube/Prettier, testes Vitest, inspeção visual em `1440×900` e `375×812` e sincronização de [`README.md`](../README.md) e [`docs/14`](14-status-e-changelog-implementacao.md).
