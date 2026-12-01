# Fila Prioritária de Melhorias e Correções — Covenant Engine

> **Regra de Governança do Projeto:** A única precedência acima desta fila é a **Prioridade 0 (`P0-CI`) de CI/CD & SonarQube** ([`21-qualidade-de-codigo-sonarqube-e-regras.md`](21-qualidade-de-codigo-sonarqube-e-regras.md) + [`AGENTS.md §0`](../AGENTS.md#0-prioridade-máxima-absoluta-regras-de-cicd--portão-sonarqube-sempre-à-frente-do-resto)): se o CI/CD ou o SonarCloud acusar qualquer issue, vulnerabilidade ou duplicação, ela deve ser corrigida antes de avançar em qualquer item deste backlog.
> Abaixo do portão `P0-CI`, todo item listado neste documento tem **prioridade máxima (P0/P1)** na fila de execução do **Covenant Engine** e deve ser tratado antes de abrir novas expansões no roadmap geral ([`00-visao-geral-e-roadmap.md`](00-visao-geral-e-roadmap.md)).

---

## 1. Pendências Prioritárias (Backlog Ativo)

| ID | Prioridade | Área | Item / Descrição | Critério de Conclusão |
| :--- | :---: | :--- | :--- | :--- |
| **MEL-02** | **P0** | Tela Inicial (`/inicio`) | **Evolução do Hub Inicial:** enriquecer `/inicio` com resumos vivos da conta, atalhos para o personagem ativo, progresso no mundo e notificações sem poluir o HUD. | Hub com estados completos (loading/empty/error) aprovado no `audit:ui` e E2E Playwright. |
| **MEL-08** | **P0** | Observabilidade & Analytics de Produção | **Visibilidade Real de Uso, Cadastros e Saúde:** ativar Cloudflare Web Analytics, `SENTRY_DSN`, exportação OTLP e métricas de domínio (`business_account_registrations_total`, `business_account_logins_total`, `business_character_created_total`, `business_devkit_runs_total`) em `OpenTelemetryService` / `@covenant/shared` sem PII nos labels ([doc 22](22-observabilidade-em-producao-uso-e-painel-admin.md)). | Métricas de domínio expostas no snapshot OTel/Prometheus sem violar CSP/LGPD. |
| **MEL-09** | **P0** | Painel Admin (`/admin` — Ops Console) | **Tela de Admin Integrada para Contas, Banco, Redis, Kafka e Telemetria:** implementar módulo `AdminModule` (`/api/v1/admin/*` com `@Roles('ADMIN')`, `@Scopes('ops:admin')`, `AccountThrottlerGuard` e trilha em `AuditLog`) e rota lazy Angular `/admin` ([doc 22](22-observabilidade-em-producao-uso-e-painel-admin.md)). | Operador `ADMIN` com MFA consulta métricas operacionais com testes bloqueando `VISITOR`/`PLAYER`/`MODERATOR` (`403`) e bundle `<= 501 kB`. |
| **MEL-14** | **P1** | Gameplay & Mundo (`/mundo`, `/combate`) | **Motor Explorável 3D + Sistema de Combate Autoral:** evoluir as pré-visualizações em `/mundo` e `/combate` com instanciação Babylon.js 9 + Havok WASM, sincronização autoritativa em `/ws/world` e catálogo original ATLAS-82 aprovado pelo gate de assets. | Primeiro bioma jogável e loop de combate validados ponta a ponta via BFF + E2E. |
| **MEL-07** | **P1** | Growth & SEO Técnico | **Descoberta & Previews Sociais:** adicionar `robots.txt` e `sitemap.xml` em `apps/web/public/`, meta tags Open Graph/JSON-LD e `SeoMetaService` por rota ([Growth & SEO](growth-e-marketing/01-seo-tecnico-e-google.md)). | Rotas públicas indexáveis com `noindex` em rotas privadas e previews sociais válidos. |

---

## 2. Entregas Concluídas no Marco Inicial do Repositório

| ID | Área | Mudança Aplicada | Status |
| :--- | :--- | :--- | :---: |
| **ENT-COV-01** | Separação & Anti-IP | Repositório independente **Covenant** extraído com `@covenant/shared`, `@covenant/mcp`, `covenant-api`, `covenant-web`, modelo `Account`/`AccountRole`, tokens CSS `--game-*`, classes `.cov-*` e gate `npm run audit:boundaries` (`0` violações). | Concluído |
| **ENT-COV-02** | Estúdio 3D `/personagem` | Criação livre (*classless*), radar heptagonal, skill practice sem nível, classes emergentes, 15 profissões, bazar e Holograma 3D em **Babylon.js 9 + Havok WASM** com modelos `.glb` CC0. | Concluído |
| **ENT-COV-03** | Devkit IA + RAG + MCP | `DevkitAgentModule` (LangChain + LangGraph + Gemini + fallback determinístico), `PostgresSaver` HITL, `@covenant/mcp/server` (`10` tools, `5` resources `covenant://devkit/*`, `3` prompts) e RAG híbrido (`pgvector` + FTS `tsvector` + RRF). | Concluído |
| **ENT-COV-04** | Pipeline Blender & `ATLAS-82` | Add-on [`atlas_studio_addon.py`](../scripts/blender/atlas_studio_addon.py), paleta `ATLAS-82` e gate [`game-assets-gate.mjs`](../scripts/game-assets-gate.mjs) validando integridade de sprites/modelos/manifests. | Concluído |

---

## 3. Template para Registrar Novas Melhorias

```markdown
| **MEL-XX** | **P0/P1** | Módulo | **Título curto:** descrição objetiva da necessidade e comportamento esperado. | Critério mensurável de conclusão. |
```
