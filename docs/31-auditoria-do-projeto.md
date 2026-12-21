# 31 — Auditoria do Projeto (custos, gargalos, tokens e infraestrutura)

> Auditoria feita em 2026-12-10, depois do susto com os minutos do GitHub Actions. Objetivo: achar tudo que gasta dinheiro, tempo ou tokens à toa e corrigir o que der sem risco. Cada item tem severidade, evidência, economia estimada e situação.
>
> **Severidade:** 🔴 Alta (custo real ou risco de queda) · 🟠 Média · 🟢 Baixa.
> **Situação:** ✅ Corrigido neste PR · ✔️ Já corrigido antes · ❓ Decisão do Rodrigo · 📋 Pendente (dá para fazer depois, sem decisão).
>
> **Atualização de 2026-12-20:** para a auditoria técnica completa de código, concorrência, leaks WebGL, CI/deploy, código morto e plano de prevenção (`MEL-49` a `MEL-56`), consulte [`docs/33-auditoria-tecnica-e-prevencao-de-defeitos.md`](33-auditoria-tecnica-e-prevencao-de-defeitos.md). Os itens da tabela abaixo referentes aos PRs `#70`, `#74–#77`, `disconnectSockets`, `FOR UPDATE` e `assets/krita-imagens/` já foram incorporados ou superados na `main` (reconciliação listada em `MEL-56`).
>
> **Atualização de 2026-12-18:** CI-3 e o tamanho do `docs/14` (TOK-1) foram revistos contra a `main`, e a seção [Auditoria externa de 2026-12](#auditoria-externa-de-2026-12-74-achados) traz o status dos 74 achados da auditoria de código feita com o Antigravity.

## Resumo

| # | Item | Sev. | Economia estimada | Situação |
| :-- | :-- | :-: | :-- | :-: |
| INF-1 | Outbox consulta o Postgres a cada 750 ms, 24h por dia | 🔴 | Neon dormindo quando ninguém joga; evita estourar 100 CU-h do plano grátis | ✅ |
| INF-2 | Container App da Azure com `minReplicas=1` | 🔴 | Até ~US$ 10–35/mês do crédito de estudante | ❓ |
| INF-3 | Sem alertas de cota/gasto em nenhum serviço | 🔴 | Evita repetir o caso dos minutos do Actions | ❓ |
| INF-4 | Sonda `/health/ready` toca Postgres e Redis | 🔴 | Monitor Better Stack (3 min) impedia o Neon de dormir: ~100% do mês ligado | ✅ (código) |
| INF-5 | Presença do mundo grava no Redis a cada 500 ms por jogador | 🟠 | Cota grátis do Upstash (500 mil/mês) dá ~70 h de jogador andando | ❓ |
| INF-6 | Imagem Docker da API levava 150 MB de música | 🟠 | Imagem ~150 MB menor: push, pull e partida a frio mais rápidos | ✅ |
| INF-7 | Deploy da API reconstruía a imagem sem cache | 🟢 | ~1 min por deploy da API | ✅ |
| INF-8 | ACR sem limpeza de imagens antigas | 🟠 | Armazenamento do ACR cresce a cada deploy | ❓ |
| INF-9 | `S3_ENABLED=false` em produção (livros dão 503) | 🟠 | Funcionalidade, não custo | ❓ |
| CI-1 | CI duplicado, sem cache, docs rodando CI inteiro | 🔴 | ~25–30% dos minutos | ✔️ PR 34 |
| CI-2 | CodeQL em todo push de PR (~3,3 min) | 🟠 | ~400 min/mês | ❓ |
| CI-3 | Deploy não espera o CI | 🟠 | Evita publicar código quebrado | ✔️ `workflow_run` + PR 72 |
| CI-4 | Pushes diretos na `main` | 🟠 | 48 de 57 pushes na `main` falharam no CI | ❓ |
| CI-5 | `npm ci` repetido em 3–4 jobs (~50 s cada) | 🟢 | ~2–3 min por PR | 📋 |
| CI-6 | SBOM e testes unitários de todas as áreas em todo PR | 🟢 | ~0,5–1 min por PR | 📋 |
| REP-1 | 38 músicas MP3 (`37× ~192 kbps`, `1× 320 kbps` = `149,75 MB`) | 🔴 | Tirar do Git/Pages via Cloudflare R2 (10 GB grátis, egress `$0`; exige cartão) | ➡️ R2 (`MEL-20`) |
| REP-2 | Histórico do Git com 69 MB de arquivos já apagados | 🟢 | Clone mais rápido | ❓ |
| REP-3 | Skills triplicadas em `.claude/`, `.agents/`, `.gemini/` | 🟢 | Menos edição em 3 lugares | ✅ `scripts/sync-skills.mjs` (`skills:sync` / `skills:check`) |
| TOK-1 | `docs/14` com ~95 KB após compactação das tabelas (antes 665 KB; ~106 KB em 2026-12-18); histórico anual ainda extenso | 🟠 | ~140 mil tokens economizados vs. antes; ainda pode ser enxugado para resumo | ✅ Compactado |
| TOK-2 | Leitura obrigatória de CLAUDE (14,7 KB) + AGENTS (14,0 KB) + ARCHITECTURE (27,6 KB) | 🟠 | ~14 mil tokens por thread | ❓ |
| TOK-3 | AGENTS/ARCHITECTURE/doc 21 citam skills `sonarqube-*` (existem no nível global do agente, não no repo) | 🟢 | Documentação esclarecida no doc 21 | ✅ Esclarecido |
| TOK-4 | `verify:push` roda tudo (build, Playwright, Docker) em todo push | 🟠 | Vários minutos por push nas threads | 📋 |
| QG-1 | Sonar Free: 44.803 linhas de 47.500 do teto local (`**/*.html` já excluído; medido em 2026-12-10) | 🟠 | Sobravam 2.697 linhas; medir de novo | ❓ |

## Infraestrutura

### INF-1 — Outbox acordando o banco 24h por dia 🔴 ✅

- **Evidência:** `OutboxRelayService` consultava `OutboxEvent` a cada 750 ms mesmo sem ninguém usando o site (~3,4 milhões de consultas por mês). O Neon só desliga o computador depois de 5 min sem atividade, então nunca desligava. O plano grátis do Neon dá 100 CU-h por mês (~400 h a 0,25 CU); um mês tem 730 h, então o banco seria suspenso perto do dia 17 até o mês seguinte. Também mantinha a réplica da Azure acima do limite de "ociosa" (0,01 vCPU), cobrando na tarifa ativa.
- **Correção:** `OutboxPollSchedule` mantém 750 ms enquanto há tráfego (janela de 60 s após qualquer requisição HTTP, fora `/health`) e, sem tráfego, dobra o intervalo até 10 min. O `OutboxActivityMiddleware` acorda o relay na hora quando chega uma requisição, então o e-mail de OTP continua saindo em menos de 1 s.
- **Correção 2 (`MEL-42`, 2026-12-16):** o teto de 10 min ainda deixava o Neon ligado cerca de metade do tempo (acorda, fica 5 min ativo, dorme 5 min, acorda de novo). Agora o relay entra em repouso depois de ~6 min de buscas vazias e só volta com tráfego real. O middleware virou o `ApiActivityMiddleware` (em `common/middleware`), que marca o `AppActivityTracker` compartilhado.
- **Falta:** conferir no painel do Neon (Usage → Compute) se as horas caem nos dias seguintes. Se a Azure sondar `/health/ready`, ver INF-4.

### INF-2 — Azure Container Apps sempre ligado 🔴 ❓

- **Evidência:** `docs/10` registra `minReplicas=1`. A Azure dá 180 mil vCPU-s e 360 mil GiB-s grátis por mês; uma réplica de 0,5 vCPU / 1 GiB ligada o mês todo usa ~1,3 milhão vCPU-s e ~2,6 milhões GiB-s. Parada (ociosa) custa por volta de US$ 10/mês; em tarifa ativa (Kafka e polling deixam a CPU acima de 0,01) chega perto de US$ 35/mês, tirado dos US$ 100 do Azure for Students.
- **Opções:** (a) `minReplicas=0`: custo quase zero sem jogadores, mas a primeira visita espera a API subir (~10–20 s) e o Kafka reconecta; (b) manter 1 e reduzir CPU/memória ao mínimo; (c) manter como está.
- **Precisa:** o Rodrigo conferir em Azure → Cost Management quanto do crédito já foi e o tamanho da réplica.

### INF-3 — Nenhum alerta de cota 🔴 ❓

- **Evidência:** o gasto do Actions só foi notado com 90% da cota. Não há alerta configurado em nenhum painel (não é algo que o código veja).
- **Recomendação (10 min no navegador):** GitHub → Billing → limite de gasto US$ 0 e e-mail em 75%/90%; Azure → Cost Management → Budget com alerta em 50% e 80% do crédito; Neon, Upstash e Aiven → e-mails de uso; Resend → alerta de cota.

### INF-4 — Sonda de prontidão mantendo o Neon acordado 🔴 ✅ (código)

- **Evidência:** `/health/ready` roda `SELECT 1` no Postgres e `PING` no Redis. Se a Azure estiver sondando esse caminho a cada 10 s, o Neon nunca dorme e são ~260 mil comandos Redis por mês (metade da cota grátis do Upstash).
- **Achado (`MEL-42`, 2026-12-16):** o monitor do Better Stack ([doc 22 §3.1](22-observabilidade-em-producao-uso-e-painel-admin.md#31-decisões-de-infraestrutura-aplicadas-mel-08-infra)) chama `/health/ready` a cada 3 min. Como o Neon só suspende após 5 min sem consultas, esse `SELECT 1` mantinha o banco ligado o mês inteiro, sozinho: é a fonte dominante do alerta de 80,2 CU-h.
- **Correção no código:** `InfraProbesService.checkPostgres()` só roda o `SELECT 1` quando houve tráfego real nos últimos 4 min (`DATABASE_WARM_WINDOW_MS`, abaixo dos 5 min do Neon) ou quando a última sonda falhou. Fora disso, repete o último resultado saudável com `detail: 'idle: scale-to-zero, last probe up'`. A própria sonda não conta como tráfego, então um monitor externo não consegue manter o banco acordado. Logo após o boot a sonda é real, o que mantém o teste de fumaça do `deploy.yml`. Redis e Kafka continuam sondados a cada chamada.
- **Recomendação que continua valendo:** apontar o Better Stack e as sondas da Azure (se existirem) para `/health/live`, que não toca em nada. Precisa de acesso aos painéis.

### INF-5 — Presença do mundo no Redis a cada 500 ms 🟠 ❓

- **Evidência:** `WORLD_SYNC_LIMITS.PRESENCE_PERSIST_INTERVAL_MS = 500`. Cada jogador andando grava pelo menos 2 vezes por segundo (7.200+/h). Com 500 mil comandos grátis por mês, isso cobre ~70 h de um jogador andando, menos com vários.
- **Opções:** subir para 2 s (o TTL de presença é 45 s, então não muda a sensação), ou ativar o pay-as-you-go do Upstash (US$ 0,20 a cada 100 mil comandos). Mexe no jogo multiplayer, por isso fica para decisão.

### INF-6 — Música dentro da imagem da API 🟠 ✅

- **Evidência:** o `api.Dockerfile` copia `apps/web/public/assets/game`, que tem 150 MB de MP3. A API só usa modelos e texturas (Devkit/MCP), nunca o áudio.
- **Correção:** `.dockerignore` exclui `apps/web/public/assets/game/audio`. Teste em `scripts/ci-workflow-budget.spec.mjs`.
- **Complemento (2026-12-17):** os modelos 3D e as texturas (~21 MB) também saíram da imagem, junto com toda a pasta `apps/web/public`. O `DevkitAgentModule`, único que lia esses arquivos, agora só sobe com `DEVKIT_AGENT_ENABLED=true`.

### INF-7 — Deploy sem cache de camadas 🟢 ✅

- **Evidência:** o passo "Build & Push" do deploy levava ~110 s, reconstruindo tudo, embora o CI já guarde cache das camadas.
- **Correção:** o deploy usa `docker/build-push-action` com `cache-from: type=gha,scope=api-image`, o mesmo cache do CI.

### INF-8 — ACR acumulando imagens 🟠 ❓

- Cada deploy envia `covenant-api:<sha>` e `:latest`, sem limpeza. Recomendação: tarefa de limpeza do ACR (`az acr run --cmd "acr purge --filter 'covenant-api:.*' --ago 14d --keep 5"` agendada). Precisa de acesso à Azure.

### INF-9 — Armazenamento de arquivos desligado 🟠 ❓

- Produção roda com `S3_ENABLED=false`, então a Biblioteca de livros responde 503. Ligar o Cloudflare R2 (10 GB grátis, sem custo de saída) resolve; precisa de conta e segredos.

## CI/CD

- **CI-1 ✔️:** PR 34 cortou execução dupla, cancela execuções antigas, ignora mudanças só de docs, cacheia o Docker e só testa/publica a área mexida.
- **CI-2 ❓ CodeQL:** ~3,3 min por execução e foi o 2º maior gasto (447 min em 8 dias). Opção: rodar só quando o PR abre ou muda código de `apps/`/`packages/` e uma vez por semana.
- **CI-3 ✔️ Deploy sem esperar CI:** o `deploy.yml` agora dispara por `workflow_run` e só publica quando o CI da `main` termina com sucesso (ou por `workflow_dispatch`). Desde o PR 72, o CI do merge na `main` roda os gates completos em vez de pular os testes já feitos no PR.
- **CI-4 ❓ Pushes diretos na `main`:** os commits grandes feitos direto na `main` rodam o CI inteiro e o deploy, e foram a maior parte das falhas. Opção: sempre via PR (ou proteção de branch).
- **CI-5 📋:** cachear `node_modules` pelo hash do `package-lock.json` e pular o `npm ci` quando bater (~1,2 GB; ganho real precisa ser medido).
- **CI-6 📋:** gerar o SBOM só na `main`/semanal e pular os testes unitários da área que não mudou.

## Repositório e assets

- **REP-1 ➡️ Cloudflare R2 (`MEL-20`):** medição real via `ffprobe` (`2026-12-21`) mostra **38 faixas = `149,75 MB` / `107,5 min`** (`37× ~192 kbps` e `1× 320 kbps`, `mus_screen_title-theme.mp3`). Em vez de Git LFS (não reduz download do jogador), a direção aprovada é servir via **Cloudflare R2** (10 GB grátis, `1M` Class A, `10M` Class B, egress `$0`; exige cartão cadastrado) com domínio customizado + cache CDN, mantendo os MP3s locais até a criação do bucket e upload.
- **REP-2 ❓ Histórico:** `.git` tem 231 MB, 69 MB deles de arquivos já apagados (ex.: `espadachim01.png` com 11 MB). Limpar exige reescrever o histórico (destrutivo); não recomendo agora. Para o futuro, Git LFS para áudio e artes grandes.
- **REP-3 ✅ Skills sincronizadas por script:** `scripts/sync-skills.mjs` (`npm run skills:sync` / `npm run skills:check`) adota `.agents/skills/` como fonte única e espelha para `.claude/skills/` e `.gemini/skills/` (corrigindo os 17 arquivos ausentes em `.gemini/skills/`, ignorando `__pycache__`/`.pyc`).

## Tokens e fluxo das threads

- **TOK-1 ✅ `docs/14` compactado:** tinha crescido até `664,7 KB` devido ao padding de tabelas; foi compactado para `~95 KB` mantendo o changelog íntegro (em 2026-12-18 está com `~106 KB`). Se continuar crescendo, mover o histórico de 2026 para `docs/14-arquivo-2026.md` reduz para ~10 KB.
- **TOK-2 ❓ Leitura obrigatória:** `CLAUDE.md` (`14,7 KB`, carregado automaticamente), `AGENTS.md` (`14,0 KB`) e `ARCHITECTURE.md` (`27,6 KB`) somam `~56 KB` (`~14 mil` tokens por thread). Proposta: `CLAUDE.md` curto como índice, `AGENTS.md` como único livro de regras e exemplos longos lidos só sob demanda.
- **TOK-3 ✅ Skills globais:** `sonarqube-clean-code` e `sonarqube-quality-gate` residem no perfil global do agente (`~/.gemini/config/skills/`), não em `.agents/skills/` do repositório; o [doc 21 §4](21-qualidade-de-codigo-sonarqube-e-regras.md#4-skills-preventivas-para-agentes-de-ia) já esclarece essa distinção.
- **TOK-4 📋 `verify:push` pesado:** todo push roda build web, Playwright, auditoria de UI e build Docker, mesmo mudando só a API ou só docs, e o CI repete tudo. Proposta: usar o mesmo `scripts/ci-changed-areas.mjs` no pre-push para rodar só a área mexida.

## Qualidade

- **QG-1 ❓ Teto do Sonar:** em 2026-12-20 (`docs/33`/`docs/34`), `npm run audit:sonar:loc` chegou a **`49.598 / 49.600`** antes da remoção dos shims e código morto (`ensureBucketsExist`), muito acima dos `44.803 / 47.500` de 2026-12-10. Opções com prós/contras em [`docs/34-plano-prevencao-defeitos-ia.md`](34-plano-prevencao-defeitos-ia.md#5-decisões-do-responsável).
- **Desempenho do mundo:** `MEL-27` (laboratório `PerfHUD` + `perf:world`) e `MEL-26` (Fases 1–5 do [doc 29](29-plano-desempenho-do-mundo-3d.md)) concluídos em `2026-12-13` (restam `MEL-28` e `MEL-29`).

## Auditoria externa de 2026-12 (74 achados)

> Auditoria de código feita com o Antigravity e conferida contra a `main` em 2026-12-18, às 01:00 UTC (commit `8bb7bf9`, merge do #72). Nessa hora os PRs #70 e #73 a #77 ainda estavam abertos; quando forem mergeados, os itens da tabela "Em PR aberto" passam para "Corrigido na `main`". A gravidade é a leitura de 2026-12-18, não a da auditoria.

**Resumo:** 20 corrigidos na `main`, 8 em PR aberto, 35 abertos e 11 errados, desatualizados ou mantidos de propósito. Os 6 críticos já estão na `main`: bypass do 2FA (#60), proxy WebSocket (#65), ordem do limitador de taxa (#62), stores sem limpeza no logout (#63), vazamento de VRAM (#66) e CI pulado no merge (#72).

### Corrigido na `main` (20)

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

### Em PR aberto (8)

| Achado | Gravidade | PR |
| :-- | :-: | :-- |
| Enumeração de contas e passkeys em `passkeys/login/options` | Média | #70 (ID falso fixo por e-mail) |
| Falta `@@unique([accountId, provider])` e o `P2002` vira 500 | Média | #74 (o Neon não tem duplicados, conferido em 2026-12-17) |
| Índices faltando em `RefreshToken`, `OutboxEvent` e `Book.authorCharacterId` | Média | #74 |
| WebSocket sem Redis adapter para várias réplicas | Média | #75 (desligado por padrão) |
| Rota duplicada `/api/v1/system/telemetry`, com guarda mais fraca e sem MFA | Média | #76 |
| Devkit com indexação RAG no boot da API de produção | Média | #77 (desliga por padrão; o código do RAG não muda) |
| Tópico Kafka `WORLD_PRESENCE` publicado sem consumidor | Baixa | #76 |
| 20 MB de modelos 3D dentro da imagem Docker da API | Baixa | #77 |

### Ainda aberto (35)

| Achado | Gravidade | Evidência |
| :-- | :-: | :-- |
| Sockets do mundo não caem no logout, na redefinição de senha nem na exclusão LGPD | Alta | Nenhum `disconnectSockets` em `apps/api/src/modules` |
| HUD do sandbox: `I`, `J` e `1`–`6` agem com o mundo minimizado; o ledger chama `showModal` fora do DOM | Alta | `sandbox-hud.component.ts`, `hud-ledger-dialog.component.ts` |
| Corrida entre `unlinkGoogle` e `deletePasskey` pode deixar a conta sem nenhum método de login | Média | `google-account-linker.service.ts`; `passkey.repository.ts` não confere nada |
| Boot da API cai se o Kafka oscilar; `producerConnected` nunca volta a `false` | Média | `kafka.service.ts` |
| LGPD não limpa chaves auxiliares do Redis; falha do Redis depois do delete deixa sessões e não grava o `AuditLog` | Média | `account-gdpr.service.ts` |
| Corrida no limite de rascunhos de livro | Média | `book.repository.ts` (sem `FOR UPDATE`) |
| `/health/ready` abre uma conexão Kafka Admin a cada sonda | Média | `infra-probes.service.ts` chama `kafka.service.ts` |
| 183 MB de binários no Git sem LFS (157 MB de MP3) | Média | `apps/web/public`, sem `.gitattributes` (ver REP-1 e REP-2) |
| E2E da API e Playwright rodam sobre BFF mockado; 6 arquivos citados seguem sem spec | Média | `redis.service`, `prisma.service`, `google-oidc.verifier`, `admin.repository`, `devkit-rag.repository`, renderer do holograma |
| Consumer group único `covenant-world-ticker` (só pesa com 2 ou mais réplicas) | Baixa | `world-events.consumer.ts` |
| Dois `world:join` concorrentes | Baixa | `world-sync.gateway.ts` |
| `EngineInstrumentation` e timer de 250 ms sempre ligados | Baixa | `world-perf.store.ts`, `world-perf-probe.ts` |
| Jobs cancelados ficam na fila do pool de geração | Baixa | `world-gen.pool.ts` |
| Streamer de chunks e grama varrem tudo a cada quadro | Baixa | `world-chunk-streamer.ts` |
| Havok liga no estúdio em tela cheia sem nenhum corpo físico | Baixa | `character-avatar-preview.component.ts` |
| Arquivos acima de 300 linhas (6 na API, vários na web) | Baixa | Parte em #78 e #83 (`MEL-41`) |
| `core/engine-ports` importa renderers de `features/` | Baixa | `avatar-stage.port.ts`, `world-sandbox.port.ts` (import dinâmico) |
| APIs privadas do Babylon | Baixa | `world-far-terrain.ts`, `world-perf-probe.ts` |
| `catch {}` sem log no OAuth | Baixa | `google-oauth.controller.ts`, `google-oidc.verifier.ts` |
| `isTypingTarget` copiado 3 vezes | Baixa | launcher do Atlas, `chibi-keyboard-input.ts`, HUD do sandbox |
| Stores usando `document` global | Baixa | `privacy-consent.store.ts`, `quality.store.ts` |
| `getOverviewStats` dispara 14 queries | Baixa | `admin.repository.ts` |
| Busca de usuários com `ILIKE '%q%'` sem índice trigram | Baixa | `admin.repository.ts` |
| Scripts Blender `.mjs` importam pacotes não declarados | Baixa | `hero-reorder-joints.mjs`, `hero-tripo-rig-pack.mjs` |
| `instalar-runner-wsl.sh` baixa e executa script com `curl` direto no `bash` | Baixa | `scripts/runner-local/` |
| `assets/krita-imagens/` citado, mas inexistente | Baixa | Docs corrigidos no PR de alinhamento dos docs; `ci.yml`, `docs-gate.yml` e `ci-changed-areas.mjs` ficam com o PR que apaga a pasta |
| `docs/10` contradiz o código (`/health/live` no deploy, timeout de 15 s, 3 tópicos) | Baixa | Corrigido no PR de alinhamento dos docs |
| `docs/31` desatualizado (CI-3, contagem de linhas) | Baixa | Atualizado neste PR |
| `AuthService.purgeExpiredTokensAndEvents` só usado em spec | Baixa | `auth.service.ts` |
| `CharacterAvatar.animate` sem chamada | Baixa | `character-avatar.assembler.ts` |
| Picking `selectable` sem nenhuma malha marcada | Baixa | `chibi-follow-camera.ts` |
| `buildTerrainSurface`, `tileHeightGrid` e `groundCoverAt` só usados em testes | Baixa | `world-sandbox` |
| ~24 exports usados só no próprio arquivo | Baixa | `world-sandbox`, stores, `shared` |
| `pickBiome`, `hexCorner` e `hexNeighbor` só usados em testes | Baixa | `packages/shared/src/domain` |
| Versões diferentes do Prettier | Baixa | API `3.4.2`, web `3.8.1` |

### Errado, desatualizado ou mantido de propósito (11)

| Achado | Situação | Por quê |
| :-- | :-: | :-- |
| `secure: true` fixo nos cookies | De propósito | O #68 mudou e o #71 voltou: o gate `MEL-16` exige o literal e `localhost` aceita cookie `Secure` |
| `process.env` lido fora do `ConfigService` | Errado hoje | Nenhuma leitura fora de `apps/api/src/config` |
| `testcontainers` sem uso | Errado | `apps/api/test/integration-containers.helper.ts` importa direto |
| `tslib` sem uso | Errado | `apps/web/tsconfig.json` tem `importHelpers: true` |
| Ciclo `character-kit` ↔ `character-kit-choices` | Exagerado | Um lado é `import type`, que some no build |
| Referências velhas no `ShadowGenerator` da praça | Duvidoso | O `dispose` do Babylon tira a malha das listas de sombra; `recycled` é limpo em `world-scenery-batcher.view.ts` |
| Falta índice em `nextRetryAt` | Contestado | O índice parcial `idx_outbox_pending` com `LIMIT` já serve (ver #74) |
| Scripts Blender órfãos | Exagerado | São ferramentas manuais citadas em `docs/14` e `docs/28` |
| Regras triplicadas em `.agents/`, `.claude/` e `.gemini/` | De propósito | Uma pasta por ferramenta de IA (ver REP-3) |
| Hooks de áudio e `canEditBook`/`canSignBook`/`canPublishBook` sem uso | De propósito | API planejada, mantida no #69 |
| `world-sandbox/services` fragmentado | Decisão | Hoje tem 101 arquivos; os splits contra o teto de linhas aumentaram esse número |

### Próximos passos

- **Dá para corrigir sem decisão:** derrubar os sockets do mundo no logout, na redefinição de senha e na exclusão LGPD; proteger os atalhos do HUD do sandbox; travar a `Account` com `FOR UPDATE` ao remover passkey ou desvincular o Google; travar o limite de rascunhos de livro; não derrubar o boot quando o Kafka oscila e reconectar o producer; limpar as chaves auxiliares na exclusão LGPD; cache curto no `/health/ready`; tirar da fila os jobs cancelados do pool de geração; limpar o código morto listado acima.
- **❓ Precisam de decisão do Rodrigo:** timer de GPU do `PerfHUD` (alimenta a telemetria da sessão), consumer group do world ticker (depende do #75), MP3 fora do Git (REP-1 e REP-2) e dependências novas para os scripts Blender.
