# Covenant — Regras Inegociáveis do Repositório

Diretrizes aplicadas a todo agente ou subagente atuando neste workspace (precedência máxima no projeto). **Regra de Precedência Absoluta (`P0-CI`):** as regras de **CI/CD, SonarQube, qualidade estática e segurança de pipeline** em [docs/21-qualidade-de-codigo-sonarqube-e-regras.md](docs/21-qualidade-de-codigo-sonarqube-e-regras.md) têm **Prioridade 0** e vêm sempre à frente de todas as demais demandas. O contrato normativo detalhado de arquitetura, padrões de código e combate a _AI slop_ está documentado em [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), e a fila de melhorias, correções e features de produto vive em [docs/00-fila-prioritaria-melhorias.md](docs/00-fila-prioritaria-melhorias.md).

---

## Plataforma Oficial Ativa: Desktop (Unreal Engine 5.9 + C++20) — Versão Web 3D Descontinuada (`ADR-0003`)

- **Decisão vinculante de 2026-12-28** ([`docs/adr/0003-migracao-desktop-unreal-engine-cpp.md`](docs/adr/0003-migracao-desktop-unreal-engine-cpp.md), [`docs/43-plano-migracao-unreal.md`](docs/43-plano-migracao-unreal.md) e [`.agents/rules/plataforma-desktop-unreal-cpp.md`](.agents/rules/plataforma-desktop-unreal-cpp.md)):
  - O jogo agora é **Desktop em Unreal Engine 5.9** (Windows, DirectX 12, **C++20**, Chaos, **Slate em C++**, MetaSounds) + **servidor do mundo em C# / .NET 10** (`C:\covenant-jogo`, repositório privado `covenant-jogo`).
  - A **versão Web 3D** (`apps/web/src/app/features/world-sandbox/`, **Babylon.js 9**, **Havok WASM**, shaders GLSL/WGSL, `gpu-world/`, `vista/`, `sky-lab/` e `combat-arena/`) foi **DESCONTINUADA e CONGELADA**.
  - **PROIBIDO** propor, priorizar ou implementar melhorias, correções visuais, otimizações GPU/WebGPU ou novas features em **Babylon.js** ou **TypeScript de cliente 3D**.
  - **Código existente mantido apenas como referência:** não apague `world-sandbox/` nem os arquivos TS/Babylon.js antes da Etapa 6 do [`doc 43`](docs/43-plano-migracao-unreal.md) — eles existem exclusivamente para guiar a refatoração/migração em C++ / C# / Unreal Engine, gerar vetores de teste e alimentar o gerador offline.
  - **Permanece em TypeScript neste repositório:** API NestJS (contas, personagem, inventário, criação, livros, admin, notificações, clima e futuro chat), gerador offline (`packages/shared/src/domain/world-*.ts`), GDDs/docs e futuro portal web de gerenciamento e chat sem 3D.

---

## 0. Prioridade Máxima Absoluta: Regras de CI/CD & Portão SonarQube (Sempre à Frente do Resto)

1. **Precedência `P0-CI`:**
   - Conformidade integral com o pipeline [`.github/workflows/ci.yml`](.github/workflows/ci.yml) e com o portão **SonarQube** (`0` issues em aberto de qualquer severidade — inclusive `MINOR`/`INFO` —, `0` Security Hotspots `TO_REVIEW` e `0%` de duplicação CPD), além de `npm run audit:sonar:local`, `npm run format:check`, `npm run typecheck`, testes e verificações de segurança (`Gitleaks`, `npm audit`, `CodeQL`, `Trivy`), **precede toda e qualquer feature, melhoria visual, refatoração ou item da fila prioritária**.
   - Se houver **qualquer** issue aberta no SonarCloud ou falha no CI/CD, sua resolução interrompe e antecede imediatamente qualquer outra tarefa.
2. **Skills Preventivas, Git Hooks & Portão Pré-Commit / Pré-Push Obrigatório:**
   - Durante a escrita e refatoração de código TS/JS, HTML/Angular e CSS/SCSS, consulte e aplique proativamente a skill **`sonarqube-clean-code`** e o catálogo [docs/21-qualidade-de-codigo-sonarqube-e-regras.md](docs/21-qualidade-de-codigo-sonarqube-e-regras.md) para aprovação de primeira.
   - Os hooks versionados em [`.githooks/pre-commit`](.githooks/pre-commit) e [`.githooks/pre-push`](.githooks/pre-push) (ativados automaticamente via `prepare` resiliente a builds Docker sem `scripts/` -> [`scripts/setup-git-hooks.mjs`](scripts/setup-git-hooks.mjs)) executam `npm run verify:commit` ([`scripts/verify-commit-fast.mjs`](scripts/verify-commit-fast.mjs): checagem rápida pré-commit em ~1–3s com `audit:secrets`, paridade Sonar/Prettier e CPD Type-2 nos arquivos _staged_ + `audit:prisma` condicional) e `npm run verify:push` ([`scripts/run-verify-suite.mjs`](scripts/run-verify-suite.mjs) `--mode=push`: execução paralela por ondas com paridade completa de CI — `audit:secrets`, `audit:boundaries`, `audit:sonar:loc`, `audit:prisma`, `format:check`, `audit:deps`, `build:shared`, `build:mcp`, `typecheck:*`, `lint:*`, `audit:duplication`, `test:quality-gates`, `test:unit:*`, `test:e2e:api`, `build:api`, `build:web`, `audit:ui`, `test:e2e:web` e `audit:docker`, com cache por _tree SHA_ limpo; o `npm test` local executa `--mode=test` com todos os portões estáticos + testes unitários em paralelo). Antes de qualquer `git push`, execute obrigatoriamente `npm run verify:push` e `npm run audit:sonar` (skill `sonarqube-quality-gate`).
3. **Regra "Nunca Falhar Duas Vezes" (Regressão de Pipeline):**
   - Toda falha nova capturada no SonarCloud, ESLint, Prettier, Docker build, UI Gate, E2E ou CI/CD **DEVE**, na mesma correção, ganhar uma verificação local preventiva ([`eslint.base.mjs`](eslint.base.mjs), [`scripts/sonar-parity-rules.mjs`](scripts/sonar-parity-rules.mjs), [`scripts/sonar-cpd-parity.mjs`](scripts/sonar-cpd-parity.mjs) ou [`scripts/ci-parity-checks.mjs`](scripts/ci-parity-checks.mjs)) **e** um caso de teste de regressão em [`scripts/quality-gate.spec.mjs`](scripts/quality-gate.spec.mjs) (`npm run test:quality-gates`), garantindo que o mesmo erro nunca volte a falhar após commit/push.
4. **Entrega Contínua Automática (`git commit` + `git push` ou Pull Request):**
   - Toda entrega concluída que altere arquivos versionados (código, configuração, regras, skills ou documentação) e passe nos portões `P0-CI` (`npm run verify:push` + `npm run audit:sonar` quando configurado) **DEVE** ser encerrada automaticamente com **`git commit` atômico + `git push`** na branch ativa (ou `git push -u origin <branch>` + abertura/atualização de **Pull Request** via `gh pr create` quando em branch de feature), sem esperar um segundo pedido do usuário — disparando CI e deploy de imediato (skill [`covenant-entrega-continua`](.agents/skills/covenant-entrega-continua/SKILL.md) e regra [`.agents/rules/entrega-push-automatico.md`](.agents/rules/entrega-push-automatico.md)).
   - **Travas obrigatórias:** nunca usar `--no-verify` nem `git push --force` em `main`; nunca incluir `.env` ou alterações fora do escopo; após publicar, rodar `npm run audit:ci` e informar commit, branch/PR e status dos workflows. Exceção única: pedido explícito do usuário para manter alterações apenas locais ou bloqueio real de portão `P0-CI`.

---

## 1. Regra Zero de UI & Fidelidade Visual

1. **Nenhuma substituição ou simplificação silenciosa:**
   - **NUNCA** substitua, simplifique ou redesenhe um componente, tela, animação 3D, textura ou fluxo visual existente sem **validação prévia explícita do usuário**.
   - A referência visual do Covenant vive integralmente em `apps/web/src/app/features/` (tela inicial, Hub, Estúdio de Personagem em Babylon.js 9 + Havok WASM, Agente Devkit) e `apps/web/src/styles/` (`_tokens.scss` exclusivamente com tokens `--game-*`). Preserve geometria, materiais, iluminação e física 3D — nunca crie versões genéricas reduzidas.
   - **Nota `ADR-0003` (2026-12-28):** `apps/web/src/app/features/world-sandbox/` e o uso de Babylon.js no mundo 3D são **referência congelada** da fase Web descontinuada; o novo cliente 3D e seu HUD nascem em **Unreal Engine 5.9 + C++20 / Slate em C++** ([`docs/43-plano-migracao-unreal.md`](docs/43-plano-migracao-unreal.md)).
2. **Conferência visual real obrigatória (Antes × Depois):**
   - Nenhuma alteração de interface pode ser declarada como "pronta" antes de passar por **comparação visual real no navegador** (Desktop `1440×900` e Mobile `375×812`), comparando estado anterior/referência × estado atual, com **zero erros no console**, **zero falhas de rede inesperadas** e **zero overflow horizontal**.

---

## 2. Proteção do que Já Está Feito & Zero Duplicação

1. **Preservação de Assets & Fronteira Anti-IP:**
   - Mantenha `art-source/` (fora do Git) e `apps/web/public/assets/` intactos salvo solicitação explícita; todos os assets do jogo devem passar pelo portão `npm run assets:gate` (`PALETTE ATLAS-82`).
   - **Assets 3D do mundo: leves e baratos agora, originais guardados.** A web só recebe o que roda bem do `lite` ao `ultra` (medido no `PerfHUD`); cada modelo sai do Blender com LODs e texturas para `ultra`, `balanced`, celular e `lite` desde o primeiro dia; o arquivo original da IA fica em `art-source/` para remaster futuro. Cenário é produzido do jeito mais barato (sem texturas 4K/8K); só personagens têm malha modular e custo maior. Orçamentos, estilo e regra de créditos de IA em [docs/30-guia-de-estilo-do-mundo.md](docs/30-guia-de-estilo-do-mundo.md).
   - O gate `npm run audit:boundaries` deve retornar **0 violações** (nenhuma dependência ou nomenclatura de terceiros no repositório).
2. **Inspeção antes de criar & DRY real (Type-1 & Type-2):**
   - Antes de escrever novo código, verifique o que já existe em `packages/shared`, `apps/mcp`, `apps/api` e `apps/web`.
   - Contratos Zod, schemas de eventos e regras de domínio ficam em `@covenant/shared` — nunca duplique schemas, tipos, constantes ou componentes entre front-end e back-end.
   - Evite também clones **Type-2 (literais normalizados)**: nunca escreva arrays com `>= 5` objetos literais de mesma estrutura e strings distintas (use tuplas + `.map(...)` ou _factories_ tipadas), nem repita handlers/mappers variando apenas strings.
   - Nunca remova ou degrade comportamento já testado ao implementar uma nova etapa; valide com lint, `typecheck`, `audit:duplication`, `test:quality-gates`, testes unitários, E2E e build após a última edição.
3. **Portão SonarQube & Zero Duplicação Pré-Push:**
   - Aplicado com **precedência absoluta (`P0-CI`)** conforme a **Seção 0** e [docs/21-qualidade-de-codigo-sonarqube-e-regras.md](docs/21-qualidade-de-codigo-sonarqube-e-regras.md): tolerância zero para qualquer issue, Security Hotspot `TO_REVIEW` ou duplicação Type-1/Type-2 antes de qualquer entrega ou `git push`.

---

## 3. Princípios SOLID, Clean Code & Concorrência Distribuída (Padrão Big Tech)

Todo código novo ou refatorado neste repositório DEVE obedecer estritamente aos 5 princípios **SOLID** e às travas anti-corrida aprendidas na auditoria:

1. **S — Single Responsibility Principle (SRP):**
   - Limite de coesão: **Services/Stores até ~300 linhas** e **Componentes UI até ~150–200 linhas**. Proibido criar "God Services" que misturam autenticação, gestão de sessão, OTP, LGPD e publicação Outbox no mesmo arquivo.
2. **O — Open/Closed Principle (OCP):**
   - Novos provedores de notificação, autenticação ou métodos MFA devem ser adicionados por extensão/registro de estratégias, evitando cadeias crescentes de `if/switch`.
3. **L — Liskov Substitution Principle (LSP):**
   - Subtipos, adaptadores de transporte (`MailService`, storages) e mocks/fakes de teste devem preservar integralmente as invariantes e assinaturas do contrato base.
4. **I — Interface Segregation Principle (ISP):**
   - Exponha interfaces enxutas por caso de uso (ex.: contratos separados de leitura/emissão de sessão vs. recuperação de senha), sem forçar consumidores a depender de métodos não utilizados.
5. **D — Dependency Inversion Principle (DIP):**
   - Domínio e Services/Stores dependem de abstrações (não de APIs concretas de navegador/DOM ou detalhes internos de infra). Proibido usar `document.querySelector` / `document.querySelectorAll` dentro de services/stores de estado Angular — use diretivas declarativas e `viewChild`.
6. **Travas Obrigatórias Anti-Race Condition (Concorrência & Estado):**
   - **Zero efeito externo pré-constraint:** nunca grave ou apague chaves no Redis (ex.: OTP) antes de o `INSERT`/`UPDATE` com constraint `UNIQUE` no PostgreSQL confirmar sucesso; erros `P2002` jamais podem apagar estado pertencente a outro usuário.
   - **Zero TOCTOU em contadores de segurança:** contadores de tentativas/bloqueio (login, OTP, MFA, rate limit) DEVEM ser incrementados atomicamente no Redis via `INCR` + `EXPIRE` (Lua script), nunca por leitura seguida de escrita (`get` + `set`).
   - **Rollback de idempotência em consumidores Kafka:** nunca mantenha lock `SET NX` gravado quando o efeito colateral (envio de e-mail, persistência ou broadcast) lançar exceção transiente; libere o lock no `catch` antes de relançar para retry/DLQ.
   - **Atomic Lease no Transactional Outbox:** `FOR UPDATE SKIP LOCKED` só tem validade dentro da transação; reivindique lotes com `UPDATE ... RETURNING` (lease em `processedAt`) para evitar processamento duplicado entre réplicas concorrentes.
7. **Shift-Left, SoC & Repositórios Isolados ([docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)):**
   - **Controllers puros & Infraestrutura subordinada ao Domínio:** Controllers apenas validam entrada na borda (`ZodValidationPipe`), chamam Services de negócio e retornam status codes HTTP; nenhuma regra de negócio existe em Controllers.
   - **Repositórios Isolados:** consultas diretas via Prisma (`select`, joins `include`, transações) não devem poluir Services de negócio — isole o acesso a dados em Repositórios/Adaptadores dedicados.
   - **Backend Stateless & Arquivos em MinIO/S3:** sessões/OTPs/contadores transitórios vivem no Redis; texturas, retratos e saves pesados trafegam exclusivamente via URLs geradas no MinIO/S3 (`S3_BUCKET_ASSETS` / `S3_BUCKET_SAVES`), nunca armazenados como blobs no PostgreSQL.
8. **Performance SQL & Paginação Obrigatória (Zero N+1):**
   - **Tolerância zero para N+1:** buscas relacionais usam inclusões/joins nativos do Prisma em uma única ida ao banco, com projeção estrita (`select`) e índices planejados.
   - **Paginação desde a v1:** todo endpoint REST de listagem exige paginação obrigatória (`limit`/`offset` com teto validado no DTO, ou cursor/keyset para rankings/feeds).
9. **Clean Code Anti-AI Slop & Entregas Atômicas (Ciclos de 5 Prompts):**
   - **Nomenclatura Ubíqua & Zero Valores Mágicos:** reflita o domínio com precisão (proibido `dataHandler`, `processor`, `temp`); use Enums ou constantes tipadas.
   - **Early Returns:** proibido `if/else` em formato de flecha; valide erros no topo com _Guard Clauses_ e mantenha o caminho feliz em linha reta vertical no final da função.
   - **Atomicidade & Zero Boilerplate:** faça alterações enxutas, declarativas e focadas (suportando sessões curtas de até 5 prompts seguidos de `git commit` + `git push` ou Pull Request), sem código gerativo prolixo.

---

## 4. Sincronização Obrigatória de Documentação e `README.md`

1. **Documentação Viva no Mesmo Ciclo:**
   - **Toda** implementação de funcionalidade, refatoração estrutural/arquitetural, mudança de contratos/endpoints/scripts/testes/bundle ou remoção de código/arquivos no projeto **DEVE** atualizar, na mesma entrega, o [`README.md`](README.md), o [`docs/14-status-e-changelog-implementacao.md`](docs/14-status-e-changelog-implementacao.md) e **todos os guias temáticos impactados em [`docs/`](docs/)** (conferência cruzada obrigatória em [`docs/04`](docs/04-backend-nestjs-auth-e-seguranca.md), [`docs/06`](docs/06-cache-redis-e-eventos-kafka.md), [`docs/10`](docs/10-infraestrutura-docker-ci-cd-e-deploy.md) e [`docs/13`](docs/13-dossie-de-seguranca-e-blindagem.md)).
   - É proibido encerrar uma tarefa deixando tabelas de "lacunas abertas", diagramas ou descrições de fases antigas em contradição com o código atual, ou com `README.md`/`docs/` defasados em relação à árvore de arquivos, rotas HTTP/WS, métricas de testes/bundle, comandos CLI ou dívidas técnicas.
