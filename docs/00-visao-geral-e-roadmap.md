# 00 — Visão Geral e Roadmap do Covenant Engine

> **Foco do Produto:** Motor e plataforma full-stack para RPG autoral estilizado ("Atlas Vivo"), unindo **Angular 22 (Zoneless + Signals)**, **Babylon.js 9 + Havok Physics WASM**, **NestJS 11 BFF**, **PostgreSQL (`pgvector` + Prisma 6.19)**, **Redis 7**, **Kafka/Redpanda**, **Servidor MCP `@covenant/mcp`** e **Orquestração LangGraph + Gemini**.

## 1. Visão Executiva do Produto

O **Covenant Engine** separa integralmente a experiência do jogo autoral em um monorepo próprio com **propriedade intelectual original (`ATLAS-82`)**, design tátil com tokens exclusivos `--game-*` e zero dependência de franquias externas (`npm run audit:boundaries`).

- **Entrada & Navegação:** Tela de Título (`/`, `TitleScreenComponent` sem barra superior) → Hub Inicial (`/inicio`, `HomeHubComponent`) → **Estúdio de Personagem (`/personagem`)**, **Assistente Devkit IA (`/devkit`)**, **Mundo (`/mundo`)** e **Combate (`/combate`)**.
- **Detecção Automática de Hardware (`ULTRA` / `BALANCED` / `LITE`):** throttling adaptativo, proteção `webglcontextlost`, `prefers-reduced-motion` e orçamento de bundle `<= 501 kB` validados por [`11 — Desempenho Ponta a Ponta`](11-performance-hardware-gates-e-mobile.md).

---

## 2. Diagrama de Contexto da Plataforma

```mermaid
flowchart TB
  Visitor["Visitante (Sem Login)"] --> Title["Tela Inicial (/) -> Hub (/inicio)"]
  Account["Conta Autenticada (Sessão BFF Redis)"] --> Title

  Title -->|"Prévia Pública"| CharPreview["/personagem (Holograma 3D + Simulação)"]
  Title -->|"Sessão BFF"| AuthHub["Hub + Dock do Covenant Engine"]

  AuthHub --> CharCloud["/personagem (Persistência + Alocação ACID)"]
  AuthHub --> Devkit["/devkit (LangGraph + RAG + @covenant/mcp + HITL)"]
  AuthHub --> World["/mundo (Explorável 3D — Roadmap)"]
  AuthHub --> Combat["/combate (Combate Tático — Roadmap)"]

  CharPreview -->|"HTTP REST"| NestAPI["covenant-api (NestJS + WebSockets)"]
  CharCloud -->|"HTTP REST + WS"| NestAPI
  Devkit -->|"HTTP REST + HITL"| NestAPI

  NestAPI --> PG[("PostgreSQL + pgvector (Prisma ORM)")]
  NestAPI --> RD[("Redis 7 (Sessão BFF, Cache & Rate Limit)")]
  NestAPI --> Kafka[["Apache Kafka / Redpanda (Outbox)"]]
  NestAPI --> S3[("Object Storage MinIO / S3")]
```

---

## 3. Pilares Funcionais e Controle de Acesso

| Funcionalidade | Visitante (Sem Login) | Conta Autenticada (`Account`) | Motivo Arquitetural |
| :--- | :---: | :---: | :--- |
| **Tela Inicial (`/`) & Hub (`/inicio`)** | Permitido | Permitido | Recepção e acesso às áreas do jogo |
| **Estúdio de Personagem — Prévia 3D (`/personagem`)** | Permitido (Rascunho Local) | Permitido (Persistência + Alocação) | Criação livre (*classless*) preservando rascunho até login |
| **Assistente Devkit IA (`/devkit`)** | Bloqueado (`authGuard` + `devkitGuard`) | Permitido apenas para `ADMIN` (ou modo dev; Opt-in LGPD + HITL) | Execução controlada via LangGraph, orçamento Redis Lua e trilha `AuditLog` |
| **Mundo (`/mundo`) & Combate (`/combate`)** | Bloqueado (`authGuard`) | Em construção (preview de status) | Módulos de gameplay conectados ao estado persistente e `/ws/world` |

---

## 4. Roadmap Incremental

| Etapa | Nome da Entrega | Status | Escopo Principal |
| :--- | :--- | :---: | :--- |
| **Marco 1** | **Núcleo Independente Covenant Engine** | **Concluído** | Workspaces `@covenant/shared`, `@covenant/mcp`, `covenant-api`, `covenant-web`; esquema Prisma limpo (`11` modelos, `4` enums); IAM BFF (`Account`, TOTP, Passkeys, OAuth, LGPD); tokens `--game-*` + Anti-IP (`audit:boundaries`). |
| **Marco 2** | **Estúdio 3D & Pipeline Blender `ATLAS-82`** | **Concluído** | Holograma Babylon.js 9 + Havok WASM (`/personagem`), modelos `.glb` CC0, add-on `atlas_studio_addon.py` e gate `assets:gate`. |
| **Marco 3** | **Devkit IA + RAG Híbrido + MCP** | **Concluído** | `DevkitAgentModule` com `StateGraph`, `PostgresSaver`, `@covenant/mcp/server`, RAG `pgvector` + FTS e interface `/devkit`. |
| **Marco 4** | **Observabilidade Produção & Painel `/admin`** | **Concluído (Código) / Ops Cloud** | Métricas de domínio (`business_*`) sem PII, `AdminModule` (`/api/v1/admin/*` + `AdminMfaGuard`), Ops Console `/admin` e SEO técnico (`MEL-07`, `MEL-08`, `MEL-09`); resta ativação externa de OTLP (Grafana Cloud)/Web Analytics/monitor de uptime/Search Console (sem Sentry por decisão de evitar ferramenta duplicada). |
| **Marco 5** | **Exploração do Mundo (`/mundo`) & Combate (`/combate`)** | **Planejado** | Cenas 3D navegáveis no Babylon.js 9 + Havok WASM, ferramenta de voo/navegação livre do criador (`MEL-34`), ferramenta unificada de cenários, plantio, construção e criação de vilas/cidades (`MEL-35`), inventário, criaturas `ATLAS-82` e loop tático em tempo real (`MEL-14`). |

---

## 5. Índice da Documentação Arquitetural

- [01 — Arquitetura do Monorepo e Padrões de Engenharia](01-arquitetura-monorepo-e-padroes.md)
- [02 — Front-end Angular, HUD e Gerenciamento de Estado](02-frontend-angular-hud-e-estado.md)
- [03 — Motores Gráficos: Babylon.js 9, Havok WASM & Blender Atlas Studio](03-motores-graficos-phaser-e-threejs.md)
- [04 — Back-end NestJS, Autenticação e Segurança](04-backend-nestjs-auth-e-seguranca.md)
- [05 — Banco de Dados PostgreSQL e Prisma ORM](05-banco-de-dados-postgresql-e-prisma.md)
- [06 — Cache com Redis e Mensageria com Apache Kafka / Redpanda](06-cache-redis-e-eventos-kafka.md)
- [10 — Infraestrutura Docker, Observabilidade e CI/CD](10-infraestrutura-docker-ci-cd-e-deploy.md)
- [11 — Desempenho Ponta a Ponta, Detecção de Hardware, Mobile e Release Gates](11-performance-hardware-gates-e-mobile.md)
- [13 — Dossiê Completo de Segurança e Blindagem](13-dossie-de-seguranca-e-blindagem.md)
- [14 — Status Real da Implementação e Changelog](14-status-e-changelog-implementacao.md)
- [16 — Cookies, Privacidade (LGPD) e Levantamento de Requisitos](16-cookies-lgpd-e-requisitos.md)
- [17 — Plano SOLID, Clean Code e Engenharia Big Tech](17-plano-solid-clean-code-e-engenharia-big-tech.md)
- [18 — Auditoria Técnica e Plano de Dívida Técnica (`ARCHITECTURE.md`)](18-auditoria-e-plano-divida-tecnica-arquitetura.md)
- [19 — Observabilidade Híbrida: OpenTelemetry, Prometheus, Loki, Tempo e Grafana](19-observabilidade-telemetria-e-monitoramento.md)
- [20 — Polimento Visual e Design System Front-end](20-polimento-visual-e-design-system-frontend.md)
- [21 — Prioridade Máxima: Qualidade de Código, SonarQube e Regras de CI/CD](21-qualidade-de-codigo-sonarqube-e-regras.md)
- [22 — Observabilidade em Produção e Painel Admin (`/admin`)](22-observabilidade-em-producao-uso-e-painel-admin.md)
- [23 — Registro da Separação Arquitetural](23-plano-separacao-e-evolucao-ia-infra.md)
- [24–28 — Guias IA/MCP/RAG/LangGraph/Blender](24-diagnostico-erros-ia-mcp-rag-infra.md)
- [Growth — SEO Técnico, Comunidades e Métricas](growth-e-marketing/README.md)
