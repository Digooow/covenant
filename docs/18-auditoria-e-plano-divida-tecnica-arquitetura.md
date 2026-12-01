# 18 — Auditoria Arquitetural & Dívida Técnica — Covenant Engine

> **Contrato normativo:** As regras completas de arquitetura, SOLID, Clean Code, concorrência distribuída e portão SonarQube estão consolidadas em [`ARCHITECTURE.md`](ARCHITECTURE.md) e [`AGENTS.md`](../AGENTS.md). Este documento registra os critérios auditados e o estado de conformidade do **Covenant Engine**.

---

## 1. Score de Conformidade Arquitetural (Covenant Baseline)

| Eixo | Pilar Auditado | Status | Evidências Verificadas no Repositório |
| :--- | :--- | :---: | :--- |
| **1** | **Portão CI/CD & SonarQube (`P0-CI`)** | **Conforme** | [`eslint.base.mjs`](../eslint.base.mjs) (`complexity <= 15`, `max-depth: 3`, `max-lines: 300/200`, `no-explicit-any: error`), [`sonar-parity-rules.mjs`](../scripts/sonar-parity-rules.mjs), [`sonar-cpd-parity.mjs`](../scripts/sonar-cpd-parity.mjs) (`0%` Type-1/Type-2 CPD), [`quality-gate.spec.mjs`](../scripts/quality-gate.spec.mjs). |
| **2** | **Separação Anti-IP & Fronteiras** | **Conforme** | [`audit-game-boundaries.mjs`](../scripts/audit-game-boundaries.mjs) (`npm run audit:boundaries`) + [`game-assets-gate.mjs`](../scripts/game-assets-gate.mjs) (`ATLAS-82`) executados nos hooks locais e no [`ci.yml`](../.github/workflows/ci.yml). |
| **3** | **SoC: Controllers Finos & Repositórios Isolados** | **Conforme** | `AuthModule` (5 repositórios ISP + portas DIP), `CharactersModule` (`CharacterRepository`), `DevkitAgentModule` (`DevkitThreadRepository` + `DevkitRagRepository`), `EventsModule` (`OutboxEventRepository`), validação integral com `ZodValidationPipe` + `@covenant/shared`. |
| **4** | **Concorrência & Estado Distribuído** | **Conforme** | Sem escrita no Redis antes de constraint `UNIQUE` (`P2002`); Lua scripts atômicos em `RedisService` / `RedisThrottlerStorage`; rollback de lock idempotente em `BaseIdempotentKafkaConsumer`; *atomic lease* CTE no `OutboxEventRepository`. |
| **5** | **DIP Front-end, Design System & Acessibilidade** | **Conforme** | Zero `document.querySelector` em stores/services; diretivas declarativas (`[covRequiresAccount]`, `[covMainHeading]`, `[covMainLandmark]`, `dialog[covDialogLightDismiss]`); tokens exclusivos `--game-*` e classes `.cov-*`; portão automatizado [`ui-quality-gate.mjs`](../scripts/ui-quality-gate.mjs). |

---

## 2. Próximas Melhorias Arquiteturais (Backlog Técnico)

- **Observabilidade de Produção & Painel `/admin` (`MEL-08` / `MEL-09`):** instrumentar métricas de negócio (`business_account_*`, `business_character_*`, `business_devkit_*`) em `OpenTelemetryService` e implementar endpoints/UI administrativos auditados em `AuditLog`.
- **Evolução Gameplay 3D (`MEL-14`):** manter o mesmo padrão de portas DIP (`core/engine-ports/`) ao ativar cenas completas em `/mundo` e `/combate` sobre Babylon.js 9 + Havok WASM.
