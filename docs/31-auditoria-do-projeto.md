# 31 — Auditoria do Projeto (custos, gargalos, tokens e infraestrutura)

> Auditoria original feita em `2026-12-10` (depois do susto com os minutos do GitHub Actions), revista em `2026-12-18` (inclusão dos 74 achados da auditoria externa), reconciliada em `2026-12-22` contra a `main` e **re-auditada em `2026-12-25`** após as entregas de `23/12`–`25/12` (crafting, céu/atmosfera, nuvens, água, planeta de `200 × 200 km`). Cada item traz severidade, evidência atual, economia estimada e situação real.
>
> **Severidade:** 🔴 Alta (custo real ou risco de queda) · 🟠 Média · 🟢 Baixa.
> **Situação:** ✅ Corrigido na `main` · ✔️ Corrigido em PR anterior · ❓ Decisão ou acesso externo do Rodrigo · ℹ️ Mantido de propósito / superado por decisão.
>
> **Documentos complementares:** este é o **índice vivo consolidado** das auditorias do repositório. A tabela abaixo resume os documentos ligados a ela:
>
> | Documento | Papel | Estado |
> | :--- | :--- | :--- |
> | **`docs/31`** (este arquivo) | Custos, infra, CI/CD, tokens, 74 achados da auditoria externa, **re-auditoria de `2026-12-25`** e índice consolidado | **Vivo** (`2026-12-25`) |
> | [`docs/33`](33-auditoria-tecnica-e-prevencao-de-defeitos.md) | Registro técnico detalhado de `MEL-49` a `MEL-56` e baseline histórico (`0568c5f`) | Histórico reconciliado |
> | [`docs/34`](34-plano-prevencao-defeitos-ia.md) | Arquitetura preventiva de 5 camadas, medições de `2026-12-20` e decisões | Histórico reconciliado |
> | [`docs/00-fila-prioritaria-melhorias.md`](00-fila-prioritaria-melhorias.md) | Fila viva de execução, incluindo **`MEL-63` a `MEL-67`** (`2026-12-21`) | **Vivo** |

## Resumo

**Reconciliação `2026-12-22`:** **zero** itens de código sem decisão seguem abertos nesta lista. Todos os 8 itens que estavam "em PR aberto" em `2026-12-18` foram mergeados na `main`, todos os achados técnicos corrigíveis sem decisão foram encerrados (incluindo `account_delete_fail` e `family_auth` no Redis/LGPD, `inject(DOCUMENT)` em `scenario.store.ts`, desacoplamento de `core/engine-ports` para `app.config.ts`, remoção de `45` `export`s internos sem uso externo e recompactação do `docs/14` de `723,7 KB` para `~109,3 KB`). Os itens restantes marcados com `❓` dependem exclusivamente de **decisão de produto/custo** ou de **acesso a painéis externos** (Azure, GitHub Settings, Neon, Upstash, R2/S3).

| # | Item | Sev. | Economia estimada | Situação |
| :-- | :-- | :-: | :-- | :-: |
| INF-1 | Outbox consulta o Postgres a cada 750 ms, 24h por dia | 🔴 | Neon dormindo quando ninguém joga; evita estourar 100 CU-h do plano grátis | ✅ |
| INF-2 | Container App da Azure com `minReplicas=1` | 🔴 | Até ~US$ 10–35/mês do crédito de estudante | ❓ |
| INF-3 | Sem alertas de cota/gasto em nenhum serviço | 🔴 | Evita repetir o caso dos minutos do Actions | ❓ |
| INF-4 | Sonda `/health/ready` toca Postgres e Redis | 🔴 | Better Stack trocado para `/health/live` (`2026-12-21`) + código ocioso | ✅ (falta conferir Azure) |
| INF-5 | Presença do mundo grava no Redis a cada 500 ms por jogador | 🟠 | Cota grátis do Upstash (500 mil/mês) dá ~70 h de jogador andando | ❓ |
| INF-6 | Imagem Docker da API levava 150 MB de música e 21 MB de modelos | 🟠 | Imagem ~171 MB menor (`apps/web/public` inteiro fora do build Docker) | ✅ |
| INF-7 | Deploy da API reconstruía a imagem sem cache | 🟢 | ~1 min por deploy da API | ✅ |
| INF-8 | ACR sem limpeza de imagens antigas | 🟠 | Armazenamento do ACR cresce a cada deploy | ❓ |
| INF-9 | `S3_ENABLED=false` em produção (livros dão 503) | 🟠 | Funcionalidade (`MEL-20`), depende de bucket R2/S3 e segredos | ❓ |
| CI-1 | CI duplicado, sem cache, docs rodando CI inteiro | 🔴 | ~25–30% dos minutos | ✔️ PR 34 |
| CI-2 | CodeQL em todo push de PR (~3,3 min) | 🟠 | ~400 min/mês | ❓ |
| CI-3 | Deploy não espera o CI | 🟠 | Publica apenas após `CI` verde de `push` na `main` do próprio repo | ✔️ `workflow_run` + PR 72 + `MEL-63` |
| CI-4 | Pushes diretos na `main` | 🟠 | Branch protection / fluxo sempre via PR | ❓ |
| CI-5 | `npm ci` repetido em 2 jobs (`verify` e `integration-e2e`) | 🟢 | Já usa `cache: 'npm'`; cache de `node_modules` exige medição | ❓ |
| CI-6 | SBOM e testes unitários de todas as áreas em todo PR | 🟢 | ~0,5–1 min por PR (exige aprovação para reduzir cobertura/SBOM no PR) | ❓ |
| REP-1 | 38 músicas MP3 (`149,75 MB`, `107,5 min`) em `apps/web/public` | 🔴 | Tirar do Git/Pages via Cloudflare R2 (`MEL-20`; exige cartão/bucket) | ❓ R2 (`MEL-20`) |
| REP-2 | Histórico `.git` com arquivos apagados e 4 packs sem `.idx` local | 🟢 | `size-pack: 425,54 MiB`; `garbage: 283,15 MiB` (sem `.idx` local) | ❓ |
| REP-3 | Skills triplicadas em `.claude/`, `.agents/`, `.gemini/` | 🟢 | Fonte única em `.agents/skills/` + `skills:sync` / `skills:check` | ✅ |
| TOK-1 | `docs/14` havia re-inflado para `723,7 KB` (padding de tabela) | 🟠 | Recompactado para **`~109,3 KB`** (`-614 KB`, `~150 mil` tokens por leitura) | ✅ Compactado |
| TOK-2 | Leitura obrigatória de CLAUDE (`15,0 KB`) + AGENTS (`14,0 KB`) + ARCHITECTURE (`27,8 KB`) | 🟠 | ~14 mil tokens por thread | ❓ |
| TOK-3 | AGENTS/ARCHITECTURE/doc 21 citam skills `sonarqube-*` globais | 🟢 | Esclarecido no doc 21 §4 | ✅ Esclarecido |
| TOK-4 | `verify:push` rodava tudo mesmo mudando só uma área | 🟠 | Filtragem por área ativa via `scripts/verify-push-filter.mjs` | ✅ |
| QG-1 | Teto de 50.000 LOC do SonarCloud Free | 🟠 | Repo e SonarCloud tornados **públicos** (`MEL-49`); `56.287` LOC sem teto | ✅ |

## Infraestrutura

### INF-1 — Outbox acordando o banco 24h por dia 🔴 ✅

- **Evidência:** `OutboxRelayService` consultava `OutboxEvent` a cada 750 ms mesmo sem ninguém usando o site (~3,4 milhões de consultas/mês), impedindo o *scale-to-zero* do Neon (5 min sem atividade).
- **Correção:** `OutboxPollSchedule` mantém 750 ms com tráfego e entra em repouso após ~6 min de buscas vazias (`MEL-42`, `2026-12-16`), acordando imediatamente pelo `AppActivityTracker` compartilhado (`ApiActivityMiddleware` em `common/middleware`, fora de `/health`).
- **Acompanhamento (`MEL-42`):** monitorar no painel do Neon (`Usage → Compute`) após a troca do Better Stack para `/health/live`; leitura de `2026-12-21` já confirmou suspensão automática após fechar o jogo (`9h23m` e `2h48m` seguidas em `idle`).

### INF-2 — Azure Container Apps sempre ligado 🔴 ❓

- **Evidência:** `docs/10` registra `minReplicas=1`. Uma réplica de 0,5 vCPU / 1 GiB ligada o mês todo excede a cota grátis mensal da Azure (US$ 10–35/mês do crédito de estudante).
- **Opções:** (a) `minReplicas=0` (cold start de ~10–20 s); (b) manter 1 e reduzir CPU/memória ao mínimo; (c) manter como está.
- **Precisa:** decisão e verificação em Azure → Cost Management.

### INF-3 — Nenhum alerta de cota 🔴 ❓

- **Evidência:** não há alerta configurado via código em nenhum painel externo.
- **Recomendação (10 min no navegador):** GitHub → Billing (limite US$ 0 e e-mail em 75%/90%); Azure → Cost Management → Budget (50% e 80%); Neon, Upstash e Aiven → e-mails de uso; Resend → alerta de cota.

### INF-4 — Sonda de prontidão mantendo o Neon acordado 🔴 ✅

- **Correção no código (`MEL-42`, `2026-12-16`):** `InfraProbesService.checkPostgres()` só roda `SELECT 1` com tráfego real nos últimos 4 min (`DATABASE_WARM_WINDOW_MS`) ou após falha; fora disso retorna `idle: scale-to-zero, last probe up`.
- **Correção externa (`2026-12-21`):** monitor do **Better Stack** trocado para `https://covenant-game.pages.dev/health/live`.
- **Resta (opcional):** conferir nos painéis da Azure se existe alguma sonda interna apontando para `/health/ready` e movê-la para `/health/live`.

### INF-5 — Presença do mundo no Redis a cada 500 ms 🟠 ❓

- **Evidência:** `WORLD_SYNC_LIMITS.PRESENCE_PERSIST_INTERVAL_MS = 500` (`packages/shared/src/schemas/world-sync.schemas.ts`). Cada jogador andando grava ≥2×/s (`7.200+/h`); nos 500 mil comandos grátis/mês do Upstash, dá ~70 h de um jogador andando.
- **Opções:** subir para `2000` ms (TTL de presença é 45 s) ou ativar pay-as-you-go no Upstash (US$ 0,20 / 100 mil comandos). Aguarda decisão de produto/custo.

### INF-6 — Música e modelos 3D dentro da imagem da API 🟠 ✅

- **Correção:** `.dockerignore` exclui `apps/web/public/assets/game/audio` (~150 MB) e toda a pasta `apps/web/public` (incluindo ~21 MB de modelos/texturas); `DevkitAgentModule` só sobe com `DEVKIT_AGENT_ENABLED=true`. Teste em `scripts/ci-workflow-budget.spec.mjs`.

### INF-7 — Deploy sem cache de camadas 🟢 ✅

- **Correção:** `deploy.yml` usa `docker/build-push-action` com `cache-from: type=gha,scope=api-image`.

### INF-8 — ACR acumulando imagens 🟠 ❓

- Cada deploy envia `covenant-api:<sha>` e `:latest`. Recomendação: tarefa agendada `az acr run --cmd "acr purge --filter 'covenant-api:.*' --ago 14d --keep 5"`. Precisa de acesso à Azure.

### INF-9 — Armazenamento de arquivos desligado 🟠 ❓

- Produção roda com `S3_ENABLED=false`, deixando `/api/v1/books` em `503`. Ligar Cloudflare R2 (`10 GB` grátis, egress `$0`) resolve (`MEL-20`). Depende de conta, cartão e segredos.

## CI/CD

- **CI-1 ✔️:** PR 34 cortou execução dupla, cancela runs antigos, ignora mudanças só de docs, cacheia Docker e detecta áreas alteradas.
- **CI-2 ❓ CodeQL:** roda em todo `push`/`pull_request` no job `sast` (~3,3 min/run). Reduzir frequência (ex.: abertura de PR + semanal) altera o rigor de segurança e depende de decisão do Rodrigo.
- **CI-3 ✔️ Deploy esperando CI:** `deploy.yml` dispara por `workflow_run` somente após `CI Verification` verde de `push` na `main` do próprio repositório (`MEL-63`, `5903238`), ou via `workflow_dispatch`.
- **CI-4 ❓ Pushes diretos na `main`:** exige branch protection / fluxo obrigatório via PR no GitHub Settings.
- **CI-5 ❓ Cache de `node_modules`:** `ci.yml` já usa `cache: 'npm'` e executa `npm ci` apenas em 2 jobs (`verify` e `integration-e2e`). Trocar por cache direto de `node_modules` pode trazer instabilidade; só fazer após medição.
- **CI-6 ❓ SBOM e suíte unitária em todo PR:** gerar SBOM só na `main`/semanal ou pular testes de áreas intocadas economiza ~0,5–1 min/PR, mas reduz cobertura preventiva no PR; aguarda decisão do Rodrigo.

## Repositório e assets

- **REP-1 ❓ Cloudflare R2 (`MEL-20`):** medição real via `ffprobe` (`2026-12-21`) mostra **38 faixas MP3 = `149,75 MB` / `107,5 min`** (`37× ~192 kbps` e `1× 320 kbps`, `mus_screen_title-theme.mp3`); `apps/web/public` totaliza **`178,77 MB`**. Decisão tomada: migrar áudio para **Cloudflare R2** (`10 GB` grátis, egress `$0`; exige cartão), mantendo MP3s locais até criação do bucket e upload.
- **REP-2 ❓ Histórico `.git`:** `git count-objects -vH` em `2026-12-22` mostra `size-pack: 425,54 MiB` e `garbage: 4` packs sem `.idx` (`283,15 MiB` locais, fora do remoto). Reescrever histórico é destrutivo; limpeza dos arquivos órfãos locais (`git gc`) só deve ser feita se o Rodrigo pedir.
- **REP-3 ✅ Skills sincronizadas por script:** `scripts/sync-skills.mjs` (`npm run skills:sync` / `npm run skills:check`, integrado ao `verify:push`) adota `.agents/skills/` como fonte única e espelha para `.claude/skills/` e `.gemini/skills/`.

## Tokens e fluxo das threads

- **TOK-1 ✅ `docs/14` recompactado (`2026-12-22`):** havia re-inflado para **`723,7 KB`** por causa de *padding* automático em tabelas Markdown (linhas com até `13.269` caracteres); foi recompactado sem alterar nenhum conteúdo de célula para **`~109,3 KB`** (**`-614 KB` / `-84,9%`**, economizando `~150 mil` tokens por leitura). Evitar rodar formatadores que adicionem padding de tabela em `docs/14`. Se voltar a crescer, arquivar entradas antigas em `docs/archive/`.
- **TOK-2 ❓ Leitura obrigatória:** `CLAUDE.md` (`15,0 KB`), `AGENTS.md` (`14,0 KB`) e `docs/ARCHITECTURE.md` (`27,8 KB`) somam `~56,8 KB` (`~14 mil` tokens por thread). Enxugar `CLAUDE.md` para índice curto e manter exemplos longos sob demanda aguarda decisão.
- **TOK-3 ✅ Skills globais:** `sonarqube-clean-code` e `sonarqube-quality-gate` residem no perfil global do agente (`~/.gemini/config/skills/`), conforme esclarecido em [`docs/21 §4`](21-qualidade-de-codigo-sonarqube-e-regras.md#4-skills-preventivas-para-agentes-de-ia).
- **TOK-4 ✅ `verify:push` filtrado por área:** [`scripts/verify-push-filter.mjs`](../scripts/verify-push-filter.mjs), acoplado a [`scripts/run-verify-suite.mjs`](../scripts/run-verify-suite.mjs), usa [`scripts/ci-changed-areas.mjs`](../scripts/ci-changed-areas.mjs) para rodar apenas as etapas das áreas alteradas (com cache por *tree SHA*).

## Qualidade

- **QG-1 ✅ Teto do SonarCloud removido:** o repositório (`Digooow/covenant`) e o projeto SonarCloud foram tornados **públicos** (`MEL-49`). Em `2026-12-22`, `npm run audit:sonar:loc` reporta **`56.287` LOC** (`ts=56280 mts=7`) sem teto de `50.000` (trava opcional via `SONAR_ENFORCE_LOC_BUDGET=true`), e `npm run audit:sonar` está verde (**Quality Gate OK, 0 issues, 0 hotspots, 0% duplicação**).
- **Desempenho do mundo:** `MEL-27` (`PerfHUD` + `perf:world`), `MEL-26` (Fases 1–5 do [doc 29](29-plano-desempenho-do-mundo-3d.md)), `MEL-59` (horizonte planetário de `10 km` + curvatura + zero neblina) e otimizações sem perdas (`4fcd7cf`) concluídos; restam `MEL-28` e `MEL-29`.

## Auditoria externa de 2026-12 (74 achados)

> Auditoria original conferida em `2026-12-18` (commit `8bb7bf9`) e **re-auditada em `2026-12-22` contra a `main`**. Os 8 itens que estavam em PR aberto foram incorporados, e todos os itens de código corrigíveis sem decisão foram encerrados.

**Resumo atualizado (`2026-12-22`):** **54** corrigidos na `main` (20 anteriores + 8 dos ex-PRs abertos + 26 dos antigos abertos), **1** em aberto por decisão de assets/R2 (`REP-1`), **1** em aberto por decisão de dependências offline dos scripts Blender, **1** em acompanhamento de refatoração estrutural (`MEL-41`, sem fragmentar artificialmente), **1** aguardando decisão sobre `pickBiome`/`hexCorner`/`hexNeighbor` (API de domínio `@covenant/shared`) e **16** errados, desatualizados ou mantidos de propósito (11 anteriores + 5 reconciliados). Zero críticos e zero altos em aberto.

### Corrigido na `main` — lote original (20)

| Achado | Gravidade | Onde |
| :-- | :-: | :-- |
| Bypass do 2FA trocando o cookie no login por passkey | Crítica | #60: `session.service.ts` exige a mesma conta e `MFA_PENDING` |
| Proxy do Cloudflare Pages apagava `Upgrade`/`Connection` do WebSocket | Crítica | #65: `api-proxy.ts`, com spec nova |
| Limitador de taxa rodava depois da sessão e do RBAC | Crítica | #62: `global-guard-chain.ts` (limite por IP antes da sessão) |
| Stores root mantinham TOTP, rascunhos e threads depois do logout | Crítica | #63: `account-scope.util.ts` nos 4 stores |
| CI pulava os testes no merge para a `main` e o deploy saía assim | Crítica | #72: `ci.yml` roda os 4 gates no merge; Actions fixadas por SHA |
| `PBRMaterial` órfãos e templates vazando quando um `.glb` falha | Alta | #66: `world-nature-kit.view.ts` (`allSettled`) |
| Poison pill no consumidor Kafka e `publishDlq` engolindo erro | Alta | #67: teto de 5 tentativas; `kafka.service.ts` relança |
| Exclusão LGPD com chave Redis errada e S3 cortado em 200 objetos | Alta | #67: `account-gdpr.service.ts`; paginação em `account.repository.ts` |
| Teclado, `M` e `Ctrl+Shift+P` agindo com o mundo minimizado | Alta | #66: checam `isConnected` |
| Corridas de montagem do WebGL no estúdio e no mundo | Alta | #66: `mounting` virou signal |
| `deleteDraft` podia apagar livro recém-assinado | Alta | #68: `deleteMany` com `status: 'DRAFT'` |
| Grace de 40 ms no refresh derrubava todas as sessões | Alta | #68: polling de ~600 ms |
| Corrida no limite de 5 personagens | Média | #68: `character.repository.ts` (`FOR UPDATE`) |
| Retry manual do outbox sem zerar `retryCount` | Média | #67 |
| `ensureConnected` do Redis voltava cedo em `connecting` | Média | #68: `waitForRedisReady` |
| 401 do 2FA disparava refresh e logout nas outras abas | Média | #63: `auth.interceptor.ts` |
| Havok WASM carregado de novo a cada cena | Média | #66: cache em `babylon-physics.util.ts` |
| Alocações por quadro no clique-para-andar e no teclado | Média | #69 |
| `cycleScenario`, `scenarios` e `cyclePreference` sem uso | Baixa | #69 |
| `CHARACTER_STARTING_LEVEL`, `CHILLING_TRACK_IDS` e `BATTLE_TRACK_IDS` sem uso | Baixa | #69 |

### Incorporados dos antigos PRs abertos (8/8 ✅)

| Achado | Gravidade | Situação na `main` (`2026-12-22`) |
| :-- | :-: | :-- |
| Enumeração de contas e passkeys em `passkeys/login/options` | Média | ✅ `passkey-webauthn.util.ts` + `passkey-login-decoy.spec.ts` |
| Falta `@@unique([accountId, provider])` e o `P2002` vira 500 | Média | ✅ `schema.prisma` + `account-oauth.repository.ts` |
| Índices faltando em `RefreshToken`, `OutboxEvent` e `Book.authorCharacterId` | Média | ✅ Todos presentes em `schema.prisma` |
| WebSocket sem Redis adapter para várias réplicas | Média | ✅ `WS_REDIS_ADAPTER` + `redis-io.adapter.ts` (`MEL-18`) |
| Rota duplicada `/api/v1/system/telemetry` | Média | ✅ Removida (`0` ocorrências em `apps/api/src`) |
| Devkit com indexação RAG no boot da API de produção | Média | ✅ `DEVKIT_AGENT_ENABLED=false` por padrão + fora de `onModuleInit` (`MEL-53`) |
| Tópico Kafka `WORLD_PRESENCE` publicado sem consumidor | Baixa | ✅ Removido (`0` ocorrências do tópico; restam apenas nomes de `errorCode`) |
| 20 MB de modelos 3D dentro da imagem Docker da API | Baixa | ✅ `apps/web/public` inteiro excluído do build Docker (`INF-6`) |

### Reconciliação dos 35 itens antes abertos (2026-12-22)

| Achado | Gravidade | Situação | Evidência verificada |
| :-- | :-: | :-: | :-- |
| Sockets do mundo não caem no logout, reset de senha ou LGPD | Alta | ✅ | `dropRevokedWorldSockets` em `world-sync-revocation.util.ts` / `world-sync.gateway.ts` |
| HUD do sandbox: `I`, `J`, `1–6` fora do DOM e `showModal` desconectado | Alta | ✅ | `this.host.nativeElement.isConnected` (`sandbox-hud.component.ts`) e `dialog.isConnected` (`hud-ledger-dialog.component.ts`) |
| Corrida entre `unlinkGoogle` e `deletePasskey` | Média | ✅ | `lockAccountLoginMethods` com `SELECT ... FOR UPDATE` (`account-login-methods.ts`) |
| Boot da API cai se Kafka oscilar / `producerConnected` fixo | Média | ✅ | `KafkaProducerLink` (`kafka-producer-link.ts`) + `catch` não-fatal em `KafkaService.onModuleInit` |
| LGPD: chaves auxiliares do Redis e falha do Redis pós-delete | Média | ✅ | `runCleanupStep` mantém `AuditLog`; **`2026-12-22`:** adicionados `account_delete_fail` em `account-gdpr.service.ts` e limpeza de `family_auth:*` em `SessionService` (logout, `revokeOtherSessionsForAccount`, `revokeAllForAccount`) |
| Corrida no limite de rascunhos de livro | Média | ℹ️ Superado | `MEL-54` (`20261223000000_server_owned_books_and_moderation`): sem teto editorial de rascunhos; livros publicados pertencem ao servidor |
| `/health/ready` abre conexão Kafka Admin a cada sonda | Média | ✅ | Cache `15 s` (`up`) / `5 s` (`down`) + coalescência `kafkaInFlight` em `infra-probes.service.ts` |
| 183 MB de binários no Git sem LFS | Média | ❓ R2 (`MEL-20`) | Hoje `178,77 MB` em `apps/web/public` (`38` MP3s = `149,75 MB`); decisão aprovada por Cloudflare R2 (`REP-1`) |
| E2E mockados + 6 arquivos citados sem spec | Média | ✅ | Os 6 specs existem (`infra/redis.service.spec.ts`, `infra/prisma.service.spec.ts`, `auth/google-oidc.verifier.spec.ts`, `admin/admin.repository.spec.ts`, `devkit-agent/devkit-rag.repository.spec.ts`, `character-hologram-babylon.renderer.spec.ts`) e `ci.yml` roda `invariants.integration-spec.ts` + `real-bff.e2e.ts` contra Postgres/Redis/Kafka/S3 reais |
| Consumer group único `covenant-world-ticker` | Baixa | ✅ | `worldTickerConsumerGroupId()` com `hostname()` e `commitOffsets: false` (`world-events.consumer.ts`) |
| Dois `world:join` concorrentes | Baixa | ✅ | `SerializedTaskQueue` + `WorldJoinRateLimiter` (`world-sync-join.util.ts`, `world-sync.gateway.ts`) |
| `EngineInstrumentation` e timer de 250 ms sempre ligados | Baixa | ✅ | `setCapturing(active)` (`world-perf-probe.ts`) e `startPolling()` (`world-perf.store.ts`) só ligam com `PerfHUD` aberto |
| Jobs cancelados ficam na fila do pool de geração | Baixa | ✅ | `splice` imediato no cancel + `while (next?.cancelled)` no `dispatch` (`world-gen.pool.ts`) |
| Streamer de chunks e grama varrem tudo a cada quadro | Baixa | ✅ | `canSkipFrame()` (`world-chunk-streaming.step.ts`), `isGrassSettled()` e `MIN_MOVE_RECOMPUTE_M` (`world-grass-field.view.ts`) |
| Havok liga no estúdio em tela cheia sem corpo físico | Baixa | ✅ | `0` referências a Havok/física em `apps/web/src/app/features/character-studio/` |
| Arquivos acima de 300 linhas | Baixa | ℹ️ Acompanhar (`MEL-41`) | Hoje apenas **4** na API (`315–324` linhas) e **7** na web (`301–320` linhas); não fatiar artificialmente contra [`docs/33 §1.3`](33-auditoria-tecnica-e-prevencao-de-defeitos.md#1-por-que-o-código-foi-gerado-com-esses-defeitos-causa-raiz-sistêmica) |
| `core/engine-ports` importa renderers de `features/` | Baixa | ✅ | **`2026-12-22`:** factories dinâmicas movidas de `avatar-stage.port.ts` e `world-sandbox.port.ts` para `app.config.ts` (`0` imports de `features/` em `core/engine-ports`) |
| APIs privadas do Babylon | Baixa | ✅ | Zero APIs privadas em `world-far-terrain.ts` e `world-perf-probe.ts` (restam apenas 3 chamadas ao hook protegido oficial `MaterialPluginBase._enable`) |
| `catch {}` sem log no OAuth | Baixa | ✅ | `0` ocorrências em `google-oauth.controller.ts` e `google-oidc.verifier.ts` |
| `isTypingTarget` copiado 3 vezes | Baixa | ✅ | Centralizado em `apps/web/src/app/shared/dom/typing-target.util.ts` |
| Stores usando `document` global | Baixa | ✅ | `privacy-consent.store.ts` e `quality.store.ts` limpos; **`2026-12-22`:** `scenario.store.ts` migrado para `inject(DOCUMENT)` com teste |
| `getOverviewStats` dispara 14 queries | Baixa | ✅ | Consolidado em 1 `COUNT ... FILTER` + `fetchDailySignups()` (`admin.repository.ts`) |
| Busca de usuários com `ILIKE '%q%'` sem índice trigram | Baixa | ✅ | Migration `20261222000000_account_username_trgm_index/migration.sql` |
| Scripts Blender `.mjs` importam pacotes não declarados | Baixa | ❓ Decisão | `hero-reorder-joints.mjs` e `hero-tripo-rig-pack.mjs` usam `@gltf-transform/*`, `draco3dgltf` e `meshoptimizer` (ferramentas offline fora do `package.json` de runtime); aguarda decisão sobre `package.json` isolado |
| `instalar-runner-wsl.sh` usa `curl \| bash` | Baixa | ✅ | Substituído por `mktemp` + `trap` + TLS 1.2 + verificação SHA-256 (`MEL-49`) |
| `assets/krita-imagens/` citado, mas inexistente | Baixa | ✅ | `0` ocorrências fora deste documento |
| `docs/10` contradiz o código (`/health/live`, timeout, tópicos) | Baixa | ✅ | Sem menções a `WORLD_PRESENCE`, `4 tópicos` ou `3 tópicos`; `/health/live` e `/health/ready` documentados |
| `docs/31` desatualizado | Baixa | ✅ | Reconciliado integralmente em `2026-12-22` |
| `AuthService.purgeExpiredTokensAndEvents` só usado em spec | Baixa | ✅ | Movido para `SessionManagementService` e agendado via `runPurgeIfDue()` com lock Redis |
| `CharacterAvatar.animate` sem chamada | Baixa | ✅ | Removido (`0` ocorrências em `apps/web/src`) |
| Picking `selectable` sem nenhuma malha marcada | Baixa | ℹ️ De propósito | Contrato testado em `world-right-click-reset.spec.ts` para NPCs/itens interativos futuros (`MEL-43`/`MEL-47`) |
| `buildTerrainSurface`, `tileHeightGrid` e `groundCoverAt` só usados em testes | Baixa | ✅ | `buildTerrainSurface` e `tileHeightGrid` removidos; `groundCoverAt` movido para helper local em `world-ground-cover.model.spec.ts` |
| Exports usados só no próprio arquivo | Baixa | ✅ | **`2026-12-22`:** `45` `export`s internos sem referência externa removidos em `apps/api`, `apps/web` e `apps/mcp` (`familyAuthKey` passou a ser importado por `session.service.ts`) |
| `pickBiome`, `hexCorner` e `hexNeighbor` só usados em testes | Baixa | ℹ️ API de domínio | Primitivas geométricas/bioma de `@covenant/shared` cobertas por testes unitários (`world-biome-field.spec.ts`, `world-hex-grid.spec.ts`) e reservadas para o gerador v2 (`MEL-45`) |
| Versões diferentes do Prettier | Baixa | ✅ | `prettier` unificado em `^3.10.1` na raiz `package.json` |

### Errado, desatualizado ou mantido de propósito (11 originais)

| Achado | Situação | Por quê |
| :-- | :-: | :-- |
| `secure: true` fixo nos cookies | De propósito | Decisão `MEL-50` / `MEL-16`: literal `secure: true` em `session-cookies.util.ts`; `COOKIE_SECURE=true` alinhado em `.env.example`, Compose e `run-real-bff-e2e.mjs` |
| `process.env` lido fora do `ConfigService` | Reaberto (`MEL-78`) | Em `2026-12-25` foi encontrado `sourceEnv: NodeJS.ProcessEnv = process.env` em `apps/api/src/modules/devkit-agent/mcp-session.factory.ts:52` |
| `testcontainers` sem uso | Errado | `apps/api/test/integration-containers.helper.ts` importa direto |
| `tslib` sem uso | Errado | `apps/web/tsconfig.json` tem `importHelpers: true` |
| Ciclo `character-kit` ↔ `character-kit-choices` | Exagerado | Um lado é `import type`, que some no build |
| Referências velhas no `ShadowGenerator` da praça | Resolvido/ok | `removeShadow` adicionado em `world-plaza.view.ts` (`MEL-52`); `recycled` é limpo em `world-scenery-batcher.view.ts` |
| Falta índice em `nextRetryAt` | Contestado | O índice composto/parcial de `OutboxEvent` com `LIMIT` já atende |
| Scripts Blender órfãos | Exagerado | Ferramentas manuais citadas em `docs/14` e `docs/28` |
| Regras triplicadas em `.agents/`, `.claude/` e `.gemini/` | De propósito | Uma pasta por ferramenta de IA, sincronizadas via `scripts/sync-skills.mjs` (`REP-3`) |
| Hooks de áudio e `canEditBook`/`canSignBook`/`canPublishBook` sem uso | De propósito | API planejada, mantida no #69 |
| `world-sandbox/services` fragmentado | Decisão | Splits anteriores contra o teto de linhas aumentaram a contagem de arquivos (ver `docs/33 §1.3`) |

### Próximos passos (o que realmente resta)

- **Auditoria `2026-12-25` (novos itens de código/config/testes):** rastreados em [`docs/00-fila-prioritaria-melhorias.md`](00-fila-prioritaria-melhorias.md) como **`MEL-74` a `MEL-80`** (`MEL-74`–`MEL-79` **concluídos** em `2026-12-25`; em `MEL-80` restam os 3 achados visuais do Chromium).
- **Da lista anterior de `2026-12-22`:** `0` pendências de código sem decisão. Em `2026-12-23` foram fechados trava da origem (desligada até configurar o segredo), guard global sem importar `modules/auth`, contrato `AccountProfile` sem as colunas da era 2D, vigia de FPS fora do carregamento e alocações por quadro do streaming e dos avatares remotos.
- **❓ Dependem de decisão ou acesso externo do Rodrigo:**
  1. **Azure / Billing (`INF-2`, `INF-3`, `INF-8`):** `minReplicas=0` vs. manter `1`, alertas de orçamento/cota em todos os serviços e `acr purge` agendado.
  2. **Cloudflare R2 (`INF-9`, `REP-1`, `MEL-20`):** habilitar bucket R2 (`S3_ENABLED=true` para livros) e migrar os 38 MP3s (`149,75 MB`).
  3. **Upstash (`INF-5`):** subir `PRESENCE_PERSIST_INTERVAL_MS` de `500 ms` para `2000 ms` ou ativar pay-as-you-go.
  4. **GitHub Actions / Settings (`CI-2`, `CI-4`, `CI-5`, `CI-6`):** proteção da `main`, frequência do CodeQL e se vale otimizar `npm ci`/SBOM no PR.
  5. **Higiene opcional (`REP-2`, `TOK-2`, Blender `.mjs`):** limpeza local de packs `.git` sem `.idx`, enxugamento de `CLAUDE.md`/`AGENTS.md`/`ARCHITECTURE.md` e se deseja `scripts/blender/package.json` isolado para `@gltf-transform/*`.

## Auditoria de 2026-12-25 (Re-auditoria Geral — Nota 6,3/10)

> Varredura somente leitura sobre `main@cf0c4ad` avaliando código de produção, build/deploy, infra e docs após as entregas de `23/12`–`25/12`. Todos os achados foram registrados em [`docs/00-fila-prioritaria-melhorias.md`](00-fila-prioritaria-melhorias.md) (`MEL-74` a `MEL-80`).

### Boletim Técnico

| Critério | Nota (0–10) | Diagnóstico Objetivo |
| :--- | :---: | :--- |
| Arquitetura e Organização | **6,0** | `0` ciclos runtime, controllers puros e `@covenant/shared` forte; penalizado por `274` arquivos achatados em `world-sandbox/services/`, `124/613` micro-arquivos ≤ 35 linhas (`20,2%`, `+49%` vs. `20/12`), helpers de teste dentro de `src/modules/`, `combat` ainda plugado e `max-params: 9` no ESLint. |
| Qualidade e Legibilidade | **6,5** | `0` `: any`, `0` `@ts-ignore`/`eslint-disable`, `0` conflitos e `0` SQL `*Unsafe`; penalizado por `44` `as unknown as` em produção (`2,6×` vs. `20/12`), engolimento silencioso em `world-weather.client.ts` e `CraftingGateway`, fragmentação por `max-lines: 300` e `docs/14` em `169 KB`. |
| Estabilidade (Bugs e Leaks) | **5,0** | Regressões reais nos commits `23/12`–`25/12`: perda de craft em erro transitório, worker `water-depth` travando sem `error` handler, 4 camadas do céu + `heroXray` sem `dispose()`, leak de workers se `ChibiCharacterController` lançar, Promise eterna em `world-gpu-breakdown.ts`, água com `524.288` tris em todos os tiers e alocações por quadro em céu/efeitos/chuva/tornado/nuvens. |
| Limpeza (Código Morto e Deps) | **6,0** | `0` órfãos TS reais (`environment.development.ts` vem de `angular.json`); penalizado por `combat-arena`/`CombatModule` superado mas ativo, 4 colunas mortas em `Account`, `150 MB` de MP3, stub `world-terrain.mesh.ts`, ESLint/`globals` duplicados e desalinhados em `apps/api`/`apps/web` e backlog desatualizado. |
| Segurança e Configuração | **7,5** | Base forte (BFF/RBAC/Zod/Lua, `.env` fora do Git, `@sha256:`, `run-gitleaks-ci.sh`, `validateProductionEndpoints`); penalizado por `docker-compose.yml` profile `app` incompatível com `validateProductionEndpoints`, `mcp-session.factory.ts:52` usando `process.env`, `ORIGIN_SHARED_SECRET`/`S3_ENABLED`/OIDC/aprovação de `production` pendentes e portas `0.0.0.0` no runner local. |
| Testes e Confiabilidade | **6,5** | `348` specs para `618` arquivos TS de produção (`114` em `world-sandbox`), `17` suítes `test:quality-gates` e integração real; faltam specs diretos em `world-water-depth.view.ts` e `world-sky-dome.view.ts`, asserts de descarte das camadas do céu, teste de falha transitória em `crafting.service.ts` e conferência real de `MEL-68`–`MEL-73` no navegador. |
| **Nota Geral** | **6,3** | Base sólida, porém com regressões abertas em estabilidade 3D/crafting recente e dívida de organização. |

### Mapeamento de Achados → Backlog Ativo

| ID | Prioridade | Escopo Resumido |
| :--- | :---: | :--- |
| **`MEL-74`** | **P0** | ✅ Concluído (`2026-12-25`): fila por `characterId` com envelope `{ accountId, state }` e Lua atômico (`claimReady`/`cancel`), `try/catch` restaurando em erro transitório, limpeza LGPD por personagem e `runGuarded` com erros tipados em `CraftingGateway` e `WorldSyncGateway`. |
| **`MEL-75`** | **P0** | ✅ Concluído (`2026-12-25`): worker `water-depth` com `error`/`messageerror`/`postMessage`/backoff/`disposed`/`jobs.clear()`, `.dispose()` nas 6 camadas do céu e em `heroXray`, `ChibiCharacterController` no `try/catch` e `observeUntil` com `onDisposeObservable` em `world-gpu-breakdown.ts`. |
| **`MEL-76`** | **P1** | ✅ Concluído (`2026-12-25`): malha radial de água (`524.288` → `5.616 / 7.744 / 10.160` tris, sag `0,0295 m` até `5 km`) + zero alocações por quadro em céu, efeitos, chuva, tornado e nuvens (dirty-check + buffers reutilizáveis). |
| **`MEL-77`** | **P1** | ✅ Concluído (`2026-12-25`): `world-weather.client.ts` separa `AbortError` e aplica backoff curto (`15s → 120s`) + `AtlasMapPainter` valida `session`/worker e recupera apenas a faixa com erro sem descartar progresso. |
| **`MEL-78`** | **P1** | ✅ Concluído (`2026-12-25`): `docker-compose.yml` profile `app` com `API_NODE_ENV:-development`, `mcp-session.factory.ts` sem `process.env` (via `ConfigService`), `pruneMemoryBudget` (hoje/ontem UTC) e razão `cameraMaxZ/minZ` `3,09×` melhor (`102.400:1` em `r = 9 m`). |
| **`MEL-79`** | **P2** | ✅ Concluído (`2026-12-25`, exceto subpastas de `MEL-41`): stub `world-terrain.mesh.ts` removido, `*-test.helpers.ts` em `apps/api/src/testing/`, ESLint duplicado removido da API, `globals` alinhado (`^17.0.0`), `as unknown as` em produção `37 → 3` e 4 colunas 2D mortas removidas em `MEL-67`. |
| **`MEL-80`** | **P1** | 🔄 Onda 3 revalidada no Chromium (`0` erros de console/rede/overflow): corrigidos `576:0/0/0` (`576:2/2/0`..`12/10/0` via *round-robin* prioritário em `world-far-terrain.ts`) e moiré concêntrico a `1355–1405 m` (`detailFade`/`iceWideFade` em `world-water-shaders.data.json`); pendentes (tratados paralelamente em `origin/main` `7d39025`/`720cf31`/`ef443c5`) faixa verde-oliva inferior do *sky LUT* e quadriculado/corte de grama em `172 m`. |
