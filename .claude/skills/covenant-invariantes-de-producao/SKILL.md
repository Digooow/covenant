---
name: covenant-invariantes-de-producao
description: Use ANTES de escrever ou revisar código que envolva concorrência, autenticação/sessão, Redis/Kafka/Outbox, Devkit/MCP, WebSocket, streaming/workers Babylon.js 9, proxy Cloudflare ou CI/CD no Covenant. Impõe invariantes temporais e anti-mock-mirroring para evitar retrabalho após auditoria.
---

# Invariantes de Produção Anti-Retrabalho — Covenant Engine

Skill preventiva complementar à `covenant-blindagem-tecnica`, criada a partir da auditoria técnica de `2026-12-20` ([`docs/33-auditoria-tecnica-e-prevencao-de-defeitos.md`](../../../docs/33-auditoria-tecnica-e-prevencao-de-defeitos.md), `MEL-49`–`MEL-56`).

## 1. Concorrência, Sessão e Atomicidade (Back-end)

- **Nunca apague estado válido antes de gravar o substituto:** em trocas/promoções de sessão (`promoteVerifiedSession`), execute em script Lua atômico (validar estado + conta, criar nova chave, atualizar set, apagar antiga) — nunca `DEL` → `SET`.
- **Nunca faça `GET → checar → await → SET` em contadores ou cotas:** contadores de login, OTP, MFA e limites de conexão exigem reserva atômica **antes** do `await` (Lua `INCR` + `EXPIRE` ou reserva síncrona no Node com rollback no `catch`/`finally`).
- **Locks precisam de token de fencing + TTL > pior timeout:** nunca sobrecarregue coluna de domínio (ex.: `lastNode = '__in_flight__'`) nem restaure o valor lido se o lock era stale. Separe `claimToken` (UUID) e `claimExpiresAt` (> `max(AI_TIMEOUT, MCP_TIMEOUT)`) e valide `claimToken` no `update`/`release`.
- **Proibido shim `typeof ... === 'function'` em produção para acomodar mock incompleto:** se um port precisa do método para garantir atomicidade/segurança, torne-o obrigatório na interface e corrija o stub de teste.
- **Lockout de credenciais combina IP + conta/e-mail:** chave apenas `${ip}:${email}` permite contorno por rotação de IP.

## 2. Epochs, Cancelamento e Realtime (Front-end Angular)

- **Toda chamada `async` que grava em store de conta exige guarda de epoch:** capture `const epoch = this.sessionEpoch` antes do `await`/`.subscribe()` e descarte a resposta se mudou (`executeRefresh` vs `logout`, `loadOverview`, `startTotpSetup`, `submitCreate`, `sendPrompt`, `resolveApproval`).
- **Cancelamento real no `resetAccountState()`:** aborte `AbortController` e cancele `Subscription`s ativas; limpe também chaves correspondentes no `localStorage` quando o usuário não tiver mais registros.
- **WebSocket resiliente:** filtre eventos (`snapshot`/`correction`) pelo `mapId` atual, meça RTT com ping/ack timestampado pelo cliente (nunca `Date.now() - serverTimeMs`), chame `socket.disconnect()` em `UNAUTHENTICATED`, e trate erro no `import('socket.io-client')` com `catch` + `connect_error`.

## 3. Ciclo de Vida Babylon.js 9 & Web Workers

- **Revisões monotônicas globais em anéis/tiles:** ao evictar um tile, não reinicie `revision` em `0` sem expurgar filas assíncronas (`ready`) — use contador monotônico do anel (`nextRevision += 1`).
- **Ownership simétrico de `dispose()` e caminhos de falha:**
  - `instantiateModelsToScene(..., cloneMaterials=true)` exige descartar os materiais clonados quando `attachPart` retornar `false`.
  - Se `Mesh.MergeMeshes` retornar `null`, descarte os `ShaderMaterial`s já criados (e remova de `onBeforeRenderObservable`).
  - `new Engine(...)` e `new Scene(...)` ficam dentro do `try/catch` de montagem com cleanup determinístico.
  - Todo `cast(mesh)` no `ShadowGenerator` exige `removeShadow(mesh)` no descarte.
  - Fetches de textura/worker devem abortar no `dispose()` da própria textura/recurso, não só em `scene.onDisposeObservable`.
- **Pools e filas sempre limitados:** nunca faça `push()` em arrays de telemetria (`recentWork`) podados apenas com painel aberto; use ring buffer no `push`. Todo re-enfileiramento após crash de worker exige `maxRetries`.
- **Hot-loop limpo:** proibido alocar `Vector3`, `Set`, `{ ...spread }` ou `.map()` por quadro quando nada mudou ou o frame será descartado.

## 4. Fail-Closed, Timeout Real & Observabilidade

- **Falha de Redis em consumidor Kafka não pode retornar `0` eterno:** se o contador de falhas falhar, use fallback limitado local para garantir que *poison pills* cheguem à DLQ.
- **Timeout sem cancelamento acumula conexões:** prefira `AbortSignal`/statement timeout ao invés de `Promise.race` nu.
- **Zero fallback silencioso entre modos de transporte ou perda de estorno:** `stdio → in-memory` no MCP e falhas em `settleDailyBudget` exigem log estruturado e métrica (ou falha explícita).
- **Validação de ownership/estado antes de efeito em storage externo (S3/R2):** nunca faça upload antes de checar no banco se o usuário é dono e se a revisão/status permite edição.

## 5. Borda HTTP/Edge & CI/Deploy

- **Comparação de origem exige `URL`:** nunca use `str.startsWith(origin)` (aceita `api.site.com.evil.com`); faça `new URL(location, upstreamBase).origin === upstreamBase.origin`.
- **Proxy WebSocket exige timeout e log sanitizado:** aplique `AbortSignal.timeout` e não engula exceção sem diagnóstico.
- **Deploy diferencial precisa comparar contra o último SHA publicado:** em `workflow_run`, nunca confie apenas em `/commits/${head_sha}`; se a comparação falhar ou exceder limite, falhe fechado (`api: true, web: true`).

## 6. Anti-Mock-Mirroring (Qualidade de Testes)

Antes de aceitar qualquer `.spec.ts`, responda:
1. O teste **falharia** se o bug original voltasse (evicção + reentrada de tile, `logout()` durante `refresh`, duas chamadas `Promise.all` simultâneas, `offset > 0`, `attachPart` retornando `false`)?
2. O teste está **provando a invariante**, e não copiando um valor atual suspeito (como `skip: 0`) só para fechar cobertura?
3. Há **concorrência real** (Testcontainers) ou `NullEngine` real onde mocks de `$transaction`/`Scene` esconderiam o defeito?

## 7. Checklist de Fechamento (Obrigatório)

1. Rode `npm run audit:sonar:loc` se tocou `apps/` ou `packages/` — não estoure o orçamento do SonarCloud Free.
2. Rode o agente `auditor-de-blindagem` no diff antes do push quando tocar auth, sessão, concorrência, WS, Kafka, Devkit, Babylon/workers, proxy ou CI/deploy.
3. Toda nova classe de falha corrigida ganha trava em `scripts/invariants-parity-checks.mjs` (ou equivalente) + caso regressivo em `scripts/quality-gate.spec.mjs`.
