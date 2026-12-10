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
| INF-4 | Sonda `/health/ready` toca Postgres e Redis | 🟠 | Até ~260 mil comandos Redis/mês se a Azure sondar a cada 10 s | ❓ |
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
| TOK-1 | `docs/14` com 356 KB (~90 mil tokens) e regra de editar em toda mudança | 🔴 | Dezenas de milhares de tokens por thread | ❓ |
| TOK-2 | Leitura obrigatória de CLAUDE + AGENTS + ARCHITECTURE (~52 KB) | 🟠 | ~13–15 mil tokens por thread | ❓ |
| TOK-3 | AGENTS/ARCHITECTURE/doc 21 citam skills que não existem | 🟠 | Agentes procuram skills inexistentes | 📋 |
| TOK-4 | `verify:push` roda tudo (build, Playwright, Docker) em todo push | 🟠 | Vários minutos por push nas threads | 📋 |
| QG-1 | Sonar Free: 43,7 mil linhas de 47,5 mil do teto local | 🟠 | Sobra ~3,8 mil linhas | ❓ |

## Infraestrutura

### INF-1 — Outbox acordando o banco 24h por dia 🔴 ✅

- **Evidência:** `OutboxRelayService` consultava `OutboxEvent` a cada 750 ms mesmo sem ninguém usando o site (~3,4 milhões de consultas por mês). O Neon só desliga o computador depois de 5 min sem atividade, então nunca desligava. O plano grátis do Neon dá 100 CU-h por mês (~400 h a 0,25 CU); um mês tem 730 h, então o banco seria suspenso perto do dia 17 até o mês seguinte. Também mantinha a réplica da Azure acima do limite de "ociosa" (0,01 vCPU), cobrando na tarifa ativa.
- **Correção:** `OutboxPollSchedule` mantém 750 ms enquanto há tráfego (janela de 60 s após qualquer requisição HTTP, fora `/health`) e, sem tráfego, dobra o intervalo até 10 min. O `OutboxActivityMiddleware` acorda o relay na hora quando chega uma requisição, então o e-mail de OTP continua saindo em menos de 1 s.
- **Falta:** conferir no painel do Neon (Usage → Compute) se as horas caem nos dias seguintes. Se a Azure sondar `/health/ready`, ver INF-4.

### INF-2 — Azure Container Apps sempre ligado 🔴 ❓

- **Evidência:** `docs/10` registra `minReplicas=1`. A Azure dá 180 mil vCPU-s e 360 mil GiB-s grátis por mês; uma réplica de 0,5 vCPU / 1 GiB ligada o mês todo usa ~1,3 milhão vCPU-s e ~2,6 milhões GiB-s. Parada (ociosa) custa por volta de US$ 10/mês; em tarifa ativa (Kafka e polling deixam a CPU acima de 0,01) chega perto de US$ 35/mês, tirado dos US$ 100 do Azure for Students.
- **Opções:** (a) `minReplicas=0`: custo quase zero sem jogadores, mas a primeira visita espera a API subir (~10–20 s) e o Kafka reconecta; (b) manter 1 e reduzir CPU/memória ao mínimo; (c) manter como está.
- **Precisa:** o Rodrigo conferir em Azure → Cost Management quanto do crédito já foi e o tamanho da réplica.

### INF-3 — Nenhum alerta de cota 🔴 ❓

- **Evidência:** o gasto do Actions só foi notado com 90% da cota. Não há alerta configurado em nenhum painel (não é algo que o código veja).
- **Recomendação (10 min no navegador):** GitHub → Billing → limite de gasto US$ 0 e e-mail em 75%/90%; Azure → Cost Management → Budget com alerta em 50% e 80% do crédito; Neon, Upstash e Aiven → e-mails de uso; Resend → alerta de cota.

### INF-4 — Sonda de prontidão gastando banco e Redis 🟠 ❓

- **Evidência:** `/health/ready` roda `SELECT 1` no Postgres e `PING` no Redis. Se a Azure estiver sondando esse caminho a cada 10 s, o Neon nunca dorme e são ~260 mil comandos Redis por mês (metade da cota grátis do Upstash).
- **Recomendação:** apontar as sondas de liveness e readiness da Azure para `/health/live` (não toca em nada) e usar `/health/ready` só para diagnóstico manual. Precisa de acesso à Azure.

### INF-5 — Presença do mundo no Redis a cada 500 ms 🟠 ❓

- **Evidência:** `WORLD_SYNC_LIMITS.PRESENCE_PERSIST_INTERVAL_MS = 500`. Cada jogador andando grava pelo menos 2 vezes por segundo (7.200+/h). Com 500 mil comandos grátis por mês, isso cobre ~70 h de um jogador andando, menos com vários.
- **Opções:** subir para 2 s (o TTL de presença é 45 s, então não muda a sensação), ou ativar o pay-as-you-go do Upstash (US$ 0,20 a cada 100 mil comandos). Mexe no jogo multiplayer, por isso fica para decisão.

### INF-6 — Música dentro da imagem da API 🟠 ✅

- **Evidência:** o `api.Dockerfile` copia `apps/web/public/assets/game`, que tem 150 MB de MP3. A API só usa modelos e texturas (Devkit/MCP), nunca o áudio.
- **Correção:** `.dockerignore` exclui `apps/web/public/assets/game/audio`. Teste em `scripts/ci-workflow-budget.spec.mjs`.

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

- **TOK-1 ❓ `docs/14` gigante:** 356 KB em 74 linhas (há linhas de 12 KB). O `AGENTS.md` manda atualizar esse arquivo em toda mudança, então cada thread lê e reescreve um pedaço enorme. Proposta: `docs/14` com só o estado atual (até ~10 KB, uma linha por marco) e o histórico movido para `docs/14-arquivo-2026.md`, que ninguém precisa ler no dia a dia.
- **TOK-2 ❓ Leitura obrigatória:** CLAUDE.md (13 KB, já carregado automaticamente), AGENTS.md (13 KB) e ARCHITECTURE.md (26 KB) somam ~13–15 mil tokens por thread, com muito texto repetido entre eles. Proposta: CLAUDE.md curto como índice, AGENTS.md como único livro de regras, e os exemplos longos de código do ARCHITECTURE lidos só quando a tarefa é de código.
- **TOK-3 📋 Skills fantasmas:** `sonarqube-clean-code` e `sonarqube-quality-gate` são citadas no AGENTS, ARCHITECTURE e doc 21, mas não existem no repositório. Trocar as citações pelo doc 21.
- **TOK-4 📋 `verify:push` pesado:** todo push roda build web, Playwright, auditoria de UI e build Docker, mesmo mudando só a API ou só docs, e o CI repete tudo. Proposta: usar o mesmo `scripts/ci-changed-areas.mjs` no pre-push para rodar só a área mexida.

## Qualidade

- **QG-1 ❓ Teto do Sonar:** `npm run audit:sonar:loc` estima 43.684 linhas, contra 47,5 mil do teto local (50 mil do Sonar Free privado). Sobram ~3,8 mil linhas, cerca de 3–4 features médias. Opções quando chegar perto: repositório público (Sonar sem teto), plano pago, ou excluir testes/e2e da análise.
- **Desempenho do mundo:** já catalogado em [29](29-plano-desempenho-do-mundo-3d.md) (MEL-27 e MEL-26 no topo da fila).
