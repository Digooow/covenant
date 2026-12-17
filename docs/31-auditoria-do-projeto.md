# 31 — Auditoria do Projeto (custos, gargalos, tokens e infraestrutura)

> Auditoria feita em 2026-12-10, depois do susto com os minutos do GitHub Actions. Objetivo: achar tudo que gasta dinheiro, tempo ou tokens à toa e corrigir o que der sem risco. Cada item tem severidade, evidência, economia estimada e situação.
>
> **Severidade:** 🔴 Alta (custo real ou risco de queda) · 🟠 Média · 🟢 Baixa.
> **Situação:** ✅ Corrigido neste PR · ✔️ Já corrigido antes · ❓ Decisão do Rodrigo · 📋 Pendente (dá para fazer depois, sem decisão).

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
| CI-3 | Deploy não espera o CI | 🟠 | Evita publicar código quebrado | ❓ |
| CI-4 | Pushes diretos na `main` | 🟠 | 48 de 57 pushes na `main` falharam no CI | ❓ |
| CI-5 | `npm ci` repetido em 3–4 jobs (~50 s cada) | 🟢 | ~2–3 min por PR | 📋 |
| CI-6 | SBOM e testes unitários de todas as áreas em todo PR | 🟢 | ~0,5–1 min por PR | 📋 |
| REP-1 | 38 músicas MP3 a 320 kbps (150 MB) | 🔴 | ~100 MB a menos no site e no Git; jogador no celular baixa ~70% menos | ❓ |
| REP-2 | Histórico do Git com 69 MB de arquivos já apagados | 🟢 | Clone mais rápido | ❓ |
| REP-3 | Skills triplicadas em `.claude/`, `.agents/`, `.gemini/` | 🟢 | Menos edição em 3 lugares | 📋 |
| TOK-1 | `docs/14` com ~95 KB após compactação das tabelas (antes 665 KB); histórico anual ainda extenso | 🟠 | ~140 mil tokens economizados vs. antes; ainda pode ser enxugado para resumo | ✅ Compactado |
| TOK-2 | Leitura obrigatória de CLAUDE (14,7 KB) + AGENTS (14,0 KB) + ARCHITECTURE (27,6 KB) | 🟠 | ~14 mil tokens por thread | ❓ |
| TOK-3 | AGENTS/ARCHITECTURE/doc 21 citam skills `sonarqube-*` (existem no nível global do agente, não no repo) | 🟢 | Documentação esclarecida no doc 21 | ✅ Esclarecido |
| TOK-4 | `verify:push` roda tudo (build, Playwright, Docker) em todo push | 🟠 | Vários minutos por push nas threads | 📋 |
| QG-1 | Sonar Free: 44.803 linhas de 47.500 do teto local (`**/*.html` já excluído) | 🟠 | Sobram 2.697 linhas | ❓ |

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
- **CI-3 ❓ Deploy sem esperar CI:** hoje publica mesmo com o CI vermelho. Ligar o portão bloqueia deploys enquanto a `main` estiver vermelha.
- **CI-4 ❓ Pushes diretos na `main`:** os commits grandes feitos direto na `main` rodam o CI inteiro e o deploy, e foram a maior parte das falhas. Opção: sempre via PR (ou proteção de branch).
- **CI-5 📋:** cachear `node_modules` pelo hash do `package-lock.json` e pular o `npm ci` quando bater (~1,2 GB; ganho real precisa ser medido).
- **CI-6 📋:** gerar o SBOM só na `main`/semanal e pular os testes unitários da área que não mudou.

## Repositório e assets

- **REP-1 ❓ Músicas pesadas:** 38 faixas MP3 a 320 kbps (~4 MB cada, 150 MB no total). Convertendo para Opus/OGG a 96–128 kbps ficam ~1,2–1,5 MB cada, sem diferença audível em música de fundo. O jogador no celular baixa ~70% menos e o Git para de crescer 4 MB a cada troca de faixa. Mexe em `apps/web/public/assets/`, então precisa do OK.
- **REP-2 ❓ Histórico:** `.git` tem 231 MB, 69 MB deles de arquivos já apagados (ex.: `espadachim01.png` com 11 MB). Limpar exige reescrever o histórico (destrutivo); não recomendo agora. Para o futuro, Git LFS para áudio e artes grandes.
- **REP-3 📋 Skills triplicadas:** as mesmas skills em `.claude/`, `.agents/` e `.gemini/` (~1,5 MB). Um script de sincronização evitaria editar 3 cópias à mão.

## Tokens e fluxo das threads

- **TOK-1 ✅ `docs/14` compactado:** tinha crescido até `664,7 KB` devido ao padding de tabelas; foi compactado para `~95 KB` mantendo o changelog íntegro. Se continuar crescendo, mover o histórico de 2026 para `docs/14-arquivo-2026.md` reduz para ~10 KB.
- **TOK-2 ❓ Leitura obrigatória:** `CLAUDE.md` (`14,7 KB`, carregado automaticamente), `AGENTS.md` (`14,0 KB`) e `ARCHITECTURE.md` (`27,6 KB`) somam `~56 KB` (`~14 mil` tokens por thread). Proposta: `CLAUDE.md` curto como índice, `AGENTS.md` como único livro de regras e exemplos longos lidos só sob demanda.
- **TOK-3 ✅ Skills globais:** `sonarqube-clean-code` e `sonarqube-quality-gate` residem no perfil global do agente (`~/.gemini/config/skills/`), não em `.agents/skills/` do repositório; o [doc 21 §4](21-qualidade-de-codigo-sonarqube-e-regras.md#4-skills-preventivas-para-agentes-de-ia) já esclarece essa distinção.
- **TOK-4 📋 `verify:push` pesado:** todo push roda build web, Playwright, auditoria de UI e build Docker, mesmo mudando só a API ou só docs, e o CI repete tudo. Proposta: usar o mesmo `scripts/ci-changed-areas.mjs` no pre-push para rodar só a área mexida.

## Qualidade

- **QG-1 ❓ Teto do Sonar:** `npm run audit:sonar:loc` estima **`44.803` linhas** (`ts=44796, mts=7`), contra `47.500` do teto local (`50.000` do Sonar Free privado). Sobram **`2.697` linhas** após a exclusão de `**/*.html` (coberta localmente pelo `checkHtmlParity`). Opções quando chegar perto do teto: tornar o repositório público (Sonar sem limite), plano pago ou excluir testes/e2e da análise.
- **Desempenho do mundo:** `MEL-27` (laboratório `PerfHUD` + `perf:world`) e `MEL-26` (Fases 1–5 do [doc 29](29-plano-desempenho-do-mundo-3d.md)) concluídos em `2026-12-13` (restam `MEL-28` e `MEL-29`).
