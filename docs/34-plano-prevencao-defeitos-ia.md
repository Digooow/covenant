# 34 — Auditoria de Qualidade, Correções e Plano de Prevenção de Defeitos em Código Gerado por IA

> Complementa [`docs/33-auditoria-tecnica-e-prevencao-de-defeitos.md`](33-auditoria-tecnica-e-prevencao-de-defeitos.md) (`MEL-49` a `MEL-56`).
> Todos os números abaixo foram **medidos diretamente no repositório** na branch `fix/sonar-loc-and-deploy` em `2026-12-20` (após `1ba5294`).

---

## 1. Reconciliação das Métricas Reais (Auditoria Verificada)

| Métrica | Citado em `docs/33` | Medido no repo (antes das correções) | Observação |
| :--- | :--- | :--- | :--- |
| Modelos / enums Prisma | `14/6` (em `docs/14`) vs `12/5/3` citado como drift | **`14` modelos, `6` enums** | `admin.repository.ts:countSchemaTables()` conta `12` tabelas (omite `CharacterSkill` e `InventoryItem`). |
| Scripts de paridade / Sonar / invariantes | `28` arquivos, `51%` bytes | **`23` arquivos (`168.315` / `586.373` bytes = `28,7%`)** | Incluindo `quality-gate*.spec.mjs` e `ui-quality-gate.mjs` o percentual sobe para ~`47%`. |
| Shims `typeof ... === 'function'` (backend prod) | Exemplo `countFailedAttempt` e `removeSetMembers` | **`11` ocorrências em `7` arquivos** (`apps/api/src/`) | Checagens de feature-detection de browser em `apps/web` são legítimas e separadas. |
| Micro-arquivos `≤ 35` LOC (prod TS) | `36` back/shared/mcp + `36` front | **`83` total** (`36` api, `4` shared, `2` mcp, `41` web) | Efeito direto do `max-lines: 300` combinado com o teto Sonar Free. |
| Drift entre árvores de skills | `REP-3` | `.agents`=`22`, `.claude`=`22` (idênticas), **`.gemini`=`8` (`17` arquivos ausentes)** | Corrigido via `scripts/sync-skills.mjs` (`skills:sync` / `skills:check`). |
| Versão `prettier` | `3.4.2` API vs `3.8.1` Web | `package.json` raiz sem `prettier`; instalado **`3.10.1`** em `node_modules` | API declara `^3.4.2` e Web declara `^3.8.1`. |
| `DEFAULT_MIN_TOKENS` (CPD) | `95` vs `100` | **`'95'`** (`sonar-quality-gate.mjs:15`) vs **`100`** (`sonar-cpd-parity.mjs:6`) | Unificado para `'100'`. |
| `scripts/blender/__pycache__/*.pyc` | `6` `.pyc` untracked | **`6` `.pyc` ignorados pelo `.gitignore` (`!!`)** | Removidos do disco local. |
| Orçamento SonarCloud Free | `49.598 / 49.600` | **`49.598 / 49.600` (`ts=49591 mts=7`)** | Apenas `2` linhas de folga antes desta rodada. |

---

## 2. Soluções Implementadas Nesta Rodada (por Causa Raiz)

| Causa Raiz | Solução Aplicada | Arquivo(s) Principal(is) | Trava Automática / Teste |
| :--- | :--- | :--- | :--- |
| **1. Regex ≠ invariante semântica** | Reescrita de [`scripts/invariants-parity-checks.mjs`](../scripts/invariants-parity-checks.mjs) usando a **AST do compilador TypeScript** (`ts.createSourceFile`): valida ordem temporal (`reserveConnectionSlot` antes do 1º `AwaitExpression`, `sessionEpoch` lido antes e checado após `await`, `delKeys` proibido antes de `setJsonEx`, proibição de `return 0` em `countFailedAttempt`, `new URL(location, upstreamBase)` e `AbortSignal.timeout`). | `scripts/invariants-parity-checks.mjs`, `scripts/invariants-parity-checks.spec.mjs` | `audit:secrets` (rodado em `verify:commit`, `verify:push`, `npm test` e `ci.yml`) + `test:quality-gates`. |
| **1b. Promoção MFA não atômica (`DEL → SET`)** | Novo script Lua **`PROMOTE_SESSION_LUA_SCRIPT`** (valida `accountId` + `state === 'MFA_PENDING'`, grava nova chave, atualiza set, apaga chave/membro antigo **atomicamente**) via `SessionRepository.promoteSession` obrigatório. | `redis-lua.scripts.ts`, `redis.service.ts`, `auth-storage.ports.ts`, `session.service.ts` | `findSessionPromotionViolations` (AST) + corrida `Promise.all` em `auth-ports-lsp.spec.ts` + `redis.service.spec.ts`. |
| **1c. Loop infinito Kafka em falha de Redis** | Contador local limitado (`MAX_LOCAL_ATTEMPT_ENTRIES = 1_000`, FIFO/LRU simples) com log estruturado `KAFKA_RETRY_COUNTER_FALLBACK` + limpeza em recuperação/`processed`/`dlq` + log `KAFKA_LOCK_RELEASE_FAILED`. | `base-idempotent-kafka.consumer.ts` | `findKafkaRetryFallbackViolations` (AST) + teste de falha contínua do Redis em `base-idempotent-kafka.consumer.spec.ts`. |
| **1d. Lockout de login contornável por rotação de IP** | Dupla chave atômica em Lua: `login_fail:${ip:email}` (limite `5`) **e** `login_fail_email:${email}` (limite `10`). | `credentials-auth.service.ts` | Teste de rotação de IP em `credentials-auth.service.spec.ts`. |
| **2. Sobre-mocking & testes fora do contrato** | Todos os stubs de teste em auth/events/S3 foram alinhados aos contratos obrigatórios reais (sem métodos de segurança ausentes) e ganharam testes de **invariante** (corrida `Promise.all`, falha de Redis, rotação de IP). | `auth.service.spec.ts`, `mfa-totp.service.spec.ts`, `auth-ports-lsp.spec.ts`, `session-revocation.spec.ts`, `passkey-mfa-binding.spec.ts`, `credentials-auth.service.spec.ts`, `mfa-lockout.util.spec.ts`, `base-idempotent-kafka.consumer.spec.ts`, `email-notifications.consumer.spec.ts`, `events-chaos.spec.ts`, `redis.service.spec.ts`, `s3-and-probes.spec.ts` | `test:unit:api`. |
| **3. Teto SonarCloud Free + código morto** | Remoção de `ensureBucketsExist` (morto fora de spec), do cast `as unknown as { book?: ... }` em `account.repository.ts` e dos `11` shims/fallbacks não atômicos — reduzindo LOC em produção sem excluir lógica do Sonar (`49.598` → **`49.592 / 49.600`**, `8` linhas de folga). | `object-storage.port.ts`, `s3-object-storage.adapter.ts`, `account.repository.ts`, `account-gdpr.service.ts`, `devkit-rag.repository.ts`, `otp.service.ts`, `mfa-lockout.util.ts` | `audit:sonar:loc` (folga restaurada). |
| **4. Shims `typeof ... === 'function'` em produção** | **`0` ocorrências restantes** em `apps/api/src/` (fora specs/testing). `SessionRepository.removeSetMembers`, `SessionRepository.promoteSession`, `OtpStore.getString` e `OtpStore.incrementCounterWithTtl` tornados obrigatórios; fallbacks não atômicos (`setStringEx`, `record.attempts`) removidos. | `auth-storage.ports.ts` + 7 serviços/repositórios | `findBackendFunctionShimViolations` (AST) bloqueia qualquer novo shim em `apps/api/src/` automaticamente. |
| **5. Ausência de revisão adversarial** | Protocolo integrado: `covenant-invariantes-de-producao` + agente `auditor-de-blindagem` agora espelhados nas 3 pastas (`.agents/`, `.claude/`, `.gemini/`). | `.agents/skills/`, `.claude/agents/auditor-de-blindagem.md` | Checklist §4 abaixo. |
| **6. Drift entre scripts, skills e docs** | `DEFAULT_MIN_TOKENS` unificado (`'100'`), novo `scripts/sync-skills.mjs` (`skills:sync` / `skills:check`) sincronizando `.gemini/skills/` (+17 arquivos), `.pyc` locais removidos, `docs/19` (`/api/v1/admin/telemetry`), `docs/31` (`REP-3` / `QG-1`), `docs/33` e `README.md` reconciliados. | `sonar-quality-gate.mjs`, `sync-skills.mjs`, `package.json`, `docs/19`, `docs/31`, `docs/33`, `README.md` | `npm run skills:check` + `test:quality-gates`. |

---

## 3. Arquitetura de 5 Camadas Para Evitar Defeitos em Novo Código Gerado por IA

Para que **nenhuma** feature futura reintroduza bugs de concorrência, epoch, leaks, shims ou mock-mirroring, todo fluxo de desenvolvimento com IA deve passar pelas 5 camadas abaixo:

1. **Camada 1 — Contrato & Invariantes Antes do Código (Spec Executável):**
   - Antes de abrir `apps/` ou `packages/`, declarar em 3–6 linhas: **(a)** estado/dono e chave de isolamento (`accountId`, `sessionEpoch`, `claimToken`), **(b)** ordem temporal obrigatória (`reserve → await → verify-epoch/fence → commit/rollback`), **(c)** política de falha (**fail-closed** por padrão; fallback sempre limitado e logado), **(d)** orçamento de LOC (`npm run audit:sonar:loc`).
   - Proibir explicitamente criação de **micro-fachadas** (`<= 35` LOC) ou métodos opcionais (`method?()`) em portas de segurança.
2. **Camada 2 — Regras Estruturais na Geração (Fronteiras Reais de Domínio):**
   - Fatiar por **responsabilidade de negócio** (ex.: `session-lifecycle`, `auth-credentials`), nunca para bater limite artificial de linhas. Fluxos `claim → lease → timeout → release` vivem juntos no mesmo módulo coeso.
   - Em stores Angular de conta, exigir helper compartilhado `withAccountEpoch(fn)` (guarda única em vez de lembrar `sessionEpoch` em cada método).
   - Em recursos Babylon.js 9 / Workers, encapsular `dispose()` simétrico em factory/ownership guard (`try/finally` + `AbortSignal` por recurso).
3. **Camada 3 — Portões Semânticos por AST (Não Apenas Regex):**
   - Regra geral: **todo bug corrigido ganha uma regra AST** em `scripts/invariants-parity-checks.mjs` (ou ESLint customizado) + caso positivo/negativo em `scripts/invariants-parity-checks.spec.mjs`.
   - Migrar gradualmente os scanners regex restantes (`audit-parity-checks.mjs`, `security-parity-checks.mjs`) para regras AST de `typescript`/ESLint, reduzindo falsos negativos e custo de manutenção.
   - Adicionar ao `verify:push` um gate de **sincronia de skills** (`skills:check`) e **cobertura de contratos**.
4. **Camada 4 — Pirâmide de Testes Anti-Mock-Mirroring:**
   - **Unitários:** usam *in-memory contract fakes* tipados que implementam a interface **inteira** (zero `as unknown as RedisService` parcial; zero shim em produção). Testam **falhas injetadas**, **2 chamadas `Promise.all` concorrentes**, **reentrada pós-evicção** e **`offset > 0`**.
   - **Integração Real (Testcontainers):** PostgreSQL + Redis reais obrigatórios para `InventoryRepository` (corrida de primeira leitura + constraints `CHECK`/`UNIQUE`), `SessionService.promoteVerifiedSession` (Lua real no Redis), `DevkitThreadRepository` (`claimToken` + `claimExpiresAt` fencing) e `BaseIdempotentKafkaConsumer` (poison pill → DLQ).
   - **Babylon `NullEngine` + E2E Real:** testes de lifecycle Babylon instanciando `NullEngine` real em vez de mocks `as unknown as Scene`; adicionar ao menos 1 suite E2E web contra API/Postgres/Redis reais (além da suite rápida sobre BFF mockado).
5. **Camada 5 — Revisão Adversarial & Higiene Contínua:**
   - Toda PR/entrega que toque `auth`, `session`, `inventory`, `events`, `devkit`, `world-sync`, `world-sandbox`, `cloudflare` ou `.github/workflows` exige execução do agente **`auditor-de-blindagem`** sobre o `git diff`, com veredito `APROVAR` / `BLOQUEAR` apoiado em `arquivo:linha`.
   - **Checklist anti-mock-mirroring no template de PR:** o autor (humano ou IA) lista qual teste **falharia** se o bug original fosse reintroduzido.

---

## 4. Roadmap Faseado (Próximos Passos)

| Fase | Escopo | Entregáveis Principais (`MEL-49`..`MEL-56`) | Critério de Saída |
| :--- | :--- | :--- | :--- |
| **Fase 0 — Concluída** | Causa raiz imediata (`2026-12-20`) | Zero shims backend, Lua `promoteSession`, fallback Kafka limitado, lockout duplo de login, AST parity engine, `sync-skills.mjs`, `DEFAULT_MIN_TOKENS = '100'`, remoção de `ensureBucketsExist`, reconciliação `docs/19`, `docs/31`, `docs/33`, `README.md`. | `verify:push` verde + folga restaurada em `audit:sonar:loc`. |
| **Fase 1 — Parcial Concluída (`P0`)** | `MEL-49`, `MEL-50`, `MEL-51` (`2026-12-20`) | `ci-parity-checks.mjs` lazy-AST (`--skip-ts-invariants` só no `docs-gate.yml`), `API_FQDN` fail-closed em `deploy.yml`, fork-guard/`env:` em `ci.yml`/`docs-gate.yml`, SHA-256 + `mktemp` em `instalar-runner-wsl.sh`, `build:api`+`build:web` sem rebuild duplo em `ci.yml`, hardening (`no-new-privileges`, `mem_limit`/`cpus`, `read_only`+`tmpfs` na `api`) em `docker-compose.yml`; pré-incremento atômico em OTP (`OtpService`) e MFA (`reserveMfaAttempt` + `MfaTotpService`), validação `iv`/`tag` + `authTagLength: 16` em `CryptoService`, `CORS_ORIGINS` validado/normalizado (`env-refinements.util.ts`, `CsrfOriginGuard`, `WorldGateway`), `DevkitRagService`/`SystemController` via `ConfigService`, `claimToken` + `claimExpiresAt` fencing + log de `settleDailyBudget`; `listDevkitPromptMetadata()` em `stdio`, fail-closed sem `dist` em prod e HITL unificado; `inventoryVersion` relido no banco; `passkey.counter` monotônico (`updateMany`), `error.meta.target` no `P2002` Google OAuth; `createAccountEpoch()` + cancelamento nos 4 stores Angular; 5 catálogos extraídos para `.data.json` (`49.583 / 49.600` LOC pós-Fase 1b) e 3 novas regras AST (`otp`/`mfa`/`crypto`). Restam: digests `@sha256:`, `docs/` condicional na API, `PrismaService` via `ConfigService`, `COOKIE_SECURE` vs literal `MEL-16` e presença multi-réplica. | Zero corridas P0 abertas + regressões em `invariants-parity-checks.mjs` e specs concorrentes. |
| **Fase 2 — Concluída (`P1`)** | `MEL-55`, `MEL-54` (`2026-12-21`) | `invariants.integration-spec.ts` real; `NullEngine` nos specs Babylon; specs diretos adicionados (`redis-admin.util`, `langgraph-checkpointer.service` + clientes HTTP/controllers/MCP); `inventory-mfa.e2e-spec.ts`, `admin-books-flight.e2e.ts`, `webgl-resilience.e2e.ts` (troca de tier + `webglcontextlost`) e `real-bff.e2e.ts` ligado ao job `integration-e2e` via `scripts/run-real-bff-e2e.mjs`; `MEL-54` concluída com migration explícita `20261222000100_langgraph_checkpointer_tables` + `db:setup:checkpointer` + `LANGGRAPH_AUTO_SETUP`; e mocks enxugados em `auth.service.spec.ts`. Pendente apenas decisão sobre corpo S3 de livros na exportação LGPD. | Testes reais rodando em CI + remoção de mocks parciais `as unknown as`. |
| **Fase 3 — Concluída (`P1`)** | `MEL-52`, `MEL-53` (`2026-12-21`) | Leaks Babylon/Workers/`WorldGenPool`, protocolo real `world:ping`/`world:pong` de RTT (`WorldSyncGateway`/`WorldSyncStore`), `WorldTickerStore.disconnect()` com `connectEpoch` autenticado, hot-loop 3D sem alocações, cache compartilhado `fogColor`/`fogDensity`, `readyHead` `O(1)`, `mesh.setBoundingInfo()` público, consolidação de listener de resize, pausa idle 60 FPS, pré-validação pré-upload S3 em `books.service.ts`, `SCAN` com `pipeline().ttl()` e flag `truncated` em `redis-admin.util.ts`, migration `pg_trgm` `Account_username_trgm_idx` e extração de shaders GLSL para `*.data.json` (`audit:sonar:loc` em `49.584 / 49.600`). | `perf:world` sem regressão + zero leaks WebGL sob falha injetada. |
| **Fase 4 — Em andamento (`P2`)** | `MEL-56` (+ residuais `MEL-50`/`51`/`52`/`53`) | Concluídos (2026-12-21): `PrismaService` via `ConfigService`, `api-proxy.ts` bloqueando `http:` fora de loopback, lock distribuído Redis em `SessionManagementService.runPurgeIfDue()`, `MEL-52` Angular/WebAudio, `devkit-rag.service.ts` lazy + `fs.promises.readFile`, **`0` tokens `--game-*` mortos em `_tokens.scss`**, `AUTH_MODULE_SERVICES`/`INFRA_SERVICES` DRY, `prettier` unificado na raiz (`^3.10.1`), `skills:check` no `verify:push`, `devkit-resources.data.json` e **histórico `docs/14` arquivado em `docs/archive/14-changelog-2026-12.md`** (`49.594 / 49.600`). Restam: consolidar micro-fachadas e migrar scripts regex para AST/ESLint. | Redução ≥ `40%` nos scripts regex + folga confortável de LOC. |

---

## 5. Decisões do Responsável

1. **Teto do SonarCloud Free (`50.000` LOC em repo privado):**
   - **(a) Recomendada — Reduzir LOC real de produto** (concluir `MEL-43` para remover `/combate/arena` `MEL-21`, eliminar exports/tokens mortos e consolidar micro-fachadas): mantém repo privado e custo zero, recupera ~`1.500–3.000` linhas.
   - **(b) Tornar repositório público:** SonarCloud gratuito e ilimitado (exige auditar antes se não há docs/config sensível e travar `CI_RUNNER` contra forks externos!).
   - **(c) Plano pago SonarCloud / SonarQube self-hosted:** elimina teto sem mudar visibilidade, porém adiciona custo recorrente/manutenção.
2. **Política de `max-lines: 300` (`eslint.base.mjs`):**
   - **(a) Recomendada — Manter `300` como aviso/meta em serviços de estado coesos e `400` para fluxos atômicos (`claim → lease → release`)** enquanto exige função `<= 65` e `complexity <= 15`: evita fragmentação artificial sem permitir *God Services*.
   - **(b) Manter `300` rígido:** menor arquivo individual, porém continuam surgindo fachadas de delegação.
3. **Contrato de paginação de `auditLogs` em `admin.repository.ts:185`:**
   - **(a) Recomendada — Separar `auditOffset`/`auditTotal` (ou manter explicitamente "últimos N eventos")** em `AdminDatabaseQuerySchema` e no `admin-database-panel.component.html`: o `offset` atual da UI controla apenas a fila `outbox`.
   - **(b) Compartilhar `query.offset` entre `outbox` e `auditLogs`:** acopla paginações independentes e quebra navegação na UI.
4. **Áudio (`REP-1`, 38 MP3s ≈ `150 MB`):**
   - **(a) Recomendada — Converter para Opus/OGG 96–128 kbps** (com fallback ou verificação de suporte Safari): corta ~70% do tamanho no site e no Git.
   - **(b) Manter MP3 + adotar Git LFS:** preserva arquivos originais, mas não reduz download do jogador.
