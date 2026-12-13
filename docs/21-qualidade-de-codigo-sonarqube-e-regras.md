# 21 — Qualidade de Código, Regras SonarQube e Governança Preventiva

> **Documento normativo de qualidade estática do repositório (Prioridade 0 — `P0-CI`).** Complementa o [`AGENTS.md`](../AGENTS.md), o [Contrato de Qualidade (`ARCHITECTURE.md`)](ARCHITECTURE.md) e o [Dossiê de Segurança (`doc 13`)](13-dossie-de-seguranca-e-blindagem.md), consolidando as regras do **SonarQube / SonarCloud**, ESLint, CPD (`0%`), acessibilidade HTML/Angular, SCSS e segurança estática para aprovação **de primeira** no CI/CD.

---

## 0. Precedência Absoluta de CI/CD e Qualidade Estática (Prioridade 0)

As regras de **CI/CD, SonarQube Cloud, ESLint/SonarJS, Prettier, Typecheck, CPD `0%` e Segurança de Pipeline** possuem **prioridade máxima absoluta (`P0-CI`)** e **sempre vêm na frente de qualquer outra regra, feature, polimento visual, refatoração ou item da [Fila Prioritária](00-fila-prioritaria-melhorias.md) / [Roadmap](00-visao-geral-e-roadmap.md)**.

1. **P0-CI (Máxima Precedência):** Pipeline CI/CD verde ([`ci.yml`](../.github/workflows/ci.yml)) + SonarQube Gate `OK` (`0` issues de qualquer severidade, `0` Security Hotspots `TO_REVIEW`, `0%` duplicação) + `npm run audit:sonar:local` + `npm run typecheck` + `npm run format:check` + testes + segurança (`Gitleaks`, `npm audit`, `CodeQL`, `Trivy`).
2. **P0/P1 de Produto & UI:** Regra Zero de UI ([`AGENTS.md §1`](../AGENTS.md#1-regra-zero-de-ui--fidelidade-visual)) e [Fila Prioritária (`docs/00-fila-prioritaria-melhorias.md`)](00-fila-prioritaria-melhorias.md).
3. **Roadmap Geral:** Fases futuras ([`00-visao-geral-e-roadmap.md`](00-visao-geral-e-roadmap.md)).

> **Regra operacional de interrupção:** se existir **qualquer** issue aberta no SonarCloud ou falha no CI/CD, sua resolução interrompe e precede imediatamente qualquer outra tarefa em andamento. Nenhuma entrega pode ser declarada concluída nem enviada via `git push` sem o portão local aprovado (`npm run audit:sonar:local`) e o portão remoto zerado (`npm run audit:sonar`).

---

## 1. Política de Tolerância Zero

A régua padrão do Sonar ("Sonar way") tolera até `3%` de duplicação ou code smells leves em código legado. No **Covenant Engine**, a política é **tolerância zero** sobre todo o código-fonte (`apps/**` e `packages/**`):

| Critério | Meta Obrigatória | Onde é Bloqueante |
| :--- | :---: | :--- |
| **Quality Gate (SonarCloud)** | `OK` | `npm run audit:sonar` e job `sonarqube` ([`ci.yml`](../.github/workflows/ci.yml)) |
| **Issues em aberto (`resolved=false`)** | **`0`** (`BUG`, `VULNERABILITY`, `CODE_SMELL`, de `BLOCKER` a `INFO`) | `npm run audit:sonar` e job `sonarqube` |
| **Security Hotspots (`TO_REVIEW`)** | **`0`** | `npm run audit:sonar` e job `sonarqube` |
| **Duplicação de Código (CPD)** | **`0` linhas** e **`0` blocos** (`0.00%`) | `npm run audit:duplication` (`jscpd`) + `sonarqube` |
| **ESLint + SonarJS + Paridade Local** | **`0` erros e `0` warnings** (`--max-warnings=0`) | `npm run audit:sonar:local` e job `verify` |
| **Formatação e Tipagem** | `0` desvios Prettier / `0` erros `tsc --noEmit` | `npm run format:check`, `npm run typecheck` e job `verify` |
| **Linhas analisadas (plano Free privado, limite `50.000`)** | **`<= 47.500`** linhas de código estimadas (margem de 5%) | `npm run audit:sonar:loc` ([`sonar-loc-budget.mjs`](../scripts/sonar-loc-budget.mjs)) + `test:quality-gates` |

> **Proibido mascarar apontamentos:** não utilize `// NOSONAR`, `@SuppressWarnings`, `/* cpd-ignore */` ou supressões amplas de `eslint-disable` para esconder dívida real. Corrija na origem extraindo helpers, diretivas, componentes ou fixtures compartilhados.

---

## 2. Arquitetura de Defesa em 3 Camadas

```mermaid
flowchart LR
  C1["Camada 1: Autoria Preventiva<br/>Skills sonarqube-clean-code<br/>+ sonarqube-quality-gate<br/>+ AGENTS.md / ARCHITECTURE.md"] --> C2["Camada 2: Portão Local<br/>eslint.base.mjs + jscpd 0%<br/>+ runLocalSonarParityGate<br/>(npm run audit:sonar:local)"]
  C2 --> C3["Camada 3: Bloqueio CI/CD<br/>ci.yml: verify + sast (CodeQL)<br/>+ sonarqube (--mode=remote)"]

  classDef prevent fill:#10301f,stroke:#3ddc84,color:#fff
  classDef local fill:#1b2a4a,stroke:#6aa7ff,color:#fff
  classDef ci fill:#3a1020,stroke:#ff3b4e,color:#fff
  class C1 prevent
  class C2 local
  class C3 ci
```

1. **Camada 1 — Autoria Preventiva (Agentes de IA & Desenvolvedores):** consulta obrigatória à skill **`sonarqube-clean-code`** antes e durante a escrita/refatoração de código TypeScript, JavaScript, HTML/Angular e CSS/SCSS, somada à skill **`sonarqube-quality-gate`** antes de qualquer `git push`.
2. **Camada 2 — Portão Local + Git Hooks (`npm run verify:commit` / `npm test` / `npm run verify:push`):**
   - [`eslint.base.mjs`](../eslint.base.mjs) e [`eslint.config.mjs`](../eslint.config.mjs) ativam `no-duplicate-imports`, regras *type-aware* (`@typescript-eslint/no-floating-promises`, `require-await`, `prefer-includes`, `prefer-nullish-coalescing`, `prefer-optional-chain`, `prefer-readonly`, `no-base-to-string` com `{ checkUnknown: true }`) nos **4 workspaces** (`@covenant/shared`, `covenant-api`, `covenant-web`, `@covenant/mcp`), `lint:scripts` sobre `scripts/**/*.mjs` (incluindo `sonarjs/no-os-command-from-path`, `single-character-alternation`, `concise-regex`, `updated-loop-counter`, `regex-complexity`, `no-await-in-loop` e Prettier), `sonarjs/no-hardcoded-ip` em `apps/api/test/**/*.ts` e `sonarjs/no-nested-conditional` (`S3358`) inclusive em `.spec.ts` / `.e2e-spec.ts`.
   - [`scripts/sonar-quality-gate.mjs`](../scripts/sonar-quality-gate.mjs) (`--mode=local`) executa `jscpd` (`--threshold 0`, Type-1), o motor [`scripts/sonar-cpd-parity.mjs`](../scripts/sonar-cpd-parity.mjs) (CPD **Type-2 literal-normalized** com a mesma tokenização de `SonarAnalyzer` JS/TS via `scanner.getTokenStart()`) e o motor AST/estático modular [`scripts/sonar-parity-rules.mjs`](../scripts/sonar-parity-rules.mjs) (`sonar-ts-parity.mjs`, `sonar-ts-call-parity.mjs`, `sonar-ts-collection-parity.mjs`, `sonar-ts-module-parity.mjs`, `sonar-html-parity.mjs`, `sonar-style-parity.mjs`, [`sonar-python-parity.mjs`](../scripts/sonar-python-parity.mjs), [`sonar-python-ast.mjs`](../scripts/sonar-python-ast.mjs) e [`sonar-markdown-parity.mjs`](../scripts/sonar-markdown-parity.mjs)) sobre `.ts`, `.js`, `.mjs`, `.html`, `.scss`, `.py`, `.md` e `Dockerfile` em `apps/`, `packages/`, `scripts/`, `infra/`, `.agents/`, `.claude/`, `.gemini/`, `docs/` (excluindo `privado/`) e `.github/`.
   - [`scripts/ci-parity-checks.mjs`](../scripts/ci-parity-checks.mjs), [`scripts/docker-parity-checks.mjs`](../scripts/docker-parity-checks.mjs), [`scripts/secrets-parity-checks.mjs`](../scripts/secrets-parity-checks.mjs), [`scripts/security-parity-checks.mjs`](../scripts/security-parity-checks.mjs), [`scripts/resolve-executable.mjs`](../scripts/resolve-executable.mjs) e [`scripts/verify-docker-build.mjs`](../scripts/verify-docker-build.mjs) validam localmente todas as etapas não-Sonar do CI/CD: detecção de segredos estilo Gitleaks + URIs PostgreSQL com senha hardcoded + invariantes anti-CodeQL (`audit:secrets` / `secrets:S6698` / `MEL-16`), `prisma validate` + ordem de migrations (`audit:prisma`), resolução segura de executáveis fora de `PATH` ambíguo (`S4036`), simulação isolada de contexto/linhas `RUN <= 120` (`docker:S7020`)/lifecycle hooks de `infra/docker/api.Dockerfile` + `docker build` (`audit:docker`) e invariantes de `deploy.yml`/`_headers`/`_routes.json`.
   - [`scripts/verify-commit-fast.mjs`](../scripts/verify-commit-fast.mjs) mantém o [`.githooks/pre-commit`](../.githooks/pre-commit) ágil (~1–3s para não travar o Source Control do VS Code) executando `audit:secrets`, paridade Sonar/Prettier e CPD Type-2 nos arquivos *staged* e `audit:prisma` condicional. Já [`scripts/run-verify-suite.mjs`](../scripts/run-verify-suite.mjs) concentra as verificações pesadas em ondas paralelas no `npm test` (`--mode=test`: todas as checagens estáticas + `test:quality-gates` + `test:unit:*` localmente, ou apenas testes no `CI=true`) e no [`.githooks/pre-push`](../.githooks/pre-push) (`--mode=push`: paridade integral de CI com cache por *tree SHA* limpo e `--no-cache`).
   - [`scripts/quality-gate.spec.mjs`](../scripts/quality-gate.spec.mjs) e [`scripts/quality-gate-python.spec.mjs`](../scripts/quality-gate-python.spec.mjs) (`npm run test:quality-gates`, integrado a `npm run test` e `verify:push`) validam **regressivamente** todas as regras SonarCloud (paridade TS/HTML/SCSS/Python/Markdown/Docker + AST real do ESLint/Prettier + bare imports Babylon + conflitos Git), detecção CPD Type-2 (incluindo o caso `character-presets.ts`), paridade Gitleaks, simulação negativa/positiva do build Docker e invariantes de `ci.yml`/`deploy.yml`/Prisma/hooks antes de qualquer push.
3. **Camada 3 — Bloqueio Remoto em CI/CD ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml) + [`.sonarcloud.properties`](../.sonarcloud.properties)):** o job `verify` roda Gitleaks, `npm audit --omit=dev --audit-level=high`, `typecheck`, `lint`, `format:check`, `audit:duplication`, unitários (+ `test:quality-gates`), E2E, `build`, `audit:ui`, Playwright e Trivy; em seguida, o job `sonarqube` (`needs: [verify]`) consulta o SonarCloud e falha o pipeline se qualquer métrica fugir de `0`.

---

## 3. Catálogo de Regras Obrigatórias por Linguagem

### 3.1. TypeScript & JavaScript (SonarAnalyzer JS/TS + ESLint)

| Regra | Exigência | Errado | Certo |
| :--- | :--- | :--- | :--- |
| **`typescript:S6582`** | Usar *optional chaining* (`?.`) em vez de guarda `a && a.b` *(não converter `a && a.x !== y` se `a` puder ser nullish)* | `if (active && active.name === q)` | `if (active?.name === q)` (ou `const match = active?.name === q; if (active && match)`) |
| **`typescript:S7747`** | Nunca copiar iterável dentro de `for...of`; usar loop reverso por índice ao mutar | `for (const c of [...group.children])` / `Array.from(set)` | `for (const item of set)` ou `for (let i = arr.length - 1; i >= 0; i -= 1)` |
| **`typescript:S7763`** | Re-export direto sem `import` intermediário órfão | `import { Foo } from '@pkg'; export { Foo };` | `export { Foo } from '@pkg';` |
| **`typescript:S7727`** | Não passar função diretamente em `.map()`/`.filter()` | `items.map(formatSkillLabel)` | `items.map((item) => formatSkillLabel(item))` |
| **`typescript:S7770`** | Usar funções nativas de coerção (`Number`, `String`, `Boolean`, `BigInt`, `Symbol`) diretamente sem arrow/função redundante | `csv.split(',').map((val) => Number(val))` / `items.filter((x) => x)` | `csv.split(',').map(Number)` / `items.filter(Boolean)` |
| **`typescript:S2933`** | Marcar campos de classe não reatribuídos como `readonly` | `private timerSub: Subscription;` | `private readonly timerSub: Subscription;` |
| **`typescript:S7503`** | Proibido `async` sem expressão `await` | `async getList() { return this.list; }` | `getList() { return Promise.resolve(this.list); }` |
| **`typescript:S7649`** | Não usar alias em `@Input()` / `input()` no Angular | `readonly order = input(0, { alias: 'pvOrder' })` | `readonly pvOrder = input(0)` |
| **`typescript:S7780` / `S7781` / `S4624`** | Usar `String.raw`, `.replaceAll()` e evitar template literals aninhados | `str.replace(/ /g, '-')` | `str.replaceAll(' ', '-')` / ``String.raw`\d+` `` |
| **`typescript:S3358`** | Proibido ternário aninhado | `a ? x : b ? y : z` | Função auxiliar ou `if` com *early return* |
| **`typescript:S3776` / `complexity`** | Complexidade cognitiva e ciclomática `<= 15`, `max-depth <= 3` | Cascatas `if/else` profundas | *Guard Clauses* + extração de helpers |
| **`typescript:S107` (`max-params`)** | Máximo de **7 parâmetros** por função/método *(acima de 3–4, usar objeto de opções)* | `fn(a, b, c, d, e, f, g, h)` | `fn(params: { ... })` *(exceção documentada em [`apps/api/eslint.config.mjs`](../apps/api/eslint.config.mjs) apenas para 2 construtores DI legados de Auth aprovados no SonarCloud)* |
| **`typescript:S9382` (`no-await-in-loop`)** | Proibido `await` dentro de loops | `for (const id of ids) await fetch(id);` | `await Promise.all(ids.map((id) => fetch(id)))` |
| **`typescript:S7764` / `S5906`** | Preferir `globalThis` a `window`/`typeof navigator` e matchers específicos em testes | `expect(x).toBe(undefined)` / `window.localStorage` | `expect(x).toBeUndefined()` / `globalThis.localStorage` |
| **`typescript:S7758`** | Preferir `String#codePointAt()` a `String#charCodeAt()` | `token.charCodeAt(idx)` | `token.codePointAt(idx)` |
| **`typescript:S7765`** | Usar `.includes()` em vez de `.some((x) => x === y)` ou `.indexOf(x) !== -1` ao checar existência de valor | `sets.some((set) => set === null)` / `arr.indexOf(x) !== -1` | `sets.includes(null)` / `arr.includes(x)` |
| **`typescript:S7766`** | Usar `Math.max()` / `Math.min()` em vez de ternário simples de limite | `idx >= 0 ? idx : 0` | `Math.max(idx, 0)` |
| **`typescript:S6606`** | Usar atribuição com coalescência nula (`??=`) em vez de `if (!this.cache) { this.cache = ... }` | `if (!this.p) { this.p = init(); }` | `this.p ??= init();` |
| **`typescript:S3863` / `S9383` / `S7778` / `S7785`** | Mesclar imports do mesmo módulo (`type` inline), aguardar/tratar promises, mesclar `.push()` consecutivos e usar top-level `await` com `try/catch` em `.mjs` | `import type { A } from 'm'; import { B } from 'm';` / `p();` / `main().catch(...)` | `import { type A, B } from 'm';` / `await p();` / `try { await main(); } catch ...` |
| **`javascript:S4036` / `S1874` / `S2310` / `S7737`** | Resolver executáveis via caminho absoluto ([`resolve-executable.mjs`](../scripts/resolve-executable.mjs)), evitar APIs `@deprecated` (`getTokenStart`), não reatribuir contador em `for` e extrair default object params para constantes | `execFileSync('git', ...)` / `scanner.getTokenPos()` / `(opts = { paths: [] })` | `execFileSync(findExecutable('git'), ...)` / `scanner.getTokenStart()` / `(opts = DEFAULT_OPTS)` |
| **`typescript:S6551`** | Nunca stringificar objetos planos ou valores `unknown` com `String(x)` / `${x}` (`[object Object]`) | `` `Erro: ${String(err)}` `` / `` `${obj}` `` | `formatUnknownError(err)` de `@covenant/shared` ou *type narrowing* explícito |

### 3.2. Segurança Estática & Prevenção de Vulnerabilidades (Conexão com [Doc 13](13-dossie-de-seguranca-e-blindagem.md))

As regras estáticas atuam em conjunto com **Gitleaks**, **CodeQL** e **SonarCloud Security Hotspots**:

- **`typescript:S8786` (Anti-ReDoS):** proibido escrever regexes com backtracking superlinear (ex.: `/^\s*(...)\s*$/` sobre entradas longas). Normalize com `.trim()` antes de aplicar `/^(-?\d+)\s+([a-z.]+)$/i.exec(part.trim())`.
- **`typescript:S5869`:** proibido repetir caracteres na mesma *character class* em expressões regulares.
- **Tipagem e Injeção:** `@typescript-eslint/no-explicit-any: 'error'`, proibição de `[innerHTML]`/`dangerouslySetInnerHTML`, proibição de URLs `javascript:`/`data:`, e zero credenciais, IPs públicos não-RFC 5737 ou URIs PostgreSQL com senha hardcoded em código ou testes (coberto por `sonarjs/no-hardcoded-passwords`, `sonarjs/no-hardcoded-ip` `S1313` — usar RFC 5737 `203.0.113.10` em testes E2E —, `no-clear-text-protocols` e `postgres-uri-secret` / `secrets:S6698`).
- **Dockerfiles (`docker:S7020`) & Python (`python:S101`, `S107`, `S117`, `S1066`, `S1172`, `S1192`, `S1244`, `S3358`, `S3776`, `S6035`, `S7498`, `S7504`, `S8513`, `S8786`, `BLE001`/`RUF046`/`RUF100`):** instruções `RUN` em Dockerfiles devem ficar em linhas `<= 120` caracteres com quebras `\\`; em Python (`scripts/blender/` e skills `blender-*`), classes seguem CapWords, variáveis locais usam `snake_case`, complexidade cognitiva máxima `15`, parâmetros `<= 13`, literais repetidos `>= 3` vezes viram constantes, floats usam `math.isclose(...)`, dicionários usam literais `{...}`, loops evitam `list(...)` redundante, `.startswith((...))` agrupa prefixos, regexes evitam `(a|b)` e backtracking super-linear, exceções são tipadas e não há parâmetros nem `# noqa` sem uso.
- **Pylance no editor (`pyrightconfig.json`):** `bpy` e `mathutils` só existem dentro do Blender, então a checagem de tipos fica desligada (`typeCheckingMode: off`), mesmo com `strict` nas configurações globais do usuário; variável indefinida e erro de sintaxe continuam aparecendo. A qualidade dos scripts Python é cobrada pela paridade Sonar acima.
- **Markdown (`.md`) & Conflitos Git:** zero marcadores `<<<<<<<` / `=======` / `>>>>>>>`, headings/listas/tabelas/blocos cercados por linhas em branco (`MD022`, `MD031`, `MD032`, `MD058`), sem múltiplas linhas em branco (`MD012`), cercas com linguagem explícita (`MD040`) e URLs envolvidas em `<...>` ou links (`MD034`).
- **Validação na borda:** todo input externo entra por schema Zod `.strict()` em `@covenant/shared` ([doc 13](13-dossie-de-seguranca-e-blindagem.md#2-radiografia-atual-controles-implementados-vs-lacunas-abertas)).

### 3.3. Templates HTML & Acessibilidade Angular (`Web:S*`)

| Regra | Exigência | Errado | Certo |
| :--- | :--- | :--- | :--- |
| **`Web:S6819`** | Usar elemento semântico HTML nativo em vez de `role="..."` substituível | `<div role="region" aria-label="...">` | `<section aria-label="...">` (`<nav>`, `<button>`, `<img>`, `<fieldset>`, `<ul>/<li>`, `<meter>`/`<progress>` no lugar de `role="meter"`/`role="progressbar"`) |
| **`Web:S1082` / `MouseEventWithoutKeyboardEquivalentCheck`** | Todo elemento interativo com `(click)` exige equivalência de teclado — preferir `<button type="button">` nativo (inclusive em backdrops) | `<div class="backdrop" (click)="close()">` | `<button type="button" class="backdrop" aria-label="..." (click)="close()">` |
| **`Web:S6825`** | Proibido `aria-hidden="true"` em elemento focável | `<canvas tabindex="0" aria-hidden="true">` ou `<button aria-hidden="true">` | Remover `aria-hidden` de elementos focáveis ou torná-los não focáveis |
| **`Web:S6842`** | Proibido `aria-pressed` em links `<a>` ou containers sem `role="button"` | `<a [routerLink]="..." [attr.aria-pressed]="active">` | `<a [routerLink]="..." [attr.aria-current]="active ? 'page' : null">` |
| **`Web:S6843`** | Proibido atribuir `role` não-interativo a elemento interativo | `<button role="presentation">` | Manter semântica nativa do controle |
| **`Web:S6853`** | `<label>` deve estar associado a exatamente **1** controle de formulário | `<label>...<input /><button>Ir</button></label>` | `<div class="field"><label for="id">...</label><div class="inline"><input id="id" /><button>Ir</button></div></div>` |
| **`Web:S6850`** | Headings (`<h1>`..`<h6>`) devem expor conteúdo de texto acessível (não depender apenas de `<img>` filho) | `<h1><img src="..." alt="Covenant" /></h1>` | `<h1><span class="sr-only-static">Covenant</span><img src="..." alt="" aria-hidden="true" /></h1>` |
| **`Web:S7927`** | `aria-label` em controle com rótulo visível deve conter o texto visível; em `<select>`, usar `<label for="...">` em vez de `aria-label` | `<button aria-label="Abrir">Detalhes</button>` / `<select id="x" aria-label="Perfil">...</select>` | `<button aria-label="Detalhes da Habilidade">Detalhes</button>` / `<label for="x" class="sr-only-static">Perfil</label><select id="x">...</select>` |

> **Nota sobre `<select>` no Angular (`Web:S7927`):** O analisador HTML do SonarCloud interpreta o conteúdo interno do `<select>` (`@for` + `<option>`) como texto visível do controle e dispara `Web:S7927` quando `aria-label` não contém esse texto. Para evitar conflito, **não use `aria-label` diretamente em `<select>`**: associe um `<label for="...">` visível ou use a classe utilitária global `.sr-only-static` (definida em [`styles.scss`](../apps/web/src/styles.scss)) antes do `<select>`, preservando o layout e o nome acessível idêntico para leitores de tela (em conformidade também com `Web:S6853`).

### 3.4. CSS & SCSS (`css:S9440` + Design System)

- **`css:S9440`:** toda folha `.scss` de componente em `apps/web/src/app/**` que declarar `transition:` ou `animation:` (diferente de `none`) **deve** incluir bloco `@media (prefers-reduced-motion: reduce)` anulando a animação/transição.
- **`css:S4656` & `css:S4666`:** proibido declarar a mesma propriedade duas vezes dentro do mesmo bloco (`css:S4656`) ou repetir o mesmo seletor em blocos separados no mesmo escopo (`css:S4666`); consolide as propriedades em um único seletor.
- **Zero hardcode visual:** cores hex/rgb literais avulsas são proibidas em `apps/web/src/app/**` — usar tokens semânticos `--game-*` de [`_tokens.scss`](../apps/web/src/styles/_tokens.scss) ([doc 20](20-polimento-visual-e-design-system-frontend.md)), validados em conjunto com `npm run audit:ui`.

### 3.5. Zero Duplicação (CPD `0%`) & Limites de Coesão

| Guardrail | Configuração Atual | Fonte |
| :--- | :--- | :--- |
| **Tamanho de arquivo (`max-lines`)** | `<= 300` linhas (geral) / `<= 200` linhas (`*.component.ts` no `web`) / `<= 400–450` (specs) | [`eslint.base.mjs`](../eslint.base.mjs) |
| **Tamanho de função (`max-lines-per-function`)** | `<= 65` linhas úteis | [`eslint.base.mjs`](../eslint.base.mjs) |
| **Complexidade & Aninhamento** | `complexity <= 15`, `max-depth <= 3`, `max-params <= 7` | [`eslint.base.mjs`](../eslint.base.mjs) |
| **Detector CPD (`jscpd` + `sonar-cpd-parity`)** | Type-1 (`jscpd`: `min-lines=10`, `min-tokens=95`, `threshold=0`) + Type-2 (`sonar-cpd-parity.mjs`: literais normalizados para `LITERAL`, `min-lines=10`, `min-tokens=100`, inclusive intra-arquivo) | [`scripts/sonar-quality-gate.mjs`](../scripts/sonar-quality-gate.mjs) + [`scripts/sonar-cpd-parity.mjs`](../scripts/sonar-cpd-parity.mjs) |
| **Exclusões CPD** | Apenas `**/*.spec.ts`, `**/*.e2e-spec.ts` e migrations geradas | [`.sonarcloud.properties`](../.sonarcloud.properties) |
| **Exclusões de análise (orçamento de LOC)** | Só o que não é lógica de produto: `**/*.json` (config e dados), `apps/web/public/**` (assets estáticos), `**/.vscode/**`, `**/eslint.config.mjs` e `**/*.scss` (regras `css:*` seguem no `checkScssParity` local). Código gerado, testes e build já ficavam fora. Nunca exclua `*.ts`/`*.html` de produto para caber no limite. | [`.sonarcloud.properties`](../.sonarcloud.properties) |

Sempre que dois blocos compartilharem lógica ou markup repetitivo, extraia para função pura em `*.util.ts`, contrato em `@covenant/shared`, componente reutilizável ou helper em `*.spec-helper.ts`. Para **catálogos de dados (`>= 5` objetos com chaves iguais e strings)** ou configurações repetitivas, declare **tabelas de tuplas + `.map(...)`** ou *factories* tipadas (`createOriginSpec(...)`, `createAttributeAllocation([...])`) — evitando clones **Type-2** no SonarCloud.

---

## 4. Skills Preventivas para Agentes de IA

Para evitar ciclos de retrabalho após falhas no CI/CD, o ambiente de agentes mantém skills complementares:

1. **`sonarqube-clean-code`** *(uso proativo durante escrita e refatoração):* aplicada **antes e durante** qualquer edição em TypeScript, JavaScript, templates HTML/Angular, CSS/SCSS e testes, garantindo conformidade com `S6582`, `S7747`, `S7763`, `S7727`, `S2933`, `S7503`, `S7649`, `S8786`, `Web:S6819`, `Web:S1082`, `Web:S6825`, `Web:S6853`, `css:S9440`, proibição de `*Unsafe` SQL, proibição de `catch {}` silencioso em repositórios/mounts 3D e CPD zero (Type-1 + Type-2 com regra anti-duplicação para catálogos e handlers) logo na primeira escrita.
2. **`sonarqube-quality-gate`** *(portão obrigatório pré-push e auditoria CI/CD):* exige a execução de `npm run audit:sonar:local` (ESLint SonarJS + `jscpd` `0%` + `sonar-cpd-parity` Type-2 + paridade estática SonarCloud), `npm run test:quality-gates` e a verificação remota via `npm run audit:sonar` antes de considerar uma entrega pronta para `git push`.
3. **`covenant-blindagem-tecnica`** *(skill versionada do projeto em [`.agents/skills/covenant-blindagem-tecnica/SKILL.md`](../.agents/skills/covenant-blindagem-tecnica/SKILL.md), espelhada em `.claude/skills/`, somada às skills globais `senior-code-audit`, `acid-concurrency-guard`, `frontend-architecture-and-typing`, `infra-resilience-guard` e `langgraph-orchestration`):* checklist obrigatório de projeto para impedir concorrência sem CAS/Lua, leak de `Engine`/`Scene` em falhas assíncronas, `$queryRawUnsafe`, fallbacks silenciosos, dependências órfãs de raiz e portas Docker sem `127.0.0.1:`.
4. **`covenant-entrega-continua`** *(skill versionada em [`.agents/skills/covenant-entrega-continua/SKILL.md`](../.agents/skills/covenant-entrega-continua/SKILL.md) + regra `always_on` [`.agents/rules/entrega-push-automatico.md`](../.agents/rules/entrega-push-automatico.md), espelhadas em `.claude/`):* fecha automaticamente toda entrega aprovada nos portões `P0-CI` com `git commit` atômico, `git push` (ou abertura/atualização de Pull Request em branch de feature, sem `--no-verify` nem `--force` em `main`) e verificação de disparo via `npm run audit:ci`.

---

## 5. Protocolo "Nunca Falhar Duas Vezes" & Matriz de Regressão Histórica

Qualquer erro ocorrido em CI/CD, SonarCloud, Prettier, Vitest/Jest ou UI Gate deve ser transformado em verificação local + teste de regressão em [`scripts/quality-gate.spec.mjs`](../scripts/quality-gate.spec.mjs) na mesma correção:

| Origem Histórica | Falhas Cobertas | Defesa Local & Teste de Regressão (`test:quality-gates`) |
| :--- | :--- | :--- |
| **SonarCloud CPD Type-2 (`character-presets.ts` — 49 linhas / 2 blocos)** | Clones Type-2 (literais normalizados para `LITERAL`, `>= 10` linhas e `>= 100` tokens, inclusive intra-arquivo em catálogos de objetos) não detectados pelo `jscpd` puro | [`scripts/sonar-cpd-parity.mjs`](../scripts/sonar-cpd-parity.mjs) integrado a `audit:duplication` + `verify:commit` + **Suite 8** em [`scripts/quality-gate.spec.mjs`](../scripts/quality-gate.spec.mjs) |
| **SonarCloud JS/TS (AST & Type-Checked)** | `S9382` (`no-await-in-loop`), `S9383` (`no-floating-promises`), `S3863` (`no-duplicate-imports`), `S1313` (`no-hardcoded-ip` em fonte e `apps/api/test/**/*.ts`), `S4036`, `S6035`, `S6353`, `S2310`, `S1874`, `S3358` (ternário aninhado em prod e specs), `S3776` (`cognitive-complexity`), `S7503` (`require-await`), `S7765` (`prefer-includes`), `S6606` (`prefer-nullish-coalescing` `??=`, Run `46273595000`), `S6582` (`prefer-optional-chain`), `S2933` (`prefer-readonly`), `S6551` (`no-base-to-string` `{ checkUnknown: true }` em `kafka.service.ts:130` e callers de erro `unknown`), `S8786` / `S5843` (`super-linear-regex` / `regex-complexity`), `S5869` (`duplicates-in-character-class`), `S4624` (`no-nested-template-literals`), `S3516` (`no-invariant-returns`), `S5906` (`prefer-specific-assertions`), `S107` (`max-params`), `S1528` (`sonarjs/array-constructor`), `prettier/prettier` (Run `45352864410`, incluindo `apps/web/functions/**/*.ts` e `scripts/**/*.mjs`) | [`eslint.base.mjs`](../eslint.base.mjs) (`typeChecked` / `typeAwareSonarRules: true` em `shared`, `api`, `web`, `mcp`), [`eslint.config.mjs`](../eslint.config.mjs) (`lint:scripts`) + **Suite 2** em [`scripts/quality-gate.spec.mjs`](../scripts/quality-gate.spec.mjs) |
| **SonarCloud TS/Python/Markdown/Docker Parity** | `S3863`, `S6582`, `S7737`, `S7747`, `S7763`, `S7764` (`globalThis`), `S7758`, `S7765` (Run `45964980557`), `S7766` (ternários `Math.min`/`Math.max`, incluindo `world-perf.port.ts:174`), `S7727`, `S7770` (`character-bazaar.ts:53`), `S7649`, `S7776` (vetores constantes globais e vetores locais em bloco como `sonar-ts-parity.mjs:127`), `S7778`, `S7780` (incluindo *template literals* em `security-parity-checks.mjs:59`), `S7781`, `S7785`, Python (`S101`, `S107`, `S117`, `S1066`, `S1172`, `S1192`, `S1244`, `S3358`, `S3776`, `S6035`, `S7498`, `S7504`, `S8513`, `S8786`, `BLE001`, `RUF046`, `RUF100`), Markdown (`MD012`, `MD022`, `MD031`, `MD034`, `MD040`, `MD058`), marcadores de conflito Git, `build:ignored-bare-import` (`shadowGeneratorSceneComponent`), `docker:S7020`, `secrets:S6698` (`postgres-uri-secret`), proibição `NOSONAR`/`cpd-ignore` | [`scripts/sonar-parity-rules.mjs`](../scripts/sonar-parity-rules.mjs) + [`scripts/sonar-python-parity.mjs`](../scripts/sonar-python-parity.mjs) + [`scripts/sonar-markdown-parity.mjs`](../scripts/sonar-markdown-parity.mjs) + [`scripts/secrets-parity-checks.mjs`](../scripts/secrets-parity-checks.mjs) + [`scripts/docker-parity-checks.mjs`](../scripts/docker-parity-checks.mjs) + **Suites 1, 4, 5 & 6b** em [`scripts/quality-gate.spec.mjs`](../scripts/quality-gate.spec.mjs) + [`scripts/quality-gate-python.spec.mjs`](../scripts/quality-gate-python.spec.mjs) |
| **SonarCloud HTML (`Web:*`)** | `Web:S6819`, `Web:S1082` (`MouseEventWithoutKeyboardEquivalentCheck`), `Web:S6825`, `Web:S6842`, `Web:S6843`, `Web:S6850`, `Web:S6853`, `Web:S7927` | [`scripts/sonar-html-parity.mjs`](../scripts/sonar-html-parity.mjs) (via `sonar-parity-rules.mjs`) + **Suite 1 & Suite 4** |
| **SonarCloud CSS/SCSS (`css:*`)** | `css:S9440` (`prefers-reduced-motion`), `css:S4656` (propriedade duplicada), `css:S4666` (seletor duplicado — Run `45919655938`) | [`scripts/sonar-parity-rules.mjs`](../scripts/sonar-parity-rules.mjs) (scanner com suporte a `#{...}`) + **Suite 1 & Suite 4** |
| **SonarCloud PL/SQL & Draco** | `plsql:VarcharUsageCheck`, `plsql:CharVarchar`, `plsql:S1192`, assets `draco` (Run `45919655938`) | Exclusões validadas em [`.sonarcloud.properties`](../.sonarcloud.properties) (**Suite 3**) |
| **Falhas de Pipeline CI/CD** | Kafka `0.0.0.0` (Run `45106052067`), `ui-quality-gate` DevTools timeout & `.wasm` MIME (Runs `44711820371`, `44871732673`), OAuth E2E não hermético (Run `45373283111`), auditoria Anti-IP (`audit:boundaries`), integridade de assets (`assets:gate`) e completude do `ci.yml` | Invariantes estruturais automatizados em **Suite 3** de [`scripts/quality-gate.spec.mjs`](../scripts/quality-gate.spec.mjs) |
| **Docker Build, CI Sonar, CodeQL, Inspeção Remota & Etapas CI/Deploy** | `npm ci` falhando em `prepare` sem `scripts/` em `api.Dockerfile` (Runs `45942849996` e `45942850091`), segredos estilo Gitleaks, `prisma validate`, `npm audit`, E2E API/Web, `audit:ui`, `deploy.yml`/`_headers`/`_routes.json`, SAST CodeQL em repositório privado sem GHAS (`--codeql-sarif` + `ENABLE_CODEQL_UPLOAD`, Run `46947671261`), alertas CodeQL `MEL-16` (anti-ReDoS no logger, cookies literais `secure: true` + `httpOnly: true`, HMAC-SHA256 chaveado e prevenção `findCodeqlSensitiveAuthMethodNames` contra substrings `ToAuth`/`oauth` como `promoteToAuthenticated` -> `promoteVerifiedSession` que disparavam falsos positivos em `SensitiveDataHeuristics` — Runs `47898220677`/`47931208253`), falha `NullEngine.createRawTexture2DArray` em CI por `vi.mock('@babylonjs/core/...')` (Run `47931208253`, substituído por DI `TerrainArrayTextureFactory`), deadlock de `requestPointerLock()` assíncrono no Playwright headless (Runs `47898220677`/`47925293103`, corrigido com `pointerlockchange` em `right-button-guard.ts` + stub em `bff-e2e-fixture.ts`), checkout completo (`fetch-depth: ${{ vars.SONAR_CI_SCAN == 'true' && '0' || '1' }}` com guarda `findFalsyExpressionBranches` contra curto-circuito *falsy* `&& 0 || 1` em workflows), classificação de suítes E2E/integração/helpers em `sonar.test.inclusions`, checagem prévia de `SONAR_TOKEN` em repo privado e inspeção remota resiliente em Node + `.env` (`audit:ci` / `audit:sonar` com stripping de `Authorization` em redirects cross-origin) | [`scripts/ci-parity-checks.mjs`](../scripts/ci-parity-checks.mjs) + [`scripts/workflow-parity-checks.mjs`](../scripts/workflow-parity-checks.mjs) + [`scripts/security-parity-checks.mjs`](../scripts/security-parity-checks.mjs) + [`scripts/verify-docker-build.mjs`](../scripts/verify-docker-build.mjs) + [`scripts/sonar-quality-gate.mjs`](../scripts/sonar-quality-gate.mjs) + [`scripts/ci-remote-status.mjs`](../scripts/ci-remote-status.mjs) + [`scripts/ci-remote-status.spec.mjs`](../scripts/ci-remote-status.spec.mjs) + [`scripts/ci-workflow-budget.spec.mjs`](../scripts/ci-workflow-budget.spec.mjs) + **Suites 3, 5, 6, 7 & `MEL-16`** de [`scripts/quality-gate.spec.mjs`](../scripts/quality-gate.spec.mjs) (`verify:commit` + `verify:push`) |
| **Auditoria Técnica `2026-12-08` — Blindagem Preventiva (`MEL-30` a `MEL-33` — Concluído)** | (1) SQL `$queryRawUnsafe`/`$executeRawUnsafe` fora do padrão *tagged template* (`devkit-rag.repository.ts`); (2) `catch {}` silencioso em repositórios e montagens Babylon (`devkit-rag.repository.ts`, `admin.repository.ts`, `world-sandbox-page.component.ts`); (3) criação de `Engine`/`Scene` antes de `await` sem `try/catch` + `dispose()` parcial (`world-sandbox.renderer.ts`); (4) corrida por thread sem CAS/claim e TOCTOU read-before-LLM no orçamento diário Redis (`devkit-agent.service.ts`, `devkit-agent-security.service.ts`); (5) dependências órfãs/CLI 3D em `dependencies` de raiz (`gltfpack`) vazando para `api.Dockerfile`, `langchain` sem import direto, e portas de dev em `docker-compose.yml` sem `127.0.0.1:` | **Bloqueios ativos (`MEL-33`):** `no-restricted-properties` em [`apps/api/eslint.config.mjs`](../apps/api/eslint.config.mjs) + [`scripts/security-parity-checks.mjs`](../scripts/security-parity-checks.mjs) proibindo `$queryRawUnsafe`/`$executeRawUnsafe`, `catch {}` mudo em `*.repository.ts`/`world-sandbox` e mounts `new Engine(`/`new Scene(` sem `try/catch` com `dispose()`; verificador em [`scripts/docker-parity-checks.mjs`](../scripts/docker-parity-checks.mjs) + `security-parity-checks.mjs` exigindo `127.0.0.1:` nas portas do Compose local; auditoria em [`scripts/ci-parity-checks.mjs`](../scripts/ci-parity-checks.mjs) (`--docker-sim` no job `verify` de [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) bloqueando dependências runtime na raiz; e testes regressivos em [`scripts/ci-workflow-budget.spec.mjs`](../scripts/ci-workflow-budget.spec.mjs), `devkit-agent*.spec.ts` (`Promise.all`) e [`world-sandbox.renderer.spec.ts`](../apps/web/src/app/features/world-sandbox/services/world-sandbox.renderer.spec.ts) (`dispose()` em falha de `await`) |
| **SonarCloud HTML a11y no mapa do mundo (PR 47)** | `Web:S7927` (nome acessível do botão sem a letra visível `N` da rosa dos ventos, com elementos filhos e blocos `@if`) e `Web:S6825` (`<canvas aria-hidden="true">` dentro de `<button>`); depois, `Web:S7927` de novo pelos marcadores com `[title]` dentro do botão | [`scripts/sonar-html-parity.mjs`](../scripts/sonar-html-parity.mjs) passa a tirar tags, comentários e blocos Angular do texto visível e comparar por palavras, acusa `canvas` oculto dentro de botão e filho com `title`/`[title]` dentro de botão com `aria-label` (os marcadores saíram do botão); casos em [`scripts/quality-gate-a11y.spec.mjs`](../scripts/quality-gate-a11y.spec.mjs) (a `quality-gate.spec.mjs` já está no limite de linhas) |

---

## 6. Checklist Obrigatório Pré-Commit e Pré-Push

```bash
npm run verify:commit   # executado pelo .githooks/pre-commit (fast: secrets + staged Prettier/Sonar parity + Prisma condicional)
npm test                # executado localmente via run-verify-suite.mjs --mode=test (estáticos + quality-gates + unitários em paralelo)
npm run verify:push     # executado pelo .githooks/pre-push (ondas paralelas com 100% de paridade CI + cache por tree SHA limpo)
npm run audit:ci        # consulta runs, jobs e logs com falha no GitHub Actions (lê GITHUB_TOKEN do .env/shell)
npm run audit:sonar     # verificação remota pós-push no SonarCloud (lê SONAR_TOKEN do .env/shell)
```

- [ ] `npm run audit:secrets`, `npm run audit:prisma` e `npm run format:check` aprovados.
- [ ] `npm run audit:sonar:local` aprovado com `0` erros/warnings de lint (`shared`, `api`, `web`, `mcp`, `scripts`), `0` clones CPD e `0` violações de paridade estática (`S3863`, `S6551`, `S6582`, `S7737`, `S7747`, `S7758`, `S7763`, `S7764`, `S7765`, `S7766`, `S7727`, `S7770`, `S7649`, `S7778`, `S7780`, `S7781`, `S7785`, `S1528`, `Web:S6819`, `Web:S1082`, `Web:S6825`, `Web:S6842`, `Web:S6843`, `Web:S6850`, `Web:S6853`, `Web:S7927`, `css:S4656`, `css:S4666`, `css:S9440`, `docker:S7020`, `python:S101`–`S8786`, `markdownlint:MD*`, `policy:merge-conflict-markers`, `build:ignored-bare-import`, `secrets:S6698`).
- [ ] `npm run test:quality-gates`, `npm run typecheck`, `npm run audit:deps`, `npm run test:unit`, `npm run test:e2e:api`, `npm run build`, `npm run audit:ui`, `npm run test:e2e:web` e `npm run audit:docker` aprovados após a última edição.
- [ ] Em mudanças de UI, conferência visual real Desktop/Mobile aprovada.
- [ ] `npm run audit:sonar` confirma `Quality Gate OK`, `0` issues abertos, `0` hotspots `TO_REVIEW` e `0` duplicações após o push.
