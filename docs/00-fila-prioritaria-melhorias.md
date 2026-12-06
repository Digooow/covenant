# Fila Prioritária de Melhorias e Correções — Covenant Engine

> **Regra de Governança do Projeto:** A única precedência acima desta fila é a **Prioridade 0 (`P0-CI`) de CI/CD & SonarQube** ([`21-qualidade-de-codigo-sonarqube-e-regras.md`](21-qualidade-de-codigo-sonarqube-e-regras.md) + [`AGENTS.md §0`](../AGENTS.md#0-prioridade-máxima-absoluta-regras-de-cicd--portão-sonarqube-sempre-à-frente-do-resto)): se o CI/CD ou o SonarCloud acusar qualquer issue, vulnerabilidade ou duplicação, ela deve ser corrigida antes de avançar em qualquer item deste backlog.
> Abaixo do portão `P0-CI`, todo item listado neste documento tem **prioridade máxima (P0/P1)** na fila de execução do **Covenant Engine** e deve ser tratado antes de abrir novas expansões no roadmap geral ([`00-visao-geral-e-roadmap.md`](00-visao-geral-e-roadmap.md)).

---

## 1. Pendências Prioritárias (Backlog Ativo)

| ID | Prioridade | Área | Item / Descrição | Critério de Conclusão |
| :--- | :---: | :--- | :--- | :--- |
| **MEL-08-INFRA** | **P0** | Observabilidade Cloud (Operação) | **Ativação Externa de APM & Analytics:** ativar Cloudflare Web Analytics no Dashboard (ajustando CSP em `_headers` se script externo), configurar `SENTRY_DSN` e `OTEL_EXPORTER_OTLP_ENDPOINT` na Azure Container Apps e criar monitor em `/health/ready` ([doc 22](22-observabilidade-em-producao-uso-e-painel-admin.md)). *(Contadores `business_*` no código já concluídos.)* | Eventos e crashes de produção visíveis no Sentry/Grafana Cloud e Web Analytics ativo. |
| **MEL-14** | **P1** | Gameplay & Mundo (`/mundo`, `/combate`) | **Motor Explorável 3D + Sistema de Combate Autoral:** evoluir o protótipo `/mundo/explorar` e `/combate` com biomas completos em Babylon.js 9 + Havok WASM, sistema de combate tático e catálogo original ATLAS-82 aprovado pelo gate de assets. | Primeiro bioma jogável e loop de combate validados ponta a ponta via BFF + E2E. |
| **MEL-07-OPS** | **P1** | Growth & Search Console (Operação) | **Verificação Search Console pós-Domínio:** registrar domínio customizado (Student Pack), validar `sitemap.xml` no Google Search Console e revisar previews sociais Open Graph após publicação ([Growth & SEO](growth-e-marketing/01-seo-tecnico-e-google.md)). *(Arquivos `robots.txt`, `sitemap.xml` e `SeoMetaService` já concluídos.)* | Propriedade verificada no Search Console com indexação apenas de `/`, `/inicio` e `/personagem`. |

---

## 2. Entregas Concluídas

| ID | Área | Mudança Aplicada | Status |
| :--- | :--- | :--- | :---: |
| **ENT-COV-01** | Separação & Anti-IP | Repositório independente **Covenant** extraído com `@covenant/shared`, `@covenant/mcp`, `covenant-api`, `covenant-web`, modelo `Account`/`AccountRole`, tokens CSS `--game-*`, classes `.cov-*` e gate `npm run audit:boundaries` (`0` violações). | Concluído |
| **ENT-COV-02** | Estúdio 3D `/personagem` | Criação livre (*classless*), radar heptagonal, skill practice sem nível, classes emergentes, 15 profissões, bazar e Holograma 3D em **Babylon.js 9 + Havok WASM** com modelos `.glb` CC0. | Concluído |
| **ENT-COV-03** | Devkit IA + RAG + MCP | `DevkitAgentModule` (LangChain + LangGraph + Gemini + fallback determinístico), `PostgresSaver` HITL, `@covenant/mcp/server` (`10` tools, `5` resources `covenant://devkit/*`, `3` prompts) e RAG híbrido (`pgvector` + FTS `tsvector` + RRF). | Concluído |
| **ENT-COV-04** | Pipeline Blender & `ATLAS-82` | Add-on [`atlas_studio_addon.py`](../scripts/blender/atlas_studio_addon.py), paleta `ATLAS-82` e gate [`game-assets-gate.mjs`](../scripts/game-assets-gate.mjs) validando integridade de sprites/modelos/manifests. | Concluído |
| **MEL-02** | Tela Inicial (`/inicio`) | **Evolução do Hub Inicial:** cards vivos de **Personagem Ativo & Aventura** (`ActiveCharacterStore`) e **Pulso do Mundo & Serviços** (`SystemStatusStore` + `WorldTickerStore`), atalhos para `/mundo/explorar` e `/biblioteca`, e estados completos (loading/empty/error/retry) validados em testes unitários e `audit:ui`. | Concluído |
| **MEL-08** | Telemetria de Domínio | Instrumentação dos 4 contadores `business_account_registrations_total`, `business_account_logins_total`, `business_character_created_total` e `business_devkit_runs_total` (zero PII nos labels) em `OpenTelemetryService` + `TelemetrySnapshotSchema` + serviços Auth/Characters/Devkit. | Concluído |
| **MEL-09** | Painel Admin (`/admin`) | `AdminModule` (`/api/v1/admin/*` com `@Roles('ADMIN')`, `@Scopes('ops:admin')`, `AdminMfaGuard`, `AccountThrottlerGuard` 30/min, `AuditLog`, projeção estrita e `SCAN`/`UNLINK` seguro) + rota lazy Angular `/admin` (`adminGuard` + 6 abas em `admin-console/` + atalho condicional em `HudUserMenuComponent`). | Concluído |
| **MEL-07** | SEO Técnico | `robots.txt` e `sitemap.xml` em `apps/web/public/`, meta tags padrão em `index.html` e `SeoMetaService` dinâmico por rota (`index,follow` em `/`, `/inicio`, `/personagem`; `noindex,nofollow` em rotas privadas) sem scripts inline (CSP estrita). | Concluído |

---

## 3. Template para Registrar Novas Melhorias

```markdown
| **MEL-XX** | **P0/P1** | Módulo | **Título curto:** descrição objetiva da necessidade e comportamento esperado. | Critério mensurável de conclusão. |
```
