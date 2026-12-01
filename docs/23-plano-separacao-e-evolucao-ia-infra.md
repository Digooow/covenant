# 23 — Registro da Separação Arquitetural e Evolução IA / MCP / RAG

> **Status:** **Separação Concluída.** O repositório **Covenant Engine** foi isolado como monorepo independente dedicado ao desenvolvimento do jogo autoral 3D/HD-2D, Estúdio de Personagem, servidor MCP Devkit, orquestração LangGraph + RAG híbrido e pipeline gráfico Blender (`ATLAS-82`).

---

## 1. Fronteiras do Repositório Covenant

| Camada | Escopo Oficial no Covenant |
| :--- | :--- |
| **Contratos (`@covenant/shared`)** | `auth`, `character-*`, `devkit-agent`, `events` (`covenant.*`), `rbac` (`AccountRole`, `character:*`, `devkit:run`), `telemetry`, `platform.constants` (`character` `/personagem`, `world` `/mundo`, `combat` `/combate`). |
| **MCP Server (`@covenant/mcp`)** | Tools de inspeção `.glb`, quantização/paleta `ATLAS-82`, scaffolding Babylon.js 9 + Havok, validação HUD WCAG, runner allowlisted de checks e leitura RAG/Resources (`covenant://devkit/*`). |
| **API NestJS (`covenant-api`)** | IAM Enterprise BFF (`Account`), `CharactersModule`, `DevkitAgentModule` (LangGraph + `PostgresSaver` HITL + `pgvector`/FTS), `EventsModule` (Outbox/Kafka), `NotificationsModule`, `SystemModule`, `WorldModule` (`/ws/world`). |
| **Front-end (`covenant-web`)** | `/` Tela Inicial, `/inicio` Hub, `/personagem` Estúdio + Holograma 3D + Prática + Bazar, `/devkit` Assistente IA, `/mundo` & `/combate` em construção; tokens exclusivos `--game-*` e classes `.cov-*`. |
| **Pipeline de Arte** | `scripts/blender/atlas_studio_addon.py`, `scripts/game-assets-gate.mjs`, `art-source/`, `assets/krita-imagens/`, `.agents/skills/arte-*`. |

---

## 2. Proteção Automática de Limites (`npm run audit:boundaries`)

O script [`scripts/audit-game-boundaries.mjs`](../scripts/audit-game-boundaries.mjs) executa automaticamente em `npm test`, `npm run verify:push` e `.github/workflows/ci.yml`, bloqueando qualquer reintrodução de namespaces, CSS vars ou termos ligados a projetos/franquias externas em código, configurações, scripts e documentação pública.
