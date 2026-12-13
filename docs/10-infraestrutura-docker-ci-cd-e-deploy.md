# 10 — Infraestrutura Docker, Observabilidade e Deploy

## 1. Ambiente Local Unificado (`infra/docker/docker-compose.yml`)

1. Copie `.env.example` para `.env` na raiz do repositório (arquivo ignorado pelo Git — **nunca versione senhas reais** nem deixe segredos hardcoded no YAML).
2. Suba toda a infraestrutura distribuída com verificações de saúde (`healthcheck`) em um único comando:

```bash
docker compose --env-file .env -f infra/docker/docker-compose.yml up -d
```

- **PostgreSQL 16 + `pgvector` (`pgvector/pgvector:pg16`):** container `covenant-postgres` com extensão vetorial `vector` para o índice híbrido RAG (`DevkitKnowledgeChunk`), porta externa `5433` e `healthcheck` `pg_isready`.
- **Container opcional da API (`--profile app`):** o `docker-compose.yml` também oferece o serviço opcional `api` apontando para `infra/docker/api.Dockerfile` (com `.dockerignore` liberando seletivamente `docs/*.md`, `AGENTS.md`, `README.md`, `_tokens.scss` e `assets/{models,textures,game}` para que MCP e RAG funcionem integralmente dentro do container).
- **Portas padrão parametrizadas no `.env`:** `POSTGRES_PORT=5433`, `REDPANDA_CONSOLE_PORT=8085` e `GRAFANA_PORT=3005` evitam conflito com eventuais instâncias nativas do Windows/Linux nas portas `5432`, `8080` e com a `covenant-api` na porta `3000`.
- **Stack Completa de Observabilidade Local + Perfil SaaS (`infra/observability/`):** além dos serviços transacionais (`postgres`, `redis`, `redpanda`, `redpanda-console`, `minio`/`pgsty/silo`, `mailpit`), o `docker-compose.yml` orquestra `otel-collector` (`:4317/:4318/:8889`), `prometheus` (`:9090` + `alerts.yml`), `postgres-exporter` (`:9187`), `redis-exporter` (`:9121`), `loki` (`:3100`, retenção `30d`), `promtail`, `tempo` (`:3200`), `grafana` (`:3005` autenticado em `127.0.0.1`) e o `datadog-agent` isolado em `--profile datadog` (`npm run infra:datadog:up`). Consulte a arquitetura completa em [19 — Observabilidade Híbrida, Telemetria e Monitoramento](19-observabilidade-telemetria-e-monitoramento.md).
- **Object Storage S3 local (`pgsty/silo`):** como as imagens públicas antigas `minio/minio` e `minio/mc` no Docker Hub tiveram o acesso público restringido, o ambiente usa a release pinada `pgsty/silo:RELEASE.2026-11-12T00-00-00Z` (drop-in 100% compatível com a API S3, console na `:9001` e cliente `mc` embutido na mesma imagem), reduzindo também o número de downloads.

```yaml
services:
  postgres:
    image: postgres:16-alpine
    container_name: covenant-postgres
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER:?Defina POSTGRES_USER no .env}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?Defina POSTGRES_PASSWORD no .env}
      POSTGRES_DB: ${POSTGRES_DB:?Defina POSTGRES_DB no .env}
    ports:
      - "${POSTGRES_PORT:-5433}:5432"
    volumes:
      - pg_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U \"$${POSTGRES_USER}\" -d \"$${POSTGRES_DB}\""]
      interval: 5s
      timeout: 5s
      retries: 10
      start_period: 10s

  redis:
    image: redis:7-alpine
    container_name: covenant-redis
    restart: unless-stopped
    command: ["redis-server", "--appendonly", "yes"]
    ports:
      - "${REDIS_PORT:-6379}:6379"
    volumes:
      - redis_data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 10
      start_period: 5s

  redpanda:
    image: redpandadata/redpanda:v24.2.4
    container_name: covenant-redpanda
    restart: unless-stopped
    command:
      - redpanda
      - start
      - --kafka-addr internal://0.0.0.0:9092,external://0.0.0.0:19092
      - --advertise-kafka-addr internal://redpanda:9092,external://localhost:${REDPANDA_KAFKA_PORT:-19092}
      - --pandaproxy-addr internal://0.0.0.0:8082,external://0.0.0.0:18082
      - --advertise-pandaproxy-addr internal://redpanda:8082,external://localhost:${REDPANDA_PROXY_PORT:-18082}
      - --smp 1
      - --memory 1G
      - --mode dev-container
    ports:
      - "${REDPANDA_KAFKA_PORT:-19092}:19092"
      - "${REDPANDA_PROXY_PORT:-18082}:18082"
    volumes:
      - redpanda_data:/var/lib/redpanda/data
    healthcheck:
      test: ["CMD-SHELL", "rpk cluster health | grep -E 'Healthy:.+true'"]
      interval: 10s
      timeout: 5s
      retries: 10
      start_period: 15s

  redpanda-console:
    image: redpandadata/console:v2.7.2
    container_name: covenant-redpanda-console
    restart: unless-stopped
    depends_on:
      redpanda:
        condition: service_healthy
    environment:
      KAFKA_BROKERS: redpanda:9092
    ports:
      - "${REDPANDA_CONSOLE_PORT:-8085}:8080"

  minio:
    image: pgsty/silo:RELEASE.2026-11-12T00-00-00Z
    container_name: covenant-minio
    restart: unless-stopped
    command: server /data --console-address ":9001"
    environment:
      MINIO_ROOT_USER: ${MINIO_ROOT_USER:?Defina MINIO_ROOT_USER no .env}
      MINIO_ROOT_PASSWORD: ${MINIO_ROOT_PASSWORD:?Defina MINIO_ROOT_PASSWORD no .env}
    ports:
      - "${MINIO_API_PORT:-9000}:9000"
      - "${MINIO_CONSOLE_PORT:-9001}:9001"
    volumes:
      - minio_data:/data
    healthcheck:
      test: ["CMD", "mc", "ready", "local"]
      interval: 5s
      timeout: 5s
      retries: 10
      start_period: 10s

  minio-init:
    image: pgsty/silo:RELEASE.2026-11-12T00-00-00Z
    container_name: covenant-minio-init
    restart: "no"
    depends_on:
      minio:
        condition: service_healthy
    environment:
      MINIO_ROOT_USER: ${MINIO_ROOT_USER:?Defina MINIO_ROOT_USER no .env}
      MINIO_ROOT_PASSWORD: ${MINIO_ROOT_PASSWORD:?Defina MINIO_ROOT_PASSWORD no .env}
      S3_BUCKET_ROMS: ${S3_BUCKET_ROMS:-covenant-assets}
      S3_BUCKET_SAVES: ${S3_BUCKET_SAVES:-covenant-saves}
    entrypoint:
      - /bin/sh
      - -c
      - |
        set -eu
        mc alias set local http://minio:9000 "$$MINIO_ROOT_USER" "$$MINIO_ROOT_PASSWORD"
        mc mb --ignore-existing "local/$${S3_BUCKET_ROMS}"
        mc mb --ignore-existing "local/$${S3_BUCKET_SAVES}"
        mc anonymous set none "local/$${S3_BUCKET_ROMS}"
        mc anonymous set none "local/$${S3_BUCKET_SAVES}"
        mc ls local

  mailpit:
    image: axllent/mailpit:v1.22
    container_name: covenant-mailpit
    restart: unless-stopped
    environment:
      MP_MAX_MESSAGES: 500
      MP_SMTP_AUTH_ACCEPT_ANY: 1
      MP_SMTP_AUTH_ALLOW_INSECURE: 1
    ports:
      - "${MAILPIT_SMTP_PORT:-1025}:1025"
      - "${MAILPIT_UI_PORT:-8025}:8025"
    healthcheck:
      test: ["CMD", "/mailpit", "readyz"]
      interval: 5s
      timeout: 3s
      retries: 10
      start_period: 5s

volumes:
  pg_data:
  redis_data:
  redpanda_data:
  minio_data:
```

---

## 2. Padrão de Containers em Produção (Dockerfiles)

Todos os serviços empacotados em container (`apps/api`, Workers, Web SSR/Nginx) seguem rigorosamente:

1. **Multi-Stage Build:** etapa `builder` instala dependências e compila TypeScript; etapa `runner` copia apenas o artefato compilado e dependências de produção sobre base mínima (`node:22-alpine` ou `distroless`).
2. **Execução sem privilégios de `root`:** usuário e grupo dedicados (`USER node` / `appuser`) com permissões mínimas de escrita.
3. **`HEALTHCHECK` nativo no Dockerfile** apontando para `/health/live`.
4. **12-Factor App:** configuração integral via variáveis de ambiente (`.env` fora do repositório) e processos *stateless*.
5. **Graceful Shutdown:** tratamento de sinais `SIGTERM` e `SIGINT` para drenar conexões HTTP/WebSocket, concluir mensagens em voo no Kafka com *commit* limpo de offsets e encerrar conexões Prisma/Redis.

---

## 3. Observabilidade & SRE (Os 3 Pilares)

### 3.1. Logs Estruturados em JSON

Proibido `console.log("erro no usuario " + id)` em texto solto. Toda aplicação emite JSON estruturado com campos padronizados (via `StructuredLoggerService` customizado sobre `process.stdout.write`):

- `timestamp`, `level`, `service_name`, `trace_id`, `span_id`, `error_code`, `message` — mascarando e nunca registrando senhas, tokens JWT, cookies ou PII sensível.

### 3.2. Distributed Tracing, Logs OTLP e APM SaaS (**OpenTelemetry + Tempo + Datadog opcional**)

- Instrumentação **OpenTelemetry SDK (3 Sinais)** ([`otel-sdk.bootstrap.ts`](../apps/api/src/common/telemetry/otel-sdk.bootstrap.ts) + [`opentelemetry.service.ts`](../apps/api/src/common/telemetry/opentelemetry.service.ts) + [`otel-instruments.util.ts`](../apps/api/src/common/telemetry/otel-instruments.util.ts) + [`telemetry.port.ts`](../apps/api/src/common/telemetry/telemetry.port.ts)) cobrindo HTTP (`CorrelationMiddleware`), Prisma (`PrismaService` query events), Redis (`RedisService`), KafkaJS (`KafkaService` + *Child Spans* `kafka.consume` nos consumidores), WebSocket (`WorldGateway`), Logs OTLP (`StructuredLoggerService`), RUM Angular (`WebTelemetryService` + `telemetryTraceInterceptor` via `POST /api/v1/telemetry/rum`) e endpoint protegido `/api/v1/system/telemetry` (`TelemetrySnapshotSchema`).
- **Erros e APM SaaS:** exceções 5xx do `GlobalExceptionFilter` e crashes do `GlobalErrorHandler` Angular (via túnel BFF `/api/v1/telemetry/errors` sob gate LGPD) viram logs estruturados com `errorCode`/`traceId` e métricas `unhandled_errors`, consultáveis em Loki/Grafana Cloud (sem Sentry por decisão de evitar ferramenta duplicada; ver [doc 22](22-observabilidade-em-producao-uso-e-painel-admin.md)); em paralelo, o perfil Docker `datadog` ativa o `datadog-agent` para Datadog Pro (GitHub Student Pack). Consulte os detalhes completos em [doc 19](19-observabilidade-telemetria-e-monitoramento.md).
- Propagação explícita do cabeçalho **W3C Trace Context (`traceparent`)** através de chamadas HTTP do Angular, eventos gravados em `OutboxEvent`, mensagens Kafka e notificações WebSocket, permitindo rastrear uma ação do usuário do clique no Angular até o processamento assíncrono em Worker no **Grafana Tempo**.

### 3.3. Métricas RED/USE e Probes de Saúde Distintos

- **Métricas RED (APIs/Consumers):** *Rate* (req/s), *Errors* (5xx / DLQ rate) e *Duration* (latência `p50`, `p95`, `p99`).
- **Métricas USE (Infraestrutura):** *Utilization*, *Saturation* (fila do `OutboxEvent` e *consumer lag* no Kafka) e *Errors*.
- **Separação rigorosa de Health Checks:**
  - `GET /health/live`: responde `200` enquanto o event loop do Node/NestJS estiver responsivo (usado pelo orquestrador para reiniciar travamentos).
  - `GET /health/ready`: valida ativamente conectividade com PostgreSQL, Redis, Redpanda e MinIO/S3 (usado pelo Load Balancer para liberar tráfego apenas quando as dependências estão saudáveis).

### 3.4. Governança Operacional, WAF, Cofre, CI/CD DevSecOps, Auditoria e SLAs (`Ondas 4–5`)

Conforme o catálogo normativo de **35 controles** em [doc 13 §9–10](13-dossie-de-seguranca-e-blindagem.md#9-governança-ampliada-de-segurança-privacidade-operações-e-ia-35-controles) e [doc 16 §4.3](16-cookies-lgpd-e-requisitos.md#43-catálogo-normativo-de-requisitos-de-segurança-req-sec-01-a-req-sec-35):

- **Borda WAF/DDoS, CORS/CSP & Anti-SSRF (`REQ-SEC-28, 33, 34`):** WAF + anti-bot Cloudflare com restrição de tráfego direto à origem Azure, `CORS_ORIGINS` explícito sem `*`, CSP estrita em `_headers`/`helmet()` e bloqueio pós-DNS contra IPs internos/metadados em qualquer fetch dinâmico.
- **Cofre Centralizado, KMS & Revisão de Terceiros (`REQ-SEC-05, 20, 30`):** migração progressiva de segredos distribuídos para cofre centralizado criptografado (Azure Key Vault / HashiCorp Vault / Doppler) com rotação periódica e auditoria trimestral de permissões em Cloudflare, Azure, Neon, Upstash, Aiven, Resend e Google.
- **Logs Restritos, Trilha Imutável, Alertas & Playbooks IRP (`REQ-SEC-04, 19, 21, 23, 35`):** consoles (Redpanda Console, Azure logs, OTel) restritos por RBAC/SSO/rede privada, redação sem PII (`TTL <= 30–90d`), armazenamento *append-only* (WORM) imutável para eventos críticos de segurança/LGPD e roteamento automático dos `errorCode`s para playbooks IRP.
- **SCA/SBOM, SAST/DAST, Sonar Gate, EDoS, Drift, Rollback & SLAs (`REQ-SEC-12, 13, 22, 25, 27, 29, 31, 32`):** `ci.yml` já executa `npm audit --omit=dev --audit-level=high`, Trivy + SBOM CycloneDX, Gitleaks, SAST bloqueante (CodeQL + ESLint/SonarJS), Zero Duplicação + Paridade SonarCloud (`audit:duplication` / `audit:sonar:local`), job bloqueante `sonarqube` (`0` issues/`0` hotspots/`0` duplicação) e Edge/Integration E2E — apoiados pelas skills preventivas `sonarqube-clean-code` e `sonarqube-quality-gate` ([doc 21](21-qualidade-de-codigo-sonarqube-e-regras.md)), restando incluir DAST automatizado (OWASP ZAP/Nuclei), além de *hard limits* de billing contra EDoS, sandbox efêmero sem rede para execução dinâmica de código, monitoramento de *drift*, rollback rápido e matriz de responsabilidade compartilhada ([doc 13 §9.6](13-dossie-de-seguranca-e-blindagem.md#96-matriz-de-responsabilidade-compartilhada-contratos-e-slas-27--req-sec-27)).

---

## 4. Topologia Cloud 100% Gratuita (Free Tiers + Benefícios de Estudante) e CI/CD

Para publicar a plataforma Full-Stack completa sem custo mensal fixo, a arquitetura combina **Free Tiers permanentes** (sem expiração de 30 dias) com **créditos do GitHub Student Developer Pack / e-mail acadêmico**:

```mermaid
flowchart LR
  User["Navegador Desktop & Mobile (Angular + WebGL2 + WASM)"] -->|"HTTPS / CDN Ilimitada"| CF["Cloudflare Pages / Vercel Hobby (apps/web)"]
  User -->|"HTTPS REST + WSS"| APIHost["Azure for Students / Heroku Student / OCI ARM / Render (apps/api + Workers)"]
  APIHost --> Neon[("Neon Serverless Postgres (Free Permanente)")]
  APIHost --> Upstash[("Upstash Redis (Free Permanente)")]
  APIHost --> Aiven[["Aiven Apache Kafka Free (5 Tópicos / Sem Cartão)"]]
  APIHost --> R2[("Cloudflare R2 (10 GB Free + $0 Egresso)")]
  User -->|"Presigned URL 60s"| R2
```

### Matriz de Hospedagem Custo Zero

| Camada | Provedor Gratuito Recomendado | Benefício / Limite Atual | Notas de Arquitetura |
| :--- | :--- | :--- | :--- |
| **Front-end Angular + WASM** | **Cloudflare Pages** (ou **Vercel Hobby**) | Gratuito permanente; banda estática ilimitada no Cloudflare Pages | *Cloudflare for Students* também isenta `$5/mês` do Workers Paid por 12 meses |
| **PostgreSQL** | **Neon** (ou **Supabase**) | Free Tier permanente sem cartão | Evitar Postgres gratuito do Render porque expira após 30 dias |
| **Redis** | **Upstash Redis** | Free Tier serverless permanente sem cartão | Ideal para sessões opacas BFF, rate limit Lua e cota diária de IA |
| **Storage ROMs & Saves** | **Cloudflare R2** | `10 GB` grátis sempre com **`$0` de taxa de tráfego (egress)** | Compatível com SDK S3; impede cobranças por downloads repetidos de ROMs |
| **Apache Kafka** | **Aiven for Apache Kafka Free** (ou **CloudAMQP Free** se optar por AMQP) | Até `5` tópicos (`2` partições cada, retenção `3d`) sem cartão | Tópicos consolidados em `4` de domínio + `1` DLQ unificada (ver [doc 06](06-cache-redis-e-eventos-kafka.md)) |
| **Back-end NestJS + Workers** | **Azure for Students** / **Heroku Student Pack** / **Oracle Always Free** / **Render Free** | Azure: `$100` por 12m sem cartão; Heroku Student: `$13/mês` por 24m; Oracle: VM ARM Always Free; Render: 750h/mês com *spin-down* 15m | Azure/Heroku Student mantêm WebSockets ativos 24/7 sem hibernação; DigitalOcean/Fly/Koyeb não possuem mais free tier equivalente |
| **Domínio Customizado** | **Namecheap / Name.com** (GitHub Student Pack) | `1` ano gratuito (`.me` ou `.tech`) | HTTPS automático via Cloudflare DNS |

### Pipeline CI/CD & Performance Release Gates (GitHub Actions)

- **Trigger em Pull Requests e pushes para `main` (portões obrigatórios de bloqueio descritos aqui e em [doc 11](11-performance-hardware-gates-e-mobile.md)):**
  1. `gitleaks` (secret scanning pré-`npm ci`) + `npm audit --omit=dev --audit-level=high` (`0` vulnerabilidades);
  2. `typecheck` compartilhado (`packages/shared`, `apps/api`, `apps/web`, `apps/mcp`), `lint` (`--max-warnings=0`, `eslint-plugin-sonarjs`, `no-duplicate-imports`, `no-await-in-loop`, `@typescript-eslint/no-floating-promises`, `complexity <= 15`, `max-depth <= 3`, `max-params <= 7`, `max-lines`, `max-lines-per-function`, `prefer-includes`, `prefer-optional-chain`, `prefer-readonly`, `no-base-to-string` com `checkUnknown: true` nos *type-checked*, `sonarjs/no-hardcoded-ip` em fontes de produção e `apps/api/test/**/*.ts`, além de `lint:scripts` via [`eslint.config.mjs`](../eslint.config.mjs)) + `format:check`;
  3. **Gate Local de Zero Duplicação, Paridade SonarCloud & CI/CD Completo (`npm run audit:duplication`, `npm run verify:commit`):** além do detector CPD (`jscpd` via [`scripts/sonar-quality-gate.mjs`](../scripts/sonar-quality-gate.mjs)) e do motor modular [`scripts/sonar-parity-rules.mjs`](../scripts/sonar-parity-rules.mjs) (`sonar-ts-parity.mjs`, `sonar-ts-call-parity.mjs`, `sonar-ts-collection-parity.mjs`, `sonar-ts-module-parity.mjs`, `sonar-html-parity.mjs`, `sonar-style-parity.mjs` — validando `S3863`, `S6582`, `S7737`, `S7747`, `S7758`, `S7763`, `S7764`, `S7765`, `S7766`, `S7727`, `S7649`, `S7776`, `S7778`, `S7780`, `S7781`, `S7785`, `Web:S6819`, `Web:S1082`, `Web:S6825`, `Web:S6842`, `Web:S6843`, `Web:S6850`, `Web:S6853`, `Web:S7927`, `css:S4656`, `css:S4666`, `css:S9440`, `python:S101`, `python:S7504`, `docker:S7020` e anti-supressão), [`scripts/ci-parity-checks.mjs`](../scripts/ci-parity-checks.mjs), [`scripts/docker-parity-checks.mjs`](../scripts/docker-parity-checks.mjs), [`scripts/secrets-parity-checks.mjs`](../scripts/secrets-parity-checks.mjs), [`scripts/security-parity-checks.mjs`](../scripts/security-parity-checks.mjs), [`scripts/resolve-executable.mjs`](../scripts/resolve-executable.mjs) e [`scripts/verify-docker-build.mjs`](../scripts/verify-docker-build.mjs) validam localmente detecção de segredos estilo Gitleaks + `postgres-uri-secret` + invariantes anti-CodeQL (`audit:secrets` / `secrets:S6698` / `MEL-16`), `prisma validate` (`audit:prisma`), contexto, linhas `RUN <= 120` (`docker:S7020`) e lifecycle hooks do `api.Dockerfile` (`audit:docker`), e invariantes de `deploy.yml`/`_headers`/`_routes.json`, cobertos pelas **Suites 1–12** de [`scripts/quality-gate.spec.mjs`](../scripts/quality-gate.spec.mjs).
  4. Testes unitários/caos, E2E HTTP edge, `build` (orçamentos de bundle), `npm run audit:ui`, suíte **Playwright E2E Web**, `docker build` + **Trivy** (`CRITICAL`) + **SBOM CycloneDX**, além dos jobs paralelos `sast` (**CodeQL**) e `integration-e2e` (PostgreSQL, Redis, Apache Kafka e S3 `pgsty/silo` reais);
  5. **Gate Bloqueante SonarQube Cloud (job `sonarqube` em `ci.yml`, `needs: [verify]`):** aguarda a análise do SonarQube Cloud referente ao commit/PR (`--wait --sha`) — ou executa `SonarSource/sonarqube-scan-action` quando `vars.SONAR_CI_SCAN == 'true'` e `secrets.SONAR_TOKEN` estiverem configurados — e **reprova automaticamente o pipeline** se qualquer uma das condições ocorrer:
     - `Quality Gate !== 'OK'`;
     - **Qualquer issue em aberto (`resolved=false` > `0`)**, independentemente de tipo (`BUG`, `VULNERABILITY`, `CODE_SMELL`) ou severidade (inclusive `MINOR` e `INFO`);
     - **Qualquer Security Hotspot pendente (`TO_REVIEW` > `0`)**;
     - **Qualquer duplicação de código (`duplicated_lines > 0`, `duplicated_blocks > 0`, `new_duplicated_lines > 0` ou `new_duplicated_blocks > 0`)**.
  6. **Guardrails Ativos no Job `verify` & Compose Local (`MEL-32` e `MEL-33` — Concluído):** todas as portas locais de `postgres`, `redis`, `redpanda`, `redpanda-console`, `minio` e `mailpit` em [`infra/docker/docker-compose.yml`](../infra/docker/docker-compose.yml) usam bind `127.0.0.1:`, `gltfpack` foi removido de `dependencies` da raiz (evitando entrada na imagem `api.Dockerfile` via `--include-workspace-root`) e `langchain` órfão foi removido de `apps/api/package.json`; o job `verify` (`node scripts/ci-parity-checks.mjs --docker-sim`) e os portões locais (`apps/api/eslint.config.mjs`, `ci-parity-checks.mjs`, `docker-parity-checks.mjs`, `security-parity-checks.mjs` e `ci-workflow-budget.spec.mjs`) bloqueiam automaticamente: (a) mapeamentos `ports:` no Compose sem `127.0.0.1:`; (b) dependências runtime em `dependencies` de raiz; (c) `$queryRawUnsafe`/`$executeRawUnsafe` no back-end; e (d) `catch {}` silenciosos em repositórios e bootstraps `Engine`/`Scene` sem `try/catch` com `dispose()`.
  7. *(Fases seguintes / Release Gates futuros em [doc 11](11-performance-hardware-gates-e-mobile.md)):* **Lighthouse CI (perfil mobile lento)** + teste de carga **`k6`** e DAST automatizado (OWASP ZAP/Nuclei).
- **Obrigação Pré-Commit / Pré-Push (Git Hooks & Agentes — Precedência Absoluta `P0-CI`):**
  - Os hooks versionados em [`.githooks/pre-commit`](../.githooks/pre-commit) e [`.githooks/pre-push`](../.githooks/pre-push) (ativados por `npm install` via `prepare` guarda-existência -> [`scripts/setup-git-hooks.mjs`](../scripts/setup-git-hooks.mjs), evitando falhas em builds Docker sem `scripts/`) disparam `npm run verify:commit` ([`scripts/verify-commit-fast.mjs`](../scripts/verify-commit-fast.mjs): checagem rápida em ~1–3s com `audit:secrets`, paridade Sonar/Prettier nos arquivos *staged* e `audit:prisma` condicional) e `npm run verify:push` ([`scripts/run-verify-suite.mjs`](../scripts/run-verify-suite.mjs) `--mode=push`: execução paralela por ondas com cache por *tree SHA* limpo — executando `build:shared` e `build:mcp` na **Onda 1** antes das etapas da API/LangGraph, seguido por `audit:secrets`, `audit:sonar:loc` (orçamento de linhas do SonarCloud Free), `audit:prisma`, `format:check`, `audit:deps`, `typecheck:*`, `lint:*` nos 4 workspaces + `lint:scripts`, `audit:duplication`, `test:quality-gates`, `test:unit:*`, `test:e2e:api`, `build:api`, `build:web`, `audit:ui`, `test:e2e:web` e `audit:docker`). As verificações pesadas de lint/typecheck/CPD permanecem concentradas em `npm test` (`--mode=test`) e no `pre-push` paralelo. Conforme [`AGENTS.md §0`](../AGENTS.md#0-prioridade-máxima-absoluta-regras-de-cicd--portão-sonarqube-sempre-à-frente-do-resto) e [doc 21](21-qualidade-de-codigo-sonarqube-e-regras.md), agentes também aplicam a skill preventiva `sonarqube-clean-code` e validam `npm run verify:push`, `npm run audit:ci` ([`scripts/ci-remote-status.mjs`](../scripts/ci-remote-status.mjs) — consulta remota via Node `fetch` lendo `GITHUB_TOKEN` do `.env` local, contornando bloqueios TLS do `gh` em proxies Windows) e `npm run audit:sonar` ([`scripts/sonar-quality-gate.mjs`](../scripts/sonar-quality-gate.mjs) `--mode=remote` com leitura automática de `SONAR_TOKEN` do `.env` via [`scripts/remote-env.mjs`](../scripts/remote-env.mjs)) para cumprir a regra **"Nunca Falhar Duas Vezes"**.
- **Trigger em Merge na `main` (`deploy.yml`):**
  - Executa migrations seguras do Prisma (`prisma migrate deploy` via `DATABASE_URL_UNPOOLED`), atualiza o container da API no Azure Container Apps, valida `/health/live`, compila o front-end Angular, roda `npm run audit:ui` e publica no Cloudflare Pages.

---

## 5. Estado Atual & Checklist da Migração Oficial (GitHub Pages -> Produção)

- **Infra local implementada:** `infra/docker/docker-compose.yml` com PostgreSQL 16 (`5433`), Redis 7 (`6379`), Redpanda (`19092`), Redpanda Console (`8085`), S3 compatível `pgsty/silo:RELEASE.2026-11-12T00-00-00Z` (`9000/9001`) e **Mailpit (`axllent/mailpit:v1.22` nas portas `1025/8025`)** com adaptador `MailService` pronto para **Resend / SMTP** em produção, além de `CorrelationMiddleware` (`x-correlation-id` + `traceparent`), `StructuredLoggerService`, `/health/live`, `/health/ready` e `.sonarcloud.properties` configurado na raiz.
- **Ponto Crítico para o Deploy de Sessão BFF (`HttpOnly` Cookies):**
  - Como a autenticação usa cookies `HttpOnly` (`__Host-covenant_session`, `SameSite=Lax`) e `CsrfOriginGuard`, hospedar Front-end (`*.pages.dev` / `*.vercel.app`) e Back-end (`*.onrender.com` / `*.azurecontainerapps.io`) em domínios distintos faz o navegador tratar as chamadas como *cross-site* e bloquear o cookie se não houver topologia compatível.
  - **Soluções arquiteturais previstas antes do go-live:**
    1. **Domínio compartilhado (Recomendado):** apontar `app.<dominio>` (Cloudflare Pages / Vercel) e `api.<dominio>` (Host API) ou fazer proxy reverso **`/api/*` e `/ws/*` no mesmo host do front-end** (Cloudflare Pages Functions / Worker ou Vercel Rewrites) — preservando `__Host-*` e `SameSite=Lax` intactos.
    2. **Subdomínios gratuitos sem domínio próprio:** configurar explicitamente `SameSite=None; Secure` (sem prefixo `__Host-` quando cross-site) combinado com allowlist estrita em `CORS_ORIGINS` e validação de `Origin` no `CsrfOriginGuard`.
- **Artefatos de Deploy Já Implementados no Repositório (Item 1 / Fase 3 Base):**
  1. **Container de Produção da API ([api.Dockerfile](../infra/docker/api.Dockerfile) + [.dockerignore](../.dockerignore)):** build multi-stage (`node:22-slim`), copiando os manifestos `package.json` dos **4 workspaces** (`packages/shared`, `apps/api`, `apps/web` e `apps/mcp`) para resolução íntegra de `npm ci --include-workspace-root`, compilando `@covenant/shared` e `@covenant/mcp` (`dist/index.js` + `dist/server.cjs`) no stage `builder` e copiando ambos para o runtime (`apps/mcp/package.json` + `apps/mcp/dist` além de `packages/shared`) para suportar o `McpDevkitBridgeService` do `DevkitAgentModule` em processo único, com usuário sem privilégios `USER node`, `.prisma/client` gerado no stage `prod-deps` e copiado para o runtime **sem CLI `/opt/prisma` nem migrations embutidas**, `HEALTHCHECK` nativo e boot stateless (`CMD ["node", "apps/api/dist/main.js"]`) sem risco de corrida DDL entre réplicas. A música do jogo (`apps/web/public/assets/game/audio`, ~150 MB) fica fora do contexto Docker, e o `deploy.yml` publica no ACR com `docker/build-push-action` reaproveitando o cache de camadas do CI (`cache-from: type=gha,scope=api-image`).
  2. **Suporte Cloud Gerenciado no Back-end:** `env.schema.ts`, `RedisService`, `KafkaService`, `InfraProbesService`, `app.setup.ts`, `schema.prisma` (`directUrl = env("DATABASE_URL_UNPOOLED")`) e `SessionService` preparados para **Neon** (`DATABASE_URL` `-pooler` + `DATABASE_URL_UNPOOLED` direta + timeout `4000ms` para *scale-to-zero*), **Upstash** (`rediss://` TLS + guard contra quedas transitórias), **Aiven Kafka** (`KAFKA_SSL`, `KAFKA_SSL_CA_PEM`, `KAFKA_SSL_CERT_PEM`, `KAFKA_SSL_KEY_PEM`, `KAFKA_SASL_*`), **`S3_ENABLED=false`** antes do R2, **`TRUST_PROXY=1`** atrás do proxy Azure/Cloudflare e cookies flexíveis (`COOKIE_SAMESITE`, `COOKIE_DOMAIN`).
  3. **Proxy Same-Origin & Headers no Cloudflare Pages:** [api-proxy.ts](../apps/web/cloudflare/api-proxy.ts) (com timeout `15s` e `502` JSON seguro), rotas em `apps/web/functions/{api,health,socket.io}/[[path]].ts`, [apps/web/public/_routes.json](../apps/web/public/_routes.json) e [apps/web/public/_headers](../apps/web/public/_headers) (`Strict-Transport-Security` + `connect-src 'self' blob:` sem `ws: wss:` wildcard) — garantindo cookies `__Host-*` e WebSocket no mesmo host (`*.pages.dev` ou domínio customizado do projeto).
  4. **Pipelines GitHub Actions:**
     - [ci.yml](../.github/workflows/ci.yml): job `verify` (**Gitleaks** pré-`npm ci` com [`.gitleaks.toml`](../.gitleaks.toml), `npm audit --omit=dev --audit-level=high` com `0` vulnerabilidades via `overrides` + `@prisma/config` na raiz, `typecheck`, `lint` com `eslint-plugin-sonarjs`, `no-await-in-loop`, `max-params`, `prefer-optional-chain` e `prefer-readonly`, `format:check`, **`audit:duplication`** com `jscpd` a `0%` e paridade estática SonarCloud via [`scripts/sonar-quality-gate.mjs`](../scripts/sonar-quality-gate.mjs), unitários/caos, E2E HTTP edge e WebSocket ([app.e2e-spec.ts](../apps/api/test/app.e2e-spec.ts), [oauth-cache-storage.e2e-spec.ts](../apps/api/test/oauth-cache-storage.e2e-spec.ts) e [world-sync.e2e-spec.ts](../apps/api/test/world-sync.e2e-spec.ts)), `build`, `audit:ui`, **Playwright E2E Web** (`npm run test:e2e:web` em [covenant-journey.e2e.ts](../apps/web/e2e/covenant-journey.e2e.ts)), `docker build` + **Trivy** via `aquasecurity/trivy-action` pinado por commit SHA de `v0.36.0` + SBOM CycloneDX), job **`sonarqube`** (`needs: [verify]`, checkout com `fetch-depth: ${{ vars.SONAR_CI_SCAN == 'true' && '0' || '1' }}` usando strings *truthy* para não cair no *falsy* `0 || 1`, checagem prévia de `SONAR_TOKEN` em repositório privado, validando `Quality Gate OK`, **`0` issues de qualquer severidade**, **`0` Security Hotspots `TO_REVIEW`** e **`0` linhas/blocos duplicados** via [`scripts/sonar-quality-gate.mjs`](../scripts/sonar-quality-gate.mjs) e opcionalmente `SonarSource/sonarqube-scan-action` quando `SONAR_CI_SCAN=true`, com [`.sonarcloud.properties`](../.sonarcloud.properties) classificando testes unitários, integração, Playwright E2E e `spec-helper.ts` em `sonar.test.inclusions`, conforme [doc 21](21-qualidade-de-codigo-sonarqube-e-regras.md)), job `sast` (**CodeQL v4** executando análise completa com upload para GitHub Code Scanning quando repositório público ou `ENABLE_CODEQL_UPLOAD=true`, e portão bloqueante local sobre SARIF via `node scripts/ci-parity-checks.mjs --codeql-sarif=codeql-results` + artefato `covenant-codeql-sarif` em repositórios privados sem GHAS) e job `integration-e2e` com `services:` reais (`postgres:16-alpine`, `redis:7-alpine`, `apache/kafka:3.9.2`, corrigindo o bug `KAFKA-18281` da `3.9.0`) e container S3 compatível (`pgsty/silo:RELEASE.2026-11-12T00-00-00Z`, `S3_ENABLED=true`), aplicando `prisma migrate deploy` e executando [app.integration-spec.ts](../apps/api/test/app.integration-spec.ts) (também executável localmente via `npm run test:integration:tc --workspace=covenant-api` com **Testcontainers** subindo Postgres, Redis, Redpanda e `pgsty/silo`). Governança complementada por [`.github/CODEOWNERS`](../.github/CODEOWNERS) e [`.github/pull_request_template.md`](../.github/pull_request_template.md).
     - [deploy.yml](../.github/workflows/deploy.yml): build/push ACR, detecção prévia do secret `DATABASE_URL_UNPOOLED` via step `db-secret` (sem acessar `secrets.*` diretamente em `if:`) e **step pré-deploy único de `prisma migrate deploy`**, atualização do Azure Container App e deploy no Cloudflare Pages (`ENABLE_CLOUD_DEPLOY=true` ou *dispatch* manual).
     - **Economia de minutos do GitHub Actions (repositório privado):** `ci.yml` tem `concurrency` com `cancel-in-progress` (um push novo no mesmo PR ou na `main` cancela o run antigo), `paths-ignore` para mudanças só de documentação (`docs/**`, `**/*.md`, `.claude/**`, `.agents/**`, `.gemini/**`, `assets/krita-imagens/**`), `workflow_dispatch` para rodar sob demanda, cache de camadas do `docker build` (`docker/build-push-action` com `type=gha`) e `timeout-minutes` em todo job. Mudanças só de docs passam pelo [docs-gate.yml](../.github/workflows/docs-gate.yml) (Gitleaks, `audit:boundaries`, `audit:secrets`, ~1 min). `deploy.yml` usa o grupo `deploy-production` sem cancelar o deploy em andamento. O job `changes` ([`scripts/ci-changed-areas.mjs`](../scripts/ci-changed-areas.mjs), via API do GitHub, sem `npm ci`) detecta o push que é o merge de um PR já testado e, nesse caso, pula `verify`, `sast`, `integration-e2e` e `sonarqube` (push direto na `main` segue com CI completo); também separa a área mexida: mudança só em `apps/web/` pula a integração real, o E2E HTTP da API, o `docker build` e o Trivy, e mudança só em `apps/api/`, `apps/mcp/` ou `infra/docker/` pula `audit:ui` e o Playwright (shared, scripts, lockfile e workflows rodam tudo). No `deploy.yml`, o mesmo script (`--mode=deploy`) publica só a API (mudanças de API ou de `docs/`, `AGENTS.md`, `README.md`, que vão na imagem para o RAG do Devkit) e/ou só o site; `workflow_dispatch` publica os dois. Todo job usa `runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}`: com a variável de repositório `CI_RUNNER` vazia, roda nos runners do GitHub; com `CI_RUNNER=covenant`, roda no runner próprio do responsável (Ubuntu no WSL do PC dele, instalado por [`scripts/runner-local/instalar-runner-wsl.sh`](../scripts/runner-local/instalar-runner-wsl.sh) com Node.js 22, Docker, Google Chrome e Azure CLI), que não gasta minutos. Adotado em 2026-12-11, quando a cota do Actions acabou até 22/01 e o GitHub passou a recusar os jobs; o CI e o deploy só rodam com o PC ligado e o runner ativo, e para voltar aos runners do GitHub basta apagar a variável. O runner próprio não é descartável como o do GitHub: containers com nome fixo (como o `covenant-ci-s3` da integração) são removidos antes de subir e no fim do job (`if: always()`), regra cobrada por `findUnreapedNamedContainers` em `scripts/ci-parity-checks.mjs`. Invariantes cobertos por [`scripts/ci-workflow-budget.spec.mjs`](../scripts/ci-workflow-budget.spec.mjs) e [`scripts/ci-changed-areas.spec.mjs`](../scripts/ci-changed-areas.spec.mjs) em `npm run test:quality-gates`.
- **Provisionamento Externo & Produção ao Vivo (Estado Real):**
  - [x] **Neon (Postgres 16 + `pgvector` `0.8.7` — `aws-sa-east-1`):** projeto `covenant` (`floral-heart-71252126`), branch `production` (`br-plain-dream-b6k7037b`), banco `covenant` criado e migração `20261201000000_init_covenant_schema` aplicada com sucesso (`12` tabelas incluindo `_prisma_migrations`).
  - [x] **Upstash (`covenant-redis` — `sa-east-1`):** banco gratuito (`c1715045-0914-4ba4-a76f-85096add696a`, `saved-ewe-133250.upstash.io`, TLS `rediss://`) migrado e configurado em `REDIS_URL` da API.
  - [x] **Aiven for Apache Kafka Free (`do-nyc`):** instância gerenciada Aiven Kafka (mTLS, porta `16824`) reconfigurada com os `3` tópicos do Covenant (`covenant.world.events.v1`, `covenant.notifications.email.v1`, `covenant.dlq.v1`).
  - [x] **Resend (`MAIL_TRANSPORT=resend`):** chave `covenant-prod` configurada com `MAIL_FROM=Covenant <onboarding@resend.dev>` para envio de OTPs (remetente de onboarding entrega ao e-mail titular da conta Resend até a verificação de um domínio próprio).
  - [x] **Azure for Students (`brazilsouth`):** grupo de recursos legado removido; criados `rg-covenant-prod`, ACR `acrcovenantprod`, Environment `cae-covenant-prod` e Container App `covenant-api` (`covenant-api.icyplant-358bd793.brazilsouth.azurecontainerapps.io`, `minReplicas=1`, `S3_ENABLED=false`) com `/health/live` e `/health/ready` (`200 OK`).
  - [x] **Cloudflare Pages (`covenant-game`):** front-end Angular + `_worker.js` proxy (`API_ORIGIN=https://covenant-api.icyplant-358bd793.brazilsouth.azurecontainerapps.io`) + `_headers` + `_routes.json` publicados em `https://covenant-game.pages.dev`, com `/`, `/health/live` e `/health/ready` respondendo `200 OK` via same-origin.
  - [x] **Automação `deploy.yml` no GitHub Actions (`Digooow/covenant`):** Secrets (`AZURE_CREDENTIALS`, `DATABASE_URL_UNPOOLED`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) e Variables (`AZURE_ACR_NAME=acrcovenantprod`, `AZURE_CONTAINER_APP_NAME=covenant-api`, `AZURE_RESOURCE_GROUP=rg-covenant-prod`, `AZURE_API_FQDN=covenant-api.icyplant-358bd793.brazilsouth.azurecontainerapps.io`, `CF_PAGES_PROJECT=covenant-game`, `ENABLE_CLOUD_DEPLOY=true`) configurados e validados com deploy concluído em Azure + Cloudflare Pages.
  - [x] **SonarCloud (`Digooow_covenant` na org `digooow`, Free 50k privado) & Variables de `ci.yml`:** projeto privado vinculado com **Análise Automática ON**, GitHub App `SonarQubeCloud` ativo, `SONAR_TOKEN` cadastrado em GitHub Secrets e `.env` (`GITHUB_TOKEN` também no `.env` para `npm run audit:ci`), Quality Gate `OK` (`0` issues, `0.0%` duplicação; margem de ~`1.2k` LOC restantes dentro dos `50k` — `48.844k / 50k` contabilizados). As 5 *Repository Variables* opcionais de [`ci.yml`](../.github/workflows/ci.yml) com seus valores padrão recomendados em **Settings → Secrets and variables → Actions → Variables** (que também eliminam avisos `Context access might be invalid` na extensão GitHub Actions do editor) são: `SONAR_CI_SCAN=false`, `SONAR_ORGANIZATION=digooow`, `SONAR_PROJECT_KEY=Digooow_covenant`, `SONAR_HOST_URL=https://sonarcloud.io` (salvar como URL pura, sem link Markdown `[url](url)` — por precaução, `resolveHostUrl` em [`scripts/sonar-quality-gate.mjs`](../scripts/sonar-quality-gate.mjs) normaliza wrappers acidentais com aviso) e `ENABLE_CODEQL_UPLOAD=false`.
  - [x] **Google OAuth 2.0 PKCE (`covenant-api` + `.env`):** cliente Web criado e ativo no Google Cloud Console (`meu-jogo-agora-vai`, projeto `540881253180`) com URIs autorizadas `https://covenant-game.pages.dev/api/v1/auth/google/callback` e `http://127.0.0.1:4200/api/v1/auth/google/callback`, segredos `google-client-id` e `google-client-secret` gravados em `rg-covenant-prod` (`covenant-api`) e no `.env` local, e `/api/v1/auth/providers` respondendo `googleEnabled: true`.
  - [ ] **Pendência opcional de domínio customizado (Student Pack) & R2:** registrar domínio próprio, vincular no Cloudflare Pages/DNS, habilitar R2 no Dashboard se desejar `S3_ENABLED=true`, verificar domínio remetente no Resend para envio público de OTPs e atualizar `CORS_ORIGINS`, `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGIN` e `GOOGLE_REDIRECT_URI` na Azure.
  - Hardening entregue na **Onda 4 (Código + CI/CD)**: RBAC granular (`@Roles`/`@Scopes` + `RbacGuard` *deny-by-default*), `AccountThrottlerGuard`, `assertSafeOutboundUrl`, `AuditLog` append-only no PostgreSQL + `AuditTrailService`, redação DLP ampliada, SBOM CycloneDX e SAST CodeQL em `ci.yml`. Permanece pendente em Cloud/Ops e Fases futuras (`Ondas 2–5`): `WsAuthGuard`/WASM, WAF/DDoS Cloudflare na origem, cofre centralizado/KMS, DAST automatizado, proteção EDoS de faturamento, revisão de terceiros, alertas/playbooks IRP e Gate Pré-IA ([13 — Dossiê de Segurança e Blindagem](13-dossie-de-seguranca-e-blindagem.md) e [16 — Requisitos (`REQ-SEC-01..35`)](16-cookies-lgpd-e-requisitos.md)).
