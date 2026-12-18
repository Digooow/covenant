# 28 — Guia Completo do Blender e de Todas as Ferramentas do Projeto

> **Objetivo:** Explicar, em um único lugar, **para que serve cada ferramenta** usada no projeto (3D, Front-end, Back-end, Banco, Mensageria, Observabilidade, IA/MCP e Portões de Qualidade), **como rodá-la** e **qual papel ela cumpre no fluxo de trabalho do Covenant Engine**.

---

## 1. Pipeline 3D & 2D com Blender (`Atlas Vivo Studio`)

O pipeline visual do Jogo transforma modelos 3D criados no **Blender 4.2+** em assets otimizados para navegador (`.glb` Draco + sprites/ícones/texturas quantizados na paleta oficial **ATLAS-82**).

### Componentes desse fluxo

1. **Add-on Blender ([`scripts/blender/atlas_studio_addon.py`](../scripts/blender/atlas_studio_addon.py)):**
   - Instala-se na aba `View3D > Sidebar > Atlas Studio`.
   - Configura **câmera ortográfica fixa a `35,264°`**, **rig de iluminação preso à câmera** (key quente `#ffe5b4` alto-esquerda + rim frio `#7fa8e0`), **contorno `#16121c`**, mapeamento UV na textura-paleta `atlas-paleta.png`, exportação **`.glb` com compressão Draco** e renderização automática em **8 direções (`n`, `ne`, `e`, `se`, `s`, `sw`, `w`, `nw`)**.
2. **Paleta Oficial ([`scripts/blender/atlas-palette.json`](../scripts/blender/atlas-palette.json)):**
   - **82 cores exatas (`ATLAS-82`):** famílias de materiais (`ardosia`, `pedra`, `madeira`, `terra`, `ferro`, `latao`, `linho`, `musgo`, `folha`, `agua`, `safira`, `rubi`, `ambar`, `arcano`), 6 tons de pele e 8 cores especiais. Proibido `#000000` e `#ffffff` puros.
3. **CLI de Portão de Assets ([`scripts/game-assets-gate.mjs`](../scripts/game-assets-gate.mjs)):**
   - `npm run blender:setup`: instala/atualiza o add-on no Blender local e gera a cena-mestre em `art-source/` (pasta ignorada pelo Git).
   - `npm run assets:quantize -- <entrada.png|pasta> <saida.png|pasta>`: converte cores de PNGs para a cor mais próxima da paleta ATLAS-82 usando distância perceptual Oklab e alpha binário (0 ou 255).
   - `npm run assets:verify-palette -- <arquivo.png>`: valida que `100%` dos pixels pertencem à paleta ATLAS-82.
   - `npm run assets:gate`: audita o [`asset-manifest.json`](../apps/web/public/assets/game/asset-manifest.json), convenção de nomes (`chr_`, `crt_`, `itm_`, `ico_`, `env_`, `ui_`, `vfx_`, `tex_`, `fnt_`, `mus_`) e bloqueia licenças copyleft incompatíveis (`GPL`, `AGPL`, `CC-BY-SA`).
4. **Blender via MCP (`mcp-for-blender`) & Agent Skills (`EL4CTEO/blender-skills`):**
   - Configurado em [`.mcp.json`](../.mcp.json), [`.vscode/mcp.json`](../.vscode/mcp.json), `~/.gemini/config/mcp_config.json` e `~/.gemini/settings.json` via `uvx mcp-for-blender` com `DISABLE_TELEMETRY=true` (requer [`uv`](https://docs.astral.sh/uv/) no `PATH` e add-on ativo dentro do Blender 5.2+/5.3). Permite que o agente de IDE inspecione a cena, ajuste materiais/câmera e execute scripts no Blender ao vivo.
   - Preparação única no PC: `uvx mcp-for-blender install-addon`, depois no Blender **Edit → Preferences → Add-ons → Interface: MCP for Blender** e, na aba `N` do viewport, **Start MCP Server**.
   - As 7 skills modulares de *EL4CTEO/blender-skills* (MIT) — `blender-core` (ponto de partida), `blender-asset-qa`, `blender-stylized-npr`, `blender-character-rigging`, `blender-animation`, `blender-game-optimization` e `blender-export-pipelines` — ficam espelhadas no projeto (`.agents/skills/`, `.claude/skills/` e `.gemini/skills/`) e no perfil global (`~/.agents/skills/`). Os scripts delas exigem Blender 5.2+; cada skill traz a seção **"No Covenant (leia primeiro)"** (Draco em vez de `meshopt`, orçamento do `chr_kit` `world` ≈ 1.800 / `studio` ≈ 4.500 triângulos e 64 ossos, paleta `ATLAS-82`, pivô nos pés, `Apply Transforms` e portão `arte-portao-de-qualidade` / `npm run assets:gate`), integradas a [`GEMINI.md`](../GEMINI.md) e [`CLAUDE.md`](../CLAUDE.md).
5. **Kit de Personagem Modular ([`scripts/blender/character_kit_build.py`](../scripts/blender/character_kit_build.py)):**
   - `python character_kit_build.py -- --src art-source/<pacote> --out <pasta> --hair-textures <pasta> --lod world|studio [--morphs]` (Blender 4.2+ ou `bpy`): separa o corpo em `Body_<slot>`, divide as roupas por slot, remove o osso `root` (rig de 64 ossos exigido pelo `assets:gate`), ajusta cada cabelo ao crânio dos dois corpos, neutraliza pele/cabelo para tingimento em runtime, mantém as texturas originais das roupas (sem redução de cores, decisão de 2026-12-07 só para personagens), reduz cada peça ao orçamento do LOD ([`character_kit_lod.py`](../scripts/blender/character_kit_lod.py): `world` ≈ 1.800 e `studio` ≈ 4.500 triângulos por personagem, preservando o rosto) grava a oclusão de ambiente por vértice no atributo `AO` (`COLOR_0` do glTF, [`character_kit_ao.py`](../scripts/blender/character_kit_ao.py)) e exporta `chr_kit_*.glb` com Draco + WebP até 1.024 px. `--morphs` adiciona os controles de rosto e corpo ([`character_kit_morphs.py`](../scripts/blender/character_kit_morphs.py)). `--normals <pasta>` liga os mapas de normais oficiais do pacote ([`character_kit_bake.py`](../scripts/blender/character_kit_bake.py)): nos LODs, grava normais e cor da malha cheia na reduzida, troca rebites, fivelas e cintos finos por pintura na textura, tampa furos pequenos, e no `world` transforma o cabelo de mechas numa casca lisa e usa texturas de 512 px.
   - Saída copiada para `apps/web/public/assets/game/models/kit/<lod>/` (animações compartilhadas na raiz de `kit/`) e registrada no `asset-manifest.json` (as suítes 9 e 9b de [`scripts/quality-gate-assets.spec.mjs`](../scripts/quality-gate-assets.spec.mjs) exigem GLB ↔ manifesto e animações in-place em sincronia).
   - **Scripts complementares em `scripts/blender/`:** `character_hero_regions.py`, `character_tripo_rig.py`, `hero-reorder-joints.mjs`, `hero-tripo-inplace.mjs`, `hero-glb-retarget.mjs` e `hero-tripo-rig-pack.mjs` (heróis prontos e retargeting sem root motion) além de `env_tree_tripo_optimize.py` e `rebuild-tripo-trees.mjs` (pipeline híbrido para as 14 espécies de árvores Tripo).
6. **Regras de Ouro de Versionamento:**
   - Arquivos-fonte pesados (`.blend`, `.kra`, `.psd`, `.aseprite`, `art-source/`) ficam **fora do Git** (`.gitignore`). Apenas os **exportados finais** vão para `apps/web/public/assets/game/`.

---

## 2. Mapa Completo de Todas as Ferramentas do Projeto

### 2.1. Camada de Jogo 3D, Áudio & Interface (Front-end)

| Ferramenta | Função no Projeto | Onde Vive / Comando |
| :--- | :--- | :--- |
| **Angular 22 (Standalone + Signals + Zoneless)** | Framework UI reativo sem Zone.js; mantém o loop WebGL fora da detecção de mudanças | `apps/web/` · `npm run dev:web` |
| **Babylon.js 9 (`@babylonjs/core`, `@babylonjs/loaders`)** | Motor 3D WebGL2/WebGPU para personagens, cenários e shaders | [`babylon-stage.util.ts`](../apps/web/src/app/core/engine-ports/babylon-stage.util.ts) |
| **Havok Physics WASM (`@babylonjs/havok`)** | Simulação física em WebAssembly auto-hospedada em `/assets/havok/` (compatível com CSP) | [`babylon-physics.util.ts`](../apps/web/src/app/core/engine-ports/babylon-physics.util.ts) |
| **Draco Decoder & GLTF Runtime** | Descompressão de malhas `.glb` Draco auto-hospedada em `/assets/draco/` | [`sync-draco-assets.mjs`](../scripts/sync-draco-assets.mjs) |
| **Web Audio API & Dual-Deck (`AudioEngineService` + `MusicPlayerService`)** | Síntese de feedback tátil e streaming adaptativo de trilhas MP3 com crossfade e troca por região/cidade/dia/noite/PvP/guerra | `apps/web/src/app/core/audio/` |

### 2.2. Back-end, Dados, Mensageria & IA

| Ferramenta | Função no Projeto | Onde Vive / Comando |
| :--- | :--- | :--- |
| **NestJS 11 + Express + Socket.IO** | API BFF modular (`Admin`, `Auth`, `Books`, `Characters`, `DevkitAgent`, `Events`, `Health`, `Notifications`, `System`, `World`) e WebSockets (`/ws/world`, `/ws/world-sync`) | `apps/api/` · `npm run dev:api` |
| **Zod v4 (`@covenant/shared`)** | Fonte única de verdade para contratos HTTP, eventos e domínio puro | `packages/shared/` · `npm run build:shared` |
| **PostgreSQL 16 + `pgvector` + Prisma 6** | Persistência ACID, checkpointer LangGraph e índice híbrido RAG (`pgvector` + FTS) | `apps/api/prisma/` |
| **Redis 7** | Sessões opacas BFF (`HttpOnly`), OTP, throttling distribuído e orçamento diário de IA em Lua | [`redis.service.ts`](../apps/api/src/infra/redis.service.ts) |
| **Redpanda (Kafka-compatible)** | Broker de eventos assíncronos alimentado por Transactional Outbox + DLQ | [`outbox-relay.service.ts`](../apps/api/src/modules/events/outbox-relay.service.ts) |
| **MinIO / `pgsty/silo` (S3) / Cloudflare R2** | Object Storage compatível com S3 para assets binários e saves sem inflar o Postgres | [`s3-object-storage.adapter.ts`](../apps/api/src/infra/s3-object-storage.adapter.ts) |
| **Mailpit** | Servidor SMTP local + UI web (`:8025`) para testar e-mails transacionais sem envio real | `infra/docker/docker-compose.yml` |
| **LangChain + LangGraph + Gemini + `@covenant/mcp`** | Orquestração agêntica com RAG híbrido, ferramentas MCP e checkpoint HITL | [`devkit-agent/`](../apps/api/src/modules/devkit-agent/) e [docs 25–27](27-guia-langchain-e-langgraph.md) |

### 2.3. Observabilidade, Cloud, Segurança & Portões de Qualidade (`P0-CI`)

| Ferramenta | Função no Projeto | Onde Vive / Comando |
| :--- | :--- | :--- |
| **OpenTelemetry + Collector + Tempo + Loki + Prometheus + Grafana** | Traces distribuídos (`traceparent`), logs estruturados JSON e métricas RED/USE/IA em `http://127.0.0.1:3005` | `infra/observability/` · `npm run infra:up` |
| **Datadog (`--profile datadog`)** | APM opcional | `npm run infra:datadog:up` |
| **ESLint (`sonarjs` + regras de complexidade) & Prettier** | Impede `any`, `await` em loop, complexidade `> 15`, funções `> 65` linhas e despadronização | `npm run lint` · `npm run format:check` |
| **Detector CPD (`jscpd` + Paridade Type-2)** | Garante **0%** de código duplicado (exato e por literais normalizados) | `npm run audit:duplication` |
| **SonarQube / SonarCloud & Paridade Python** | Quality Gate bloqueante (`0` issues em TS/HTML/SCSS/Python/Markdown, `0` hotspots, `0%` duplicação; validando `scripts/blender/*.py` e skills via `sonar-python-parity.mjs`) | `npm run audit:sonar:local` · `npm run audit:sonar` |
| **Vitest, Jest, Playwright & `node:test`** | Testes unitários, integração (Testcontainers), E2E API/Web e quality gates (`9` suítes `scripts/*.spec.mjs`) | `npm test` · `npm run test:e2e` · `npm run test:quality-gates` |
| **UI Quality Gate (`ui-quality-gate.mjs`)** | Chrome headless verifica contraste WCAG, overflow mobile/desktop e erros de console no build | `npm run audit:ui` |
| **Gitleaks, `npm audit`, CodeQL, Trivy & SBOM** | Varredura de segredos, CVEs, SAST e vulnerabilidades da imagem Docker | `npm run audit:secrets` · `npm run audit:deps` · `npm run audit:docker` |
| **Git Hooks (`.githooks/pre-commit` e `pre-push`)** | Impede commits/pushes fora do padrão antes mesmo do GitHub Actions | `npm run verify:commit` · `npm run verify:push` |
