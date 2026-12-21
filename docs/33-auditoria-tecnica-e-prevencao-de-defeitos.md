# 33 — Auditoria Técnica Sênior e Prevenção de Defeitos (2026-12-20)

> Auditoria técnica somente leitura realizada em `2026-12-20` sobre o commit `0568c5f`, complementada pelas correções cirúrgicas, skill preventiva, agente auditor e travas automáticas desta entrega.
> Complementa o [`docs/31-auditoria-do-projeto.md`](31-auditoria-do-projeto.md) (foco anterior em custos/infra) e alimenta os itens **`MEL-49` a `MEL-56`** em [`docs/00-fila-prioritaria-melhorias.md`](00-fila-prioritaria-melhorias.md). Reconciliação de métricas medidas e plano completo anti-defeitos IA em [`docs/34-plano-prevencao-defeitos-ia.md`](34-plano-prevencao-defeitos-ia.md).

---

## 1. Por Que o Código Foi Gerado Com Esses Defeitos (Causa Raiz Sistêmica)

A auditoria mostrou que os problemas não foram "azar" nem falta de linting básico (o repositório tem `0` `: any`, `0` `eslint-disable`, `0` `@ts-ignore`, `0` SQL `*Unsafe`, `0` marcadores de conflito e Actions pinadas por SHA). Os defeitos passaram **durante a própria geração do código** por **6 causas estruturais**:

1. **Otimização para passar nos gates errados (regex ≠ invariante semântica):**
   - O `audit-parity-checks.mjs` verificava a *presença* de strings (`scene.isDisposed`, `AdminMfaGuard`, `secure: true`), mas não a *ordem temporal* nem a *semântica* da operação.
   - Resultado: `promoteVerifiedSession` passou com `delKeys` **antes** de `setJsonEx`; `world-sync.gateway.ts` passou checando `connectionsByIp` **antes** do `await` e gravando o valor stale depois; `world-far-terrain.ring.ts` passou reiniciando `revision: 0` sem limpar `this.ready`.
2. **Testes com sobre-mocking e "testes que espelham o bug":**
   - `inventory.repository.spec.ts` mocka `$transaction` invocando o callback no mesmo objeto falso (nunca testa concorrência nem constraints SQL).
   - `world-mount-lifecycle.spec.ts` simula `Engine`/`Scene` com `as unknown as`.
   - `apps/api/src/modules/admin/admin-repository-queries.spec.ts` chegou a gravar `expect(...).toHaveBeenCalledWith({ skip: 0 })` com o comportamento atual como esperado em vez de questionar se `query.offset` deveria valer para `auditLog`.
   - Os E2E web rodam sobre `bff-e2e-fixture.ts` (mock BFF), não sobre NestJS + Postgres + Redis reais.
3. **Teto artificial do SonarCloud Free (`49.566 / 49.600`) + `max-lines: 300` rígido:**
   - Em vez de fatiar por fronteira real de domínio, PRs fatiaram código para caber no limite de linhas (`auth.service.ts` virou fachada de 15 delegações; 36 micro-arquivos ≤ 35 linhas no back/shared/mcp e 36 no front).
   - Quando um fluxo (`claim` → `lease` → `timeout` → `release` ou `follow` → `dispatch` → `applyReady`) fica espalhado em vários arquivos pequenos, o contexto de revisão perde a visão ponta a ponta e bugs de invariante passam despercebidos.
4. **Shims de teste em produção (`typeof ... === 'function'`):**
   - Em vez de alinhar mocks/stubs ao contrato real das interfaces, código de produção ganhou guardas como `if (typeof this.redis.incrementCounterWithTtl !== 'function') return 0` (`base-idempotent-kafka.consumer.ts`) e `if (typeof this.redis.removeSetMembers === 'function')` (`session.service.ts`).
   - Esses shims silenciosamente desligam travas de segurança quando o método falta ou o Redis falha.
5. **Ausência de revisão adversarial antes do commit/PR:**
   - Cada entrega incremental (`MEL-46`, `MEL-41`, otimizações de CI) era revisada focando apenas no happy path do escopo tocado e em deixar `lint`/`Sonar`/`build` verdes.
   - Não existia um agente auditor dedicado nem uma skill cobrindo **invariantes temporais** (TOCTOU, `sessionEpoch`, revisão monotônica, fallback fail-closed, ownership de `dispose()`).
6. **Expansão de documentação e scripts de paridade sem reconciliação:**
   - Os scripts de paridade chegaram a 28 arquivos (51% dos bytes não-pycache de `scripts/`), reimplementando regras Sonar/CodeQL/Gitleaks por regex (com drift `DEFAULT_MIN_TOKENS = '95'` vs `100`), enquanto `docs/14`, `docs/19` e `docs/31` acumularam contradições com o código real.

**Conclusão prática:** Para não haver retrabalho, toda correção desta auditoria deve vir acompanhada de (1) trava automática que reprova a regressão no CI, (2) teste que **prova a invariante** (concorrência real, falha injetada, evicção/reentrada, troca de conta), e (3) revisão pelo novo agente `auditor-de-blindagem` usando a nova skill `covenant-invariantes-de-producao`.

---

## 2. Boletim Técnico Baseline (Commit `0568c5f`)

| Critério | Nota (0–10) | Resumo Técnico |
| :--- | :---: | :--- |
| Arquitetura e Organização | **6,5** | Boa separação base (`0` ciclos runtime, controllers puros), mas fragmentação artificial por LOC, acoplamento cruzado em LGPD/auth e estado em memória multi-réplica. |
| Qualidade e Legibilidade | **6,0** | `0` `any`/`eslint-disable`/`TODO`/conflitos, mas `334` `as unknown as` (`17` prod), drift Prettier, `docs/` contraditórios e teto Sonar em `49.566 / 49.600`. |
| Estabilidade (Bugs e Leaks) | **5,0** | Corridas em inventário/Devkit/sessão/WS/Kafka, revisão reciclada no horizonte, race refresh vs logout, vazamentos Babylon/workers e alocações por quadro. |
| Limpeza (Código Morto e Deps) | **6,5** | `0` arquivos `.ts` órfãos e `0` deps mortas, mas 38 MP3s (~150 MB) sem LFS, 6 `.pyc` untracked, 45/211 tokens `--game-*` sem uso e `MEL-21` superado por `MEL-43`. |
| Segurança e Configuração | **6,5** | Actions pinadas por SHA e bom baseline Docker/CSP, mas prefix-match no proxy Cloudflare, deploy multi-commit falho, `curl \| bash` no runner e `COOKIE_SECURE` inconsistente. |
| Testes e Confiabilidade | **5,5** | Boa quantidade de specs, porém E2E web sobre BFF mockado, sobre-mocking e lacunas críticas (`Inventory`, `Combat`, `MFA`, `devkit-agent`, `chibi-character.controller.ts`, MCP). |
| **Nota Geral** | **6,0** | Base sólida, porém com defeitos reais de produção e risco operacional imediato no CI/deploy. |

---

## 3. Catálogo Completo de Melhorias e Status (`MEL-49` a `MEL-56`)

Legenda: **✅ Corrigido nesta entrega** · **📋 Pendente** · **❓ Decisão do responsável**.

### `MEL-49` (`P0`) — CI/CD, Teto SonarCloud & Deploy Confiável

| Item | Evidência | Problema | Correção / Próximo Passo | Status |
| :--- | :--- | :--- | :--- | :---: |
| Deploy multi-commit pulado | `scripts/ci-changed-areas.mjs:143-147` | `workflow_run` lia só `/commits/${head_sha}`; pushes multi-commit ou runs cancelados pulavam deploy de `api` ou `web`. | Comparar desde o último run `success` de `deploy.yml` em `main` via `/compare/${base}...${head}` com fallback fail-closed (`api: true, web: true`). Trava em `scripts/invariants-parity-checks.mjs`. | ✅ |
| Teto SonarCloud Free (`49.472 / 49.600` após merge `origin/main` e extração `.data.json`; `128` linhas de folga) | `scripts/sonar-loc-budget.mjs:13` | Merge `7d6f8f2` levou a `49.731`; extrações puramente estáticas para `.data.json` (`quality.store`, `seo-meta`, `world-grass-geometry`, `world-grass-variety`, `world-biome-ecology`, `chibi-locomotion` e `world-flower-species`) restauraram `128` linhas de folga. | Manter folga sustentável (consolidar micro-fachadas, remover `MEL-21` após `MEL-43`, ou decidir plano/visibilidade). | 📋 (parcial) |
| `deploy.yml` instalações fora do lockfile e gate pulado | `.github/workflows/deploy.yml:137-155,203` | Instala `prisma@6.19.3` e `containerapp` dinamicamente; `/health/ready` agora falha fechado sem `AZURE_API_FQDN` (✅). | Avaliar pin/checksum de CLI/extensão e revisar `--branch=main`. | 📋 (parcial) |
| Script do runner WSL com `curl \| bash` | `scripts/runner-local/instalar-runner-wsl.sh` | Substituído `curl \| bash` direto por `mktemp` + `trap`, download HTTPS TLS 1.2 e verificação SHA-256 oficial da asset `actions-runner` via GitHub Release API. | Revisar opcionalmente assinatura GPG de NodeSource/Azure APT. | ✅ |
| Runner self-hosted em PRs externos | `.github/workflows/ci.yml`, `.github/workflows/docs-gate.yml` | Guarda `github.event_name != 'pull_request' \|\| github.event.pull_request.head.repo.full_name == github.repository` aplicada em `changes`, `sast`, `sonarqube` e `docs-gate`. | Manter regra ao criar novos jobs/workflows. | ✅ |
| Expressões `${{ ... }}` em `run:` e `security-events: write` | `.github/workflows/ci.yml`, `.github/workflows/docs-gate.yml` | `${{ github.workspace }}`, `SONAR_SHA`, `SONAR_PR` e `SONAR_CI_SCAN` movidos para `env:`; `ci-parity-checks.mjs` passou a importar AST de forma lazy (`--skip-ts-invariants` exclusivo do `docs-gate.yml`). | Revisar permissão `security-events` conforme uso do CodeQL upload. | ✅ (parcial) |
| Build redundante + `audit:docker` silencioso offline | `.github/workflows/ci.yml:137`, `scripts/verify-docker-build.mjs:26-38` | `ci.yml` agora executa apenas `build:api` e `build:web` (✅). `audit:docker` ainda retorna exit `0` sem daemon local. | Documentar/exigir `--require-docker` no gate pré-release. | ✅ (parcial) |
| Imagens Docker sem `@sha256:`, `docs/` na API e Compose sem limites | `infra/docker/api.Dockerfile:3,6,82-85`, `infra/docker/docker-compose.yml` | `docker-compose.yml` recebeu `security_opt: no-new-privileges:true`, `mem_limit`/`cpus` e `read_only: true` + `tmpfs: [/tmp]` na `api` (✅). Restam digests `@sha256:`, `docs/` condicional na API, healthchecks de `redpanda-console`/`promtail`/`datadog-agent` e URL-encode automático de `POSTGRES_PASSWORD`. | Pinar digests `@sha256:` a partir do registry, separar stage `docs` quando Devkit desligado e revisar healthchecks com containers ativos. | 📋 (parcial) |

### `MEL-50` (`P0`) — Segurança de Borda, Sessão, Auth & TOCTOU

| Item | Evidência | Problema | Correção / Próximo Passo | Status |
| :--- | :--- | :--- | :--- | :---: |
| Bypass de origem por prefix-match no proxy Cloudflare | `apps/web/cloudflare/api-proxy.ts:108` (`:18`, `:153-159`) | `location?.startsWith(upstreamBase.origin)` aceitava `https://api.example.com.evil.com/...`; WebSocket fetch sem timeout e erro mudo. | Validar `new URL(location, upstreamBase).origin === upstreamBase.origin`, adicionar `AbortSignal.timeout` e log sanitizado no proxy WS. Trava em `scripts/invariants-parity-checks.mjs`. *(Avaliar bloquear `http:` fora de localhost.)* | ✅ |
| Race `executeRefresh` vs `logout` no `AuthStore` | `apps/web/src/app/core/stores/auth.store.ts:282-291` | Refresh em voo após `logout()` chamava `applySessionAndBroadcast` e reautenticava as abas. | Capturar `sessionEpoch` antes do `await` e descartar resposta obsoleta. Trava em `scripts/invariants-parity-checks.mjs`. | ✅ |
| Vazamento cross-account em stores Angular | `account-scope.util.ts`, `security-iam.store.ts`, `character-studio.store.ts`, `devkit-agent.store.ts`, `active-character.store.ts` | Respostas em voo após `resetAccountState()` podem gravar segredos/threads da conta anterior; `localStorage` mantinha ID antigo. | Helper `createAccountEpoch()` + cancelamento de `Subscription` nos 4 stores e limpeza de `ACTIVE_CHARACTER_STORAGE_KEY` em lista vazia. | ✅ |
| Promoção de sessão MFA não atômica | `apps/api/src/modules/auth/session.service.ts:185-220` | Deleta chave/set antigo **antes** de criar a nova sessão `AUTHENTICATED`. | `PROMOTE_SESSION_LUA_SCRIPT` atômico via `SessionRepository.promoteSession` obrigatório + guarda AST em `invariants-parity-checks.mjs` + teste `Promise.all` em `auth-ports-lsp.spec.ts`. | ✅ |
| TOCTOU em login/OTP/MFA + lockout por `ip:email` | `credentials-auth.service.ts`, `otp.service.ts`, `mfa-lockout.util.ts`, `mfa-totp.service.ts` | Fallbacks não atômicos e shims removidos; dupla chave atômica em login; **pré-incremento atômico antes da comparação** em `OtpService.verifyAndConsumeOtp` e `reserveMfaAttempt` (`confirmEnable`, `verifyChallengeAndPromote`, `disableTotp`) + guardas AST em `invariants-domain-checks.mjs` e testes concorrentes. | Manter cobertura Testcontainers na Fase 2. | ✅ |
| `COOKIE_SECURE`, `process.env` fora do schema e criptografia | `session-cookies.util.ts`, `crypto.service.ts`, `env-refinements.util.ts`, `env.schema.ts`, `csrf-origin.guard.ts`, `world.gateway.ts`, `devkit-rag.service.ts`, `system.controller.ts`, `prisma.service.ts` | `crypto.service.ts` valida `iv.length === 12`, `tag.length === 16` e `authTagLength: 16` (✅); `CORS_ORIGINS` validado por `URL` e normalizado via `env-refinements.util.ts` em `CsrfOriginGuard` e `WorldGateway` (✅); `COVENANT_PHASE`/`PRISMA_QUERY_TELEMETRY` em `env.schema.ts` e `process.env` removido de `DevkitRagService`/`SystemController` (✅); guarda AST `findCryptoEnvelopeValidationViolations` (✅). | Pendentes: `PrismaService` via `ConfigService` e decisão `COOKIE_SECURE` vs literal `secure: true` do gate `MEL-16`. | ✅ (parcial) |
| Passkey `counter` e `P2002` enganoso no Google OAuth | `passkey.repository.ts`, `passkey.service.ts`, `account-oauth.repository.ts`, `google-account-linker.service.ts` | Sobrescrita cega de `counter` sem guarda monotônica; qualquer `P2002` no login Google virava retry de username. | `updateMany` monotônico (`counter < newCounter` ou `0 -> 0` para passkeys sincronizadas) e `classifyUniqueViolation(error.meta?.target)`. Trava AST em `invariants-parity-checks.mjs`. | ✅ |

### `MEL-51` (`P0`) — Concorrência: WebSocket, Kafka, Devkit e Inventário

| Item | Evidência | Problema | Correção / Próximo Passo | Status |
| :--- | :--- | :--- | :--- | :---: |
| TOCTOU e overwrite stale em `WorldSyncGateway.handleConnection` | `apps/api/src/modules/world/world-sync.gateway.ts:109-135` | Checava `connectionsByIp` antes dos `await` e depois gravava `ipCount + 1` com valor antigo, furando o limite e corrompendo contagem. | Reservar slot síncrono (`reserveConnectionSlot`) antes de `authenticateHandshake`/`client.join` e liberar em `return`/`catch` se falhar. | ✅ |
| Presença multi-réplica em `WorldSyncService` | `apps/api/src/modules/world/world-sync.service.ts:43,200`, `admin.service.ts:61,160`, `session-management.service.ts:32-48`, `redis-throttler.storage.ts:19,111-115` | `hasAnotherConnectionOnMap` olha só memória local; cache admin, limites WS e timers de expurgo são por réplica. | Rastrear abas ativas por `(accountId, mapId)` no Redis quando `WS_REDIS_ADAPTER=true`, usar lock de liderança para expurgo e alinhar limites globais no Redis. | 📋 |
| Loop infinito Kafka em falha de Redis | `apps/api/src/modules/events/base-idempotent-kafka.consumer.ts` | `countFailedAttempt` retorna `0` em erro do Redis, impedindo poison pill de ir à DLQ com `autoCommit: true`. | Contador de fallback limitado em memória (`MAX_LOCAL_ATTEMPT_ENTRIES = 1_000`), logs `KAFKA_RETRY_COUNTER_FALLBACK` / `KAFKA_LOCK_RELEASE_FAILED`, limpeza na recuperação e guarda AST em `invariants-parity-checks.mjs`. | ✅ |
| Lock `'__in_flight__'` no Devkit Agent | `devkit-turn-claim.util.ts`, `devkit-thread.repository.ts`, `schema.prisma` (`20261220200000_add_devkit_thread_claim`) | Lease `90s` < timeouts (`120s`+`120s`); `updateThreadState` sem fence; `settleDailyBudget` mudo. | Colunas `claimToken` UUID + `claimExpiresAt` (`300s`), fence em `updateThreadState`/`releaseThreadClaim` e log `DEVKIT_BUDGET_SETTLE_FAILED`. Trava AST em `invariants-parity-checks.mjs`. | ✅ |
| Fallback silencioso MCP `stdio → in-memory` + HITL inconsistente | `mcp-devkit-bridge.service.ts`, `mcp-session.factory.ts`, `register-devkit-prompts.ts` | Sem `dist/index.js`, caía silenciosamente para `in-memory` reportando `'stdio'`; `promptDescriptors` vazio em `stdio`; divergência HITL em `generate_procedural_texture`. | Fail-closed em produção (`MCP_STDIO_ENTRY_MISSING`), warning + `activeMode` real fora de prod, `listDevkitPromptMetadata()` no `stdio` e `isSensitiveDevkitToolCall` unificado em `DEVKIT_SENSITIVE_MCP_TOOLS`. | ✅ |
| Corrida de `inventoryVersion` no `MEL-46` | `inventory.repository.ts`, `inventory.service.ts` | Duas primeiras leituras `GET` concorrentes devolviam `version = 0` para o perdedor. | `grantStarterKitOnce` relê `inventoryVersion` real dentro da `$transaction` (`{ granted, version }`). Trava AST + teste `Promise.all`. | ✅ |

### `MEL-52` (`P1`) — Estabilidade 3D (Babylon.js 9), Workers e Realtime Front-end

| Item | Evidência | Problema | Correção / Próximo Passo | Status |
| :--- | :--- | :--- | :--- | :---: |
| Colisão de revisão em tiles de horizonte | `apps/web/src/app/features/world-sandbox/services/world-far-terrain.ring.ts:92-165` | Evicção não limpava `this.ready`; ao voltar, `revision` reiniciava em `0→1` e aceitava geometria velha ou `null`. | Contador monotônico global `nextRevision` no anel. Trava em `scripts/invariants-parity-checks.mjs` e teste de regressão em `world-far-terrain.ring.spec.ts`. | ✅ |
| Leaks Babylon em falha de montagem/merge/parte | `character-avatar.assembler.ts:150-154`, `world-nature-kit.view.ts:136-145`, `world-sandbox.renderer.ts:229-236`, `character-hologram-babylon.renderer.ts:224-261`, `world-plaza.view.ts:65-68`, `world-terrain-texture-array.ts:115-130` | `PBRMaterial` clonado sem `dispose()` quando `attachPart` falha; `ShaderMaterial` vazado em `MergeMeshes === null`; `engine`/`scene` sem `try/catch`; falta `removeShadow` na praça; `AbortController` só dispara no `scene.dispose()`. | Descartar materiais nos caminhos de falha, envolver `new Engine`/`new Scene` em `try/catch`, chamar `removeShadow` no `releaseChunk` e abortar fetches no `dispose()` da textura. | 📋 |
| `WorldGenPool`: `recentWork` sem teto e cascata de crash | `apps/web/src/app/features/world-sandbox/services/world-gen.pool.ts:247,258-275` | `recentWork` cresce sem limite com `PerfHUD` fechado; job que crasha worker é re-enfileirado sem `maxRetries` podendo matar os 4 workers; `openMask` enviado sem transferable. | Usar ring buffer/poda no `push`, limitar `maxRetries` por job e passar buffers transferables no request. | 📋 |
| `WorldSyncStore` e `WorldTickerStore` | `world-sync.store.ts:144-152,178-183,205-210,245-251`, `world-ticker.store.ts:43-79` | `Date.now() - serverTimeMs` mede clock skew (não RTT); falta filtro `mapId`; `UNAUTHENTICATED` nunca chama `disconnect()`; `WorldTickerStore` sem `catch`/`connect_error` e conecta sem sessão. | Medir RTT via ping/ack do cliente, filtrar `mapId`, desconectar em `UNAUTHENTICATED`, tratar erro no dynamic import e conectar ticker só autenticado/quando visível. | 📋 |
| Bugs menores de ciclo/estado Angular | `world-sandbox-page.component.ts:133-135,181`, `world-session.store.ts:85-88`, `character-avatar-preview.component.ts:77-107,177-180`, `scenario.store.ts:50-56,207-210`, `audio-engine.service.ts:85-101`, `game-audio-director.store.ts:105-107,167,257`, `audio.store.ts:125-184` | `effect()` antes do mount perde config; logout só destrói handle parked; `onContextLost` sem guarda `disposed`; `#hash` não removido; `OscillatorNode` sem `onended`; `syncTrack` duplicado; `musicEndBehavior` duplicado no `AudioStore`. | Reaplicar estado pós-mount, destruir sessão ativa no logout, guardar `disposed`, desconectar nós WebAudio e unificar fonte de verdade do modo de reprodução. | 📋 |

### `MEL-53` (`P1`) — Performance de Renderização, Probes e Escalabilidade SQL/Redis

- **Hot-loop Babylon.js:** remover alocações por frame em `world-frame-step.ts:79-84`, `world-sync.store.ts:87-96`, `remote-avatar-interpolation.ts:82-99`, `remote-avatars.view.ts:65`, `chibi-character.controller.ts:111-156`, `chibi-follow-camera.ts:122-125`, `chibi-stamina.model.ts:36-63` e `world-free-flight.store.ts:33-38` (chamado 2×/frame); atualizar `fogColor`/`fogDensity` só quando mudar (`world-foliage.material.ts`, `world-grass.material.ts`); eliminar `shift()` `O(n)` em `world-chunk-assembly.ts:245`; pausar loop de 60 FPS parado em `stage-orbit.util.ts:215-235`; trocar mutação privada `_boundingInfo` (`world-terrain-surface.mesh.ts:32`) por API pública; consolidar listeners de resize duplicados.
- **Resiliência de probes e S3:** cancelar queries/pings em timeout de `infra-probes.service.ts:156,170` (em vez de `Promise.race` nu), validar ownership/status/revisão **antes** do upload S3 em `books.service.ts:119-133` e só chamar `CreateBucketCommand` em `404`/`NoSuchBucket` (`s3-object-storage.adapter.ts:48-50`).
- **Redis e SQL:** remover truncamento silencioso `MAX_SCAN_ITERATIONS = 15` e usar pipeline em `ttl` (`redis-admin.util.ts`); adicionar índice trigram para busca de `Account.username` (`admin.repository.ts:145`); trocar paginação recursiva `O(n²)` por loop iterativo (`account.repository.ts:198-213`, `account-export-pages.ts:38-51`); parar de rodar `fs.readFileSync` e upserts paralelos de RAG no boot (`devkit-rag.service.ts:189`, `devkit-rag.repository.ts:47-49`).

### `MEL-54` (`P1`) — Painel Admin, Schema Prisma & Dados LGPD

- **✅ Concluído (2026-12-21):** `CharacterSkill` e `InventoryItem` incluídos em `admin.repository.ts:countSchemaTables()` (`14` modelos, `admin-repository-queries.spec.ts` atualizado); migration `20261221000000_mel54_schema_constraints_and_indexes` adiciona `CHECK` constraints (`quantity > 0`, `quality` `1..100`, `durability >= 0` ou `NULL`, `slotIndex >= 0` ou `NULL`) e `UNIQUE(characterId, equippedSlot)` em `InventoryItem`, cria `@@index([status, nextRetryAt, processedAt, createdAt])` em `OutboxEvent` e remove o índice redundante `@@index([sourcePath])` em `DevkitKnowledgeChunk`. `RefreshToken(revokedAt)` foi **mantido** porque `auth-token.repository.ts:158` filtra por `revokedAt: { lt: cutoff }` na purga.
- **📋 Pendentes:** decidir contrato de paginação de `auditLogs` (`admin.repository.ts:185`, `docs/34 §5.3`); avaliar estimativa `pg_class.reltuples`; mover setup de tabelas `PostgresSaver` para fluxo explícito de migração/documentação; revisar completude da exportação LGPD (`inventoryItems`, `skills`, `attributes`, corpo dos livros e mensagens do Devkit), redigir `report.name` em `telemetry-ingestion.service.ts:66`, remover ou persistir `ClientErrorReportSchema.stack` e evitar payload plaintext na DLQ (`outbox-relay.service.ts:181`).

### `MEL-55` (`P1`) — Testes de Invariantes, E2E Real & Fim do Sobre-Mocking

- **✅ Concluído (2026-12-21):** [`apps/api/test/invariants.integration-spec.ts`](../apps/api/test/invariants.integration-spec.ts) (`6/6` testes reais via Testcontainers/CI Postgres + Redis + Redpanda) valida corrida `grantStarterKitOnce`, as 4 `CHECK` + `UNIQUE(characterId, equippedSlot)` em `InventoryItem`, promoção MFA atômica via Lua real, fencing `claimToken`/`claimExpiresAt` em `DevkitThreadRepository`, poison pill → DLQ com Redis real e contagem das `14` tabelas em `AdminRepository`; `NullEngine` real em `world-mount-lifecycle.spec.ts` e `character-kit.spec.ts`; specs unitários diretos adicionados para os 5 clientes HTTP (`character`, `admin`, `book`, `combat`, `devkit-agent`), `character-skills.repository.spec.ts`, `email-transports.spec.ts` (`ResendEmailTransport`/`SmtpEmailTransport`), `client-telemetry.controller.spec.ts` e `mcp-edge-cases.spec.ts` (`path-sandbox`, `glb-inspector`, `texture-toolkit`, `workspace-runner`).
- **📋 Pendentes:** E2E web contra BFF real, novos E2E reais para `InventoryModule`, `MFA`/TOTP/Passkey, `/admin`, `/biblioteca`, voo livre `ADMIN` vs `PLAYER` (`MEL-34`) e troca de tier/context loss WebGL; specs diretos restantes (`chibi-character.controller.ts`, `character-hologram-babylon.renderer.ts` e arquivos sem spec em `devkit-agent`) e enxugamento do sobre-mocking remanescente em `auth.service.spec.ts`.

### `MEL-56` (`P2`) — Higiene de Código, Assets, Scripts e Documentação

- **Código e exports mortos:** removidos `ObjectStoragePort.ensureBucketsExist`, `CharacterOutfitColor`, `PORTABLE_CRAFT_STATIONS`, `itemHasTag`, `QUALITY_BAND_LABELS` e os `6` `.pyc` locais em `scripts/blender/__pycache__/` (`docs/34`). Pendentes: `ClientErrorReportSchema.stack` (se não for salvo), exports com uso interno residual e `45` tokens `--game-*` não referenciados em `apps/web/src/styles/_tokens.scss`.
- **Shims, Prettier e scripts:** **todos os `11` shims `typeof ... === 'function'` de `apps/api/src/` foram eliminados** e bloqueados via AST (`findBackendFunctionShimViolations`); `DEFAULT_MIN_TOKENS` unificado para `'100'` (`sonar-quality-gate.mjs` = `sonar-cpd-parity.mjs`). Pendente: declarar `prettier` em versão única na raiz (`3.10.1` instalado vs `^3.4.2` API / `^3.8.1` web) e consolidar micro-fachadas criadas só pelo `max-lines: 300`.
- **Rotas e assets:** planejar remoção de `/combate/arena` (`MEL-21`) ao concluir `MEL-43` e das rotas placeholder `/mundo` e `/combate`; decidir `REP-1`/`REP-2` (38 MP3s ~150 MB → Opus/OGG e/ou Git LFS). **`REP-3` entregue** via `scripts/sync-skills.mjs` (`skills:sync` / `skills:check`, +17 arquivos em `.gemini/skills/`).
- **Documentação:** `docs/19:273` (`/api/v1/admin/telemetry`), `docs/31` (`REP-3` / `QG-1`) e `README.md` reconciliados (`docs/34`). Pendente: mover histórico antigo de `docs/14` para arquivo anual.

---

## 4. Sistema Anti-Retrabalho Entregue Nesta Rodada

| Artefato | Caminho | Função |
| :--- | :--- | :--- |
| **Skill Preventiva** | [`.agents/skills/covenant-invariantes-de-producao/SKILL.md`](../.agents/skills/covenant-invariantes-de-producao/SKILL.md) (sincronizada em `.claude/` e `.gemini/`) | Checklist obrigatório antes de escrever código cobrindo concorrência/CAS/Lua, `sessionEpoch`, lifecycle Babylon/Workers, fail-closed, borda HTTP/WS/CI e anti-mock-mirroring. |
| **Agente Auditor** | [`.claude/agents/auditor-de-blindagem.md`](../.claude/agents/auditor-de-blindagem.md) | Revisão adversarial pré-commit/PR focada nas 6 classes de defeito acima, com veredito `BLOQUEAR`/`APROVAR` baseado em `arquivo:linha`. |
| **Guardrails Automáticos** | [`scripts/invariants-parity-checks.mjs`](../scripts/invariants-parity-checks.mjs) acoplado a [`scripts/ci-parity-checks.mjs`](../scripts/ci-parity-checks.mjs) | Bloqueia regressões dos bugs corrigidos: prefix-match em `api-proxy.ts`, WS sem timeout, `executeRefresh` sem `sessionEpoch`, `FarTerrainRing` sem contador monotônico e `workflow_run` lendo só 1 commit. |
| **Testes de Regressão** | [`scripts/quality-gate.spec.mjs`](../scripts/quality-gate.spec.mjs), [`scripts/ci-changed-areas.spec.mjs`](../scripts/ci-changed-areas.spec.mjs), `api-proxy-websocket.spec.ts`, `auth-iam.spec.ts`, `world-far-terrain.ring.spec.ts`, `world-sync.gateway.spec.ts` | Provam que cada bug acima falha imediatamente se for reintroduzido. |
