# 00 — Visão Geral e Roadmap do Covenant Engine

> **Plataforma Oficial (`ADR-0003`, 2026-12-28 — [Plano de Migração UE 5.9](43-plano-migracao-unreal.md)):** o cliente 3D do Covenant agora é **Desktop em Unreal Engine 5.9 + C++20** (servidor do mundo em **C# / .NET 10**). A **versão Web 3D** (**Babylon.js 9 + Havok WASM + `world-sandbox/`**) foi **descontinuada e congelada**, mantida apenas como referência técnica para migração e vetores de teste até a Etapa 6 do `doc 43`. Permanecem neste repositório a API NestJS, o gerador offline, os GDDs e o futuro portal web de gerenciamento e chat sem 3D.

> **Foco do Produto (histórico da arquitetura full-stack):** Motor e plataforma full-stack para RPG autoral estilizado ("Atlas Vivo"), unindo **Angular 22 (Zoneless + Signals)**, **Babylon.js 9 + Havok Physics WASM** _(legado/referência congelada — ver `ADR-0003`)_, **NestJS 11 BFF**, **PostgreSQL (`pgvector` + Prisma 6.19)**, **Redis 7**, **Kafka/Redpanda**, **Servidor MCP `@covenant/mcp`** e **Orquestração LangGraph + Gemini**.

## 1. Visão Executiva do Produto

O **Covenant Engine** separa integralmente a experiência do jogo autoral em um monorepo próprio com **propriedade intelectual original (`ATLAS-82`)**, design tátil com tokens exclusivos `--game-*` e zero dependência de franquias externas (`npm run audit:boundaries`).

- **Entrada & Navegação:** Tela de Título (`/`, `TitleScreenComponent` sem barra superior) → Hub Inicial (`/inicio`, `HomeHubComponent`) → **Estúdio de Personagem (`/personagem`)**, **Exploração 3D (`/mundo/explorar`)**, **Biblioteca de Crônicas (`/biblioteca`)**, **Assistente Devkit IA (`/devkit`, `ADMIN`/`dev:web`)**, **Ops Console Admin (`/admin`, `ADMIN` + MFA)**, **Mundo (`/mundo`)** e **Combate (`/combate`)**.
- **Detecção Automática de Hardware (`ULTRA` / `BALANCED` / `LITE`):** throttling adaptativo, proteção `webglcontextlost`, `prefers-reduced-motion` e orçamento de bundle inicial (`750 kB` aviso / `950 kB` erro no `angular.json`) validados por [`11 — Desempenho Ponta a Ponta`](11-performance-hardware-gates-e-mobile.md).

---

## 2. Diagrama de Contexto da Plataforma

```mermaid
flowchart TB
  Visitor["Visitante (Sem Login)"] --> Title["Tela Inicial (/) -> Hub (/inicio)"]
  Account["Conta Autenticada (Sessão BFF Redis)"] --> Title

  Title -->|"Prévia Pública"| CharPreview["/personagem (Holograma 3D + Simulação)"]
  Title -->|"Sessão BFF"| AuthHub["Hub + Dock do Covenant Engine"]

  AuthHub --> CharCloud["/personagem (Persistência + Alocação ACID)"]
  AuthHub --> Books["/biblioteca (Crônicas + S3 + Outbox)"]
  AuthHub --> Explore["/mundo/explorar (Mundo 3D Compartilhado Ativo)"]
  AuthHub --> Devkit["/devkit (LangGraph + RAG + @covenant/mcp + HITL)"]
  AuthHub --> Admin["/admin (Ops Console ADMIN + 2FA)"]
  AuthHub --> World["/mundo (Prévia) & /combate (Roadmap)"]

  CharPreview -->|"HTTP REST"| NestAPI["covenant-api (NestJS + WebSockets)"]
  CharCloud -->|"HTTP REST + WS"| NestAPI
  Books -->|"HTTP REST + S3"| NestAPI
  Explore -->|"WS /ws/world-sync"| NestAPI
  Devkit -->|"HTTP REST + HITL"| NestAPI
  Admin -->|"HTTP REST + MFA"| NestAPI

  NestAPI --> PG[("PostgreSQL + pgvector (Prisma ORM)")]
  NestAPI --> RD[("Redis 7 (Sessão BFF, Cache & Rate Limit)")]
  NestAPI --> Kafka[["Apache Kafka / Redpanda (Outbox)"]]
  NestAPI --> S3[("Object Storage MinIO / S3")]
```

---

## 3. Pilares Funcionais e Controle de Acesso

| Funcionalidade                                          |          Visitante (Sem Login)          |                                    Conta Autenticada (`Account`)                                    | Motivo Arquitetural                                                                                             |
| :------------------------------------------------------ | :-------------------------------------: | :-------------------------------------------------------------------------------------------------: | :-------------------------------------------------------------------------------------------------------------- |
| **Tela Inicial (`/`) & Hub (`/inicio`)**                |                Permitido                |                                              Permitido                                              | Recepção e acesso às áreas do jogo                                                                              |
| **Estúdio de Personagem — Prévia 3D (`/personagem`)**   |       Permitido (Rascunho Local)        |                                 Permitido (Persistência + Alocação)                                 | Criação livre (_classless_) preservando rascunho até login                                                      |
| **Assistente Devkit IA (`/devkit`)**                    | Bloqueado (`authGuard` + `devkitGuard`) |                   Permitido apenas para `ADMIN` (ou modo dev; Opt-in LGPD + HITL)                   | Execução controlada via LangGraph, orçamento Redis Lua e trilha `AuditLog`                                      |
| **Biblioteca (`/biblioteca`, `/biblioteca/moderacao`)** |         Bloqueado (`authGuard`)         | Permitido (Leitura, rascunho, assinatura e publicação; `/moderacao` restrita a `MODERATOR`/`ADMIN`) | Livros persistidos com revisão otimista no Postgres + MinIO/S3 e fila de moderação                              |
| **Exploração 3D (`/mundo/explorar`)**                   |         Bloqueado (`authGuard`)         |                          Ativo (Protótipo compartilhado `/ws/world-sync`)                           | Mundo persistente _Terras de Porto Alvor_ em planeta `200 × 200 km`, biomas, Havok, céu/clima reais e `PerfHUD` |
| **Ops Console Admin (`/admin`)**                        | Bloqueado (`authGuard` + `adminGuard`)  |                          Permitido apenas para `ADMIN` (`ops:admin` + MFA)                          | Painel operacional com 6 abas, trilha `AuditLog` e telemetria RUM/world-perf                                    |
| **Mundo (`/mundo`) & Combate (`/combate`)**             |         Bloqueado (`authGuard`)         |                                  Em construção (preview de status)                                  | Módulos de gameplay conectados ao estado persistente e `/ws/world`                                              |

---

## 4. Roadmap Incremental

| Etapa       | Nome da Entrega                                                    |              Status               | Escopo Principal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| :---------- | :----------------------------------------------------------------- | :-------------------------------: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Marco 1** | **Núcleo Independente Covenant Engine**                            |           **Concluído**           | Workspaces `@covenant/shared`, `@covenant/mcp`, `covenant-api`, `covenant-web`; esquema Prisma limpo (baseline inicial de `12` modelos/`5` enums/`2` migrações; **hoje `14` modelos, `7` enums e `10` migrações**); IAM BFF (`Account`, TOTP, Passkeys, OAuth, LGPD); tokens `--game-*` + Anti-IP (`audit:boundaries`).                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Marco 2** | **Estúdio 3D & Pipeline Blender `ATLAS-82`**                       |           **Concluído**           | Holograma Babylon.js 9 + Havok WASM (`/personagem`), modelos `.glb` CC0/Tripo, add-on `atlas_studio_addon.py` e gate `assets:gate`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Marco 3** | **Devkit IA + RAG Híbrido + MCP**                                  |           **Concluído**           | `DevkitAgentModule` com `StateGraph`, `PostgresSaver`, `@covenant/mcp/server`, RAG `pgvector` + FTS e interface `/devkit`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Marco 4** | **Observabilidade Produção & Painel `/admin`**                     |  **Concluído (`MEL-08-INFRA`)**   | Métricas de domínio (`business_*`) sem PII, `AdminModule` (`/api/v1/admin/*` + `AdminMfaGuard`), Ops Console `/admin` e SEO técnico (`MEL-07`, `MEL-08`, `MEL-09`); OTLP/Grafana Cloud (Prometheus + Tempo), Cloudflare Web Analytics e monitor Better Stack em `/health/live` confirmados em `2026-12-21` (resta apenas Search Console pós-domínio, `MEL-07-OPS`).                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Marco 5** | **Exploração do Mundo (`/mundo/explorar`) & Combate (`/combate`)** | **Em Evolução (Protótipo Ativo)** | Protótipo `/mundo/explorar` ativo (`WorldSyncGateway`, terreno splat + workers + Havok + Mapa Atlas + `PerfHUD` + `MEL-26`/`MEL-27` + horizonte planetário `200 × 200 km` com placas tectônicas e curvatura `MEL-59`/`MEL-45` + voo livre criador `MEL-34` + criação server-side `MEL-46` + céu, atmosfera, nuvens, água e estações reais `MEL-62`/`MEL-68`–`MEL-73`); prioridade imediata de estabilização da re-auditoria `2026-12-25` (`MEL-74`–`MEL-80`), seguida de biomas completos (`MEL-23`), coleta/raridade/vento/colisão (`MEL-44`–`MEL-48`, `MEL-57`, `MEL-58`), construção/vilas/cidades (`MEL-35`), `WebGPU`/`KTX2` (`MEL-28`), Gate 3 (`MEL-29`) e combate em tempo real no mundo (`MEL-43`/`MEL-14`; o protótipo por turnos `MEL-21` será substituído). |

---

## 5. Índice da Documentação Arquitetural

- [01 — Arquitetura do Monorepo e Padrões de Engenharia](01-arquitetura-monorepo-e-padroes.md)
- [02 — Front-end Angular, HUD e Gerenciamento de Estado](02-frontend-angular-hud-e-estado.md)
- [03 — Motores Gráficos: Babylon.js 9, Havok WASM & Blender Atlas Studio](03-motores-graficos-babylon-e-havok.md)
- [04 — Back-end NestJS, Autenticação e Segurança](04-backend-nestjs-auth-e-seguranca.md)
- [05 — Banco de Dados PostgreSQL e Prisma ORM](05-banco-de-dados-postgresql-e-prisma.md)
- [06 — Cache com Redis e Mensageria com Apache Kafka / Redpanda](06-cache-redis-e-eventos-kafka.md)
- [10 — Infraestrutura Docker, Observabilidade e CI/CD](10-infraestrutura-docker-ci-cd-e-deploy.md)
- [11 — Desempenho Ponta a Ponta, Detecção de Hardware, Mobile e Release Gates](11-performance-hardware-gates-e-mobile.md)
- [13 — Dossiê Completo de Segurança e Blindagem](13-dossie-de-seguranca-e-blindagem.md)
- [14 — Status Real da Implementação e Changelog](14-status-e-changelog-implementacao.md)
- [16 — Cookies, Privacidade (LGPD) e Levantamento de Requisitos](16-cookies-lgpd-e-requisitos.md)
- [19 — Observabilidade Híbrida: OpenTelemetry, Prometheus, Loki, Tempo e Grafana](19-observabilidade-telemetria-e-monitoramento.md)
- [20 — Polimento Visual e Design System Front-end](20-polimento-visual-e-design-system-frontend.md)
- [21 — Prioridade Máxima: Qualidade de Código, SonarQube e Regras de CI/CD](21-qualidade-de-codigo-sonarqube-e-regras.md)
- [22 — Observabilidade em Produção e Painel Admin (`/admin`)](22-observabilidade-em-producao-uso-e-painel-admin.md)
- [25 — Guia MCP (Model Context Protocol)](25-guia-mcp-model-context-protocol.md)
- [26 — Guia RAG Híbrido (`pgvector` + FTS)](26-guia-rag-busca-hibrida-pgvector.md)
- [27 — Guia LangChain e LangGraph](27-guia-langchain-e-langgraph.md)
- [28 — Guia Blender e Ferramentas do Projeto](28-guia-blender-e-ferramentas-do-projeto.md)
- [29 — Plano de Desempenho do Mundo 3D](29-plano-desempenho-do-mundo-3d.md)
- [30 — Guia de Estilo do Mundo ("Pintado com Relevo")](30-guia-de-estilo-do-mundo.md)
- [31 — Auditoria do Projeto (Índice Consolidado: Custos, Gargalos e 74 Achados)](31-auditoria-do-projeto.md)
- [32 — Lote de Vegetação no Tripo (`vegetacao-v2`)](32-lote-vegetacao-tripo.md)
- [33 — Auditoria Técnica Sênior e Prevenção de Defeitos (Histórico `MEL-49` a `MEL-56`)](33-auditoria-tecnica-e-prevencao-de-defeitos.md)
- [34 — Plano de Prevenção de Defeitos em Código Gerado por IA (Histórico Reconciliado)](34-plano-prevencao-defeitos-ia.md)
- [35 — Níveis de Detalhe por Distância (LOD)](35-niveis-de-detalhe-por-distancia.md)
- [36 — Árvores Procedurais: Tronco em Malha e Folhas em Cards](36-arvores-procedurais.md)
- [37 — Vista de Longe e Relevo do Planeta](37-vista-de-longe-e-relevo.md)
- [38 — Céu Realista, Atmosfera Redonda, Nuvens e Água do Planeta](38-ceu-atmosfera-nuvens-e-agua.md)
- [40 — Região Fixa do Servidor e Horizonte em 3D Leve](40-regiao-fixa-e-horizonte-3d.md)
- [41 — Mundo Desenhado pela Placa de Vídeo](41-mundo-desenhado-pela-placa.md)
- [42 — Modo Vista: a Paisagem de Quem Voa](42-modo-vista.md)
- [43 — Plano de Migração: Covenant em Unreal Engine 5.9](43-plano-migracao-unreal.md)
- [ADR-0003 — Descontinuação da Versão Web 3D e Migração Desktop (Unreal Engine 5.9 + C++20)](adr/0003-migracao-desktop-unreal-engine-cpp.md)
- [Design de Jogo — Índice de Sistemas](design-de-jogo/00-indice-de-sistemas.md)
- [Design de Jogo — Catálogo de Relevo e Estruturas](design-de-jogo/catalogo-de-relevo-e-estruturas.md)
- [Growth — SEO Técnico, Comunidades e Métricas](growth-e-marketing/README.md)
