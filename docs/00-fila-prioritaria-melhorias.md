# Fila Prioritária de Melhorias e Correções — Covenant Engine

> **Regra de Governança do Projeto:** A única precedência acima desta fila é a **Prioridade 0 (`P0-CI`) de CI/CD & SonarQube** ([`21-qualidade-de-codigo-sonarqube-e-regras.md`](21-qualidade-de-codigo-sonarqube-e-regras.md) + [`AGENTS.md §0`](../AGENTS.md#0-prioridade-máxima-absoluta-regras-de-cicd--portão-sonarqube-sempre-à-frente-do-resto)): se o CI/CD ou o SonarCloud acusar qualquer issue, vulnerabilidade ou duplicação, ela deve ser corrigida antes de avançar em qualquer item deste backlog.
> Abaixo do portão `P0-CI`, todo item listado neste documento tem **prioridade máxima (P0/P1)** na fila de execução do **Covenant Engine** e deve ser tratado antes de abrir novas expansões no roadmap geral ([`00-visao-geral-e-roadmap.md`](00-visao-geral-e-roadmap.md)).

---

## 1. Pendências Prioritárias (Backlog Ativo)

> **Ordem de execução (2026-12-06):** MEL-15 é a prioridade nº 1 do produto. MEL-16 roda isolado. Em paralelo, sem conflito de arquivos: MEL-17, MEL-20, MEL-21 e MEL-22. MEL-18, MEL-19 e MEL-23 mexem no mundo e entram em sequência depois do MEL-15.

| ID | Prioridade | Área | Item / Descrição | Critério de Conclusão |
| :--- | :---: | :--- | :--- | :--- |
| **MEL-15** | **P0** | Mundo Persistente (`/mundo/explorar`) | **Prioridade nº 1 do produto: um mundo para os jogadores, mesmo vazio.** Mapa navegável estável onde contas logadas entram, andam e se veem em tempo real, servindo de base para biomas, combate e conteúdo futuro. | Jogador logado entra no mundo em produção, se move e vê outros jogadores conectados, validado por E2E. |
| **MEL-16** | **P0** | CI/CD & Segurança (`P0-CI`) | **CI verde no `main`:** corrigir os 3 alertas do CodeQL (ReDoS em `structured-logger.service.ts`, cookie sem flag segura em `session-cookies.util.ts`, hash fraco em `crypto.service.ts`) e os 3 code smells do SonarCloud, com regressão em `scripts/quality-gate.spec.mjs`. Executar isolado, sem PRs paralelos na API. | CodeQL e Quality Gate do SonarCloud verdes no `main`. |
| **MEL-17** | **P1** | CI/CD (Deploy) | **Deploy condicionado ao CI:** `deploy.yml` hoje publica a cada push no `main` mesmo com CI vermelho; passar a publicar só após o CI concluir com sucesso. | Push com CI vermelho não dispara deploy na Azure nem no Cloudflare Pages. |
| **MEL-18** | **P1** | Mundo Multiplayer (API) | **Adapter Redis do Socket.IO:** o fan-out de `/ws/world-sync` é por instância; ligar o adapter Redis para o mundo funcionar com mais de 1 réplica. Depois do MEL-16 (mexe em `apps/api`). | Dois jogadores conectados a réplicas diferentes se veem no mesmo mapa (teste de integração). |
| **MEL-19** | **P1** | Mundo (Aparência) | **Aparência sincronizada no mundo:** incluir a aparência do personagem (`bodyModel`, cores) no payload de presença (`world-sync.schemas.ts`, gateway e cena) no lugar do visual sorteado por `accountId`. Depois do MEL-15/MEL-18 e da escolha do pack de personagens CC0. | Jogadores remotos aparecem com a aparência salva no personagem. |
| **MEL-20** | **P1** | Livros (Operação) | **Storage de livros em produção:** configurar R2/S3 (`S3_ENABLED`, credenciais e `S3_BUCKET_SAVES`) na Azure Container Apps para `/api/v1/books` sair do `503`. Depende das chaves do responsável. | Criar, salvar e ler um livro em produção sem erro. |
| **MEL-21** | **P1** | Combate (`/combate`) | **Primeiro protótipo de combate tático:** domínio no `@covenant/shared`, módulo na API e tela nova, em pastas próprias para não conflitar com o mundo. Parte do MEL-14. | Loop de combate jogável ponta a ponta com testes unitários e E2E. |
| **MEL-22** | **P1** | Repositório (Higiene) | **Raiz do repositório limpa:** mover as 15 imagens de referência (~26 MB) commitadas na raiz para `art-source/` (fora do git) ou para a pasta de assets aprovada pelo `assets:gate`. Requer aprovação do responsável. | Nenhuma imagem solta na raiz do repositório. |
| **MEL-23** | **P1** | Mundo (Bioma) | **Primeiro bioma jogável:** terreno, colisão Havok e assets CC0 aprovados pelo gate ATLAS-82 no mapa do MEL-15. Depende do pack escolhido. Parte do MEL-14. | Bioma navegável sem erros de console em 1440×900 e 375×812. |
| **MEL-08-INFRA** | **P0** | Observabilidade Cloud (Operação) | **Ativação Externa de APM & Analytics** *(OTLP/Grafana Cloud já ativo no Azure desde 2026-12-06; Web Analytics ativado no Cloudflare e monitor de uptime criado no Better Stack; restam deploy e confirmar dados no Grafana)*: ativar Cloudflare Web Analytics no Dashboard (ajustando CSP em `_headers` se script externo), configurar `OTEL_EXPORTER_OTLP_ENDPOINT` e o segredo `OTEL_EXPORTER_OTLP_HEADERS` (Grafana Cloud Free) na Azure Container Apps e criar monitor em `/health/ready` ([doc 22](22-observabilidade-em-producao-uso-e-painel-admin.md)). *(Contadores `business_*` no código já concluídos.)* | Métricas, traces e logs de erro de produção visíveis no Grafana Cloud, Web Analytics ativo e monitor de uptime criado. *(Decisão: **sem Sentry** por ora, para evitar duplicidade de ferramenta; o reporter e as variáveis `SENTRY_*` foram removidos do código. Reavaliar quando houver usuários reais e crashes de UI.)* |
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
