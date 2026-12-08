---
name: covenant-blindagem-tecnica
description: Use ao implementar, revisar ou auditar módulos de back-end (NestJS/Prisma/Redis/LangGraph), cenas Babylon.js 9 + Havok, dependências ou Docker Compose/CI no Covenant. Previne corridas, TOCTOU, leaks WebGL, SQL Unsafe, catch silencioso e exposição de portas locais, exigindo testes de falha e bloqueios em CI/CD.
---

# Blindagem Técnica Anti-Regressão — Covenant Engine

Skill obrigatória de prevenção e auditoria contínua derivada das pendências **`MEL-30` a `MEL-33`** (`docs/00-fila-prioritaria-melhorias.md` e `docs/21-qualidade-de-codigo-sonarqube-e-regras.md`). O objetivo é impedir que defeitos estruturais retornem em código novo e garantir que testes unitários e o CI/CD reprovem automaticamente qualquer violação.

## 1. Concorrência, State Machines & Orçamento Atômico (`MEL-30`)

- **Claim / CAS antes de efeito externo (`LLM`, `MCP`, `HTTP`, `S3`):** nunca execute `findOwnedThread` -> checar `status` -> `await externalCall()` -> `update({ where: { id } })`. Reivindique o estado antes com `updateMany` condicional por `status`/versão (ou lease com liberação em falha transitória) e rejeite execuções paralelas na mesma `threadId`.
- **Reserva + Liquidação/Estorno em Lua no Redis:** nunca consulte saldo com `GET` (`assertWithinDailyBudget`) para só depois incrementar (`INCRBY`) ao fim da operação. Reserve o máximo permitido atomicamente via script Lua no Redis antes de chamar o modelo, liquide o consumo real devolvendo o excedente e estorne em falha (`finally`).
- **Teste obrigatório que falha em regressão:** todo fluxo com estado compartilhado ou cota exige teste com `Promise.all` disparando duas chamadas simultâneas sobre a mesma thread/conta e comprovando bloqueio da segunda execução e preservação do teto.

## 2. Ciclo de Vida Babylon.js 9 & Havok (`MEL-31`)

- **Zero recursos órfãos em bootstrap `async`:** toda função que instancia `Engine`, `Scene`, `AssetContainer`, `ShadowGenerator`, `ResizeObserver` ou buffers antes de `await` (`enableStageHavokPhysics`, loaders `.glb`) deve proteger a montagem em `try/catch`, executando `dispose()` determinístico em todos os recursos já criados antes de relançar o erro.
- **Zero `catch {}` mudo na borda de UI:** componentes Angular que capturam falha de montagem 3D devem registrar erro sanitizado (telemetria/`GlobalErrorHandler`, sem PII ou segredos) antes de mudar o sinal de estado para `'failed'`.
- **Teste obrigatório que falha em regressão:** simular rejeição do `enableStageHavokPhysics` ou do loader `.glb` em teste unitário e afirmar que `scene.dispose()`, `engine.dispose()` e o registro de diagnóstico foram chamados.

## 3. SQL Seguro, Observabilidade de Fallback, Dependências & Compose (`MEL-32`)

- **Proibido `$queryRawUnsafe` e `$executeRawUnsafe`:** mesmo com parâmetros bindados (`$1`, `$2`), toda consulta SQL nativa deve usar `$queryRaw` / `$executeRaw` com *tagged template literals* parametrizadas e cast explícito (ex.: `::vector`).
- **Fallbacks sempre observáveis:** blocos `catch` que degradam para fallback (ex.: RAG SQL -> memória) devem emitir log estruturado e/ou métrica sanitizada distinguindo falha operacional de busca sem resultados.
- **Dependências limpas no monorepo & Docker:** nunca coloque ferramentas CLI/3D (como `gltfpack`) em `dependencies` de produção na raiz, pois `infra/docker/api.Dockerfile` usa `--include-workspace-root`; valide que pacotes declarados nos workspaces possuem import real (evitando meta-pacotes órfãos).
- **Bind loopback no Compose local:** toda porta publicada em `infra/docker/docker-compose.yml` para serviços locais (`postgres`, `redis`, `redpanda`, `minio`, `mailpit`, consoles) deve declarar `127.0.0.1:${PORT}:...`.

## 4. Plano de Bloqueio em Testes Locais e CI/CD (`MEL-33` / `P0-CI`)

| Vetor Prevenido | Regra Local / Lint | Teste Regressivo Obrigatório | Bloqueio no CI/CD (`ci.yml`) |
| :--- | :--- | :--- | :--- |
| SQL `*Unsafe` | `no-restricted-properties` + `security-parity-checks.mjs` | Caso negativo/positivo em `scripts/quality-gate.spec.mjs` | `lint` + `audit:secrets` + `test:quality-gates` no job `verify` |
| `catch {}` mudo em repo/3D | Detector AST em `sonar-ts-parity.mjs` para `*.repository.ts` e mounts `Engine`/`Scene` | Caso negativo/positivo em `scripts/quality-gate.spec.mjs` + spec UI | `audit:sonar:local` + `test:unit:web` no job `verify` |
| Leak `Engine`/`Scene` pré-`await` | Padrão `try/catch` + `dispose()` obrigatório | Spec simulando falha de `await` exigindo `dispose()` | `test:unit:web` no job `verify` |
| Corrida CAS & TOCTOU Lua | Revisão `acid-concurrency-guard` | Spec com `Promise.all` concorrente na API | `test:unit:api` + `test:e2e:api` no job `verify` |
| Deps órfãs / vazamento Docker | Checagem em `ci-parity-checks.mjs` / auditor de dependências | Caso negativo em `scripts/quality-gate.spec.mjs` | Step no job `verify` + `audit:docker` |
| Compose sem `127.0.0.1:` | Scanner em `docker-parity-checks.mjs` | Caso negativo em `scripts/quality-gate.spec.mjs` | `audit:docker` / `test:quality-gates` no job `verify` |

## 5. Checklist Rápido Antes de Concluir Qualquer Entrega

1. Há leitura de estado ou saldo antes de chamada `async` externa sem `updateMany` condicional ou Lua atômico?
2. Algum `new Engine` / `new Scene` / recurso pesado nasce antes de um `await` sem `try/catch` de `dispose()`?
3. Existe algum `$queryRawUnsafe`, `$executeRawUnsafe` ou `catch {}` silencioso ocultando falha operacional?
4. Alguma nova dependência entrou em `dependencies` de raiz ou sem uso direto no workspace?
5. Alguma porta nova em `docker-compose.yml` ficou sem prefixo `127.0.0.1:`?
6. Os testes de concorrência, falha de montagem e regras de `scripts/quality-gate.spec.mjs` falham se o bug for reintroduzido?
