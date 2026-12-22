# 11 — Desempenho Ponta a Ponta, Detecção de Hardware, Mobile e Release Gates

## 1. Objetivo Arquitetural & Origem Real (Post-Mortem Mobile)

Desempenho no **Covenant Engine** não é otimização opcional de fim de projeto: é um **requisito funcional bloqueante** em todas as camadas — gráficos WebGL2/2D, CSS mobile, APIs NestJS, PostgreSQL, Redis, Apache Kafka e pipeline de CI/CD.

### Por que esta arquitetura nasceu? (Post-Mortem de Campo)

Nos experimentos iniciais de interface 3D web, o desempenho parecia fluido em desktops potentes, mas **testes reais em smartphone revelaram travamentos severos** durante carregamento e abertura. A investigação técnica apontou 4 gargalos concretos no código:

| Gargalo Medido na Versão Original | Impacto Real no Celular | Solução Aplicada & Regra Arquitetural Derivada |
| :--- | :--- | :--- |
| **4 JPEGs 4K simultâneos no DOM** (`3840×2160` e `4096×2316`, totalizando `9,34 MB`) | Mais de `100 MB` em texturas RGBA decodificadas na GPU mobile desde o boot | Imagens responsivas `.webp` (`1920px` desktop / `820px` mobile de `50,7–104,5 KB`) + carga sob demanda mantendo **apenas 1 cenário decodificado** (`-99%` bytes iniciais) |
| **Transição de `padding-top` no mobile** (`1160ms` abrindo a tampa 3D) | *Reflow* + *repaint* da página inteira em todo quadro (~60x/s) | Removida a transição de `padding-top`: o espaço das duas alas (`--wing-h: clamp(41.5rem, 86dvh, 45.5rem)`) é reservado estaticamente enquanto `rotateX(180deg)` anima apenas na GPU (`0` reflows por quadro) |
| **Filtros SVG `feTurbulence` + `mix-blend-mode` + `backdrop-filter: blur(6px)`** em layers 3D | Rasterização pesada por CPU/GPU móvel em cada rotação/rolagem | Microtexturas pré-assadas em `.webp` suaves (`5,88 KB` e `5,93 KB`), blur removido no mobile e `content-visibility: auto` nas listas |
| **Animações `filter` + `box-shadow`** nos LEDs + falta de perfil adaptado | Repaint contínuo por quadro em aparelhos de entrada | Keyframes migrados para `opacity` + `transform` e criação de **Detecção Automática de Hardware (`ULTRA` / `BALANCED` / `LITE`)** já em produção no módulo |

Essa experiência real motivou estender a mesma disciplina de desempenho — **orçamentos numéricos, detecção de hardware, telemetria registrável e portas de bloqueio automatizadas no CI/CD** — para o front-end WebGL2/2D, APIs NestJS, queries SQL/Prisma, cache Redis e filas Kafka. **Qualquer funcionalidade que violar os orçamentos definidos nesta especificação reprova no Release Gate e volta para refatoração.**

---

> **Mundo 3D (`/mundo/explorar`):** o diagnóstico das travadas de 2026-12-08, os limites reais do navegador e o plano de desempenho estão no [doc 29](29-plano-desempenho-do-mundo-3d.md). As **Fases 1–5 (`MEL-26`)** e o laboratório **`MEL-27`** (`PerfHUD` + `npm run perf:world`) já foram entregues em `2026-12-13`, com `world-fps-watchdog.ts` ativo também no mundo 3D; restam no roadmap a Fase 6 (`MEL-28`) e o Gate 3 automatizado (`MEL-29`).

## 2. Detecção Automática de Hardware e Perfis Adaptativos (`ULTRA`, `BALANCED`, `LITE`)

Ao inicializar a plataforma (`apps/web`), a store [`QualityStore`](../apps/web/src/app/core/stores/quality.store.ts) inspeciona de forma não bloqueante as capacidades reais do dispositivo do usuário e escolhe o perfil ideal antes de instanciar cenas 3D ou baixar assets pesados:

```mermaid
flowchart TD
  Start["Boot da Aplicação"] --> Probe["QualityStore (CPU, RAM, WebGL, GPU integrada, Conexão, Touch)"]
  Probe --> CheckLite{"RAM <= 2GB OU saveData OU sem WebGL2 OU GPU por software OU reduced-motion?"}
  CheckLite -->|"Sim"| Lite["Perfil LITE (Mobile Fraco / Economia)"]
  CheckLite -->|"Não"| CheckMid{"Mobile Touch OU GPU integrada OU CPU <= 4 cores OU RAM <= 4GB?"}
  CheckMid -->|"Sim"| Balanced["Perfil BALANCED (Mobile Médio / Ultrabook)"]
  CheckMid -->|"Não"| Ultra["Perfil ULTRA (Desktop / GPU Dedicada)"]

  Ultra --> Watchdog["FpsWatchdog (Monitor Contínuo de Quadros)"]
  Balanced --> Watchdog
  Lite --> Watchdog

  Watchdog -->|"FPS médio < 35 por 3s (Estúdio) ou < 20 sustentado (Mundo)"| Downgrade["Rebaixamento Automático de Tier (ULTRA -> BALANCED -> LITE)"]
  Downgrade --> HudSwitch["Override Manual Sempre Disponível no HUD"]
```

### 2.1. Sinais Inspecionados no Boot (`HardwareProbe`)

| Sinal do Navegador | O que Revela | Regra de Decisão |
| :--- | :--- | :--- |
| `navigator.deviceMemory` | Memória RAM aproximada do dispositivo (GB) | `<= 2 GB` força `LITE`; `4 GB` sugere `BALANCED`; `>= 8 GB` permite `ULTRA` |
| `navigator.hardwareConcurrency` | Núcleos lógicos de CPU disponíveis | `<= 4` núcleos evita *post-processing* e reduz partículas |
| `navigator.connection?.saveData` | Economia de dados ativada | Ativa `LITE` para baixar apenas imagens compactas (`< 120 KB`) e adiar áudio pesado |
| `matchMedia('(pointer: coarse)')` | Dispositivo primariamente touch (celular/tablet) | Ativa ergonomia Mobile-First, controles virtuais e teto de `BALANCED` por padrão |
| `matchMedia('(prefers-reduced-motion: reduce)')` | Sensibilidade vestibular / preferência de acessibilidade | Desativa câmera cinemática, tremores, partículas contínuas e gira em transição instantânea |
| `WebGL2RenderingContext` (`UNMASKED_RENDERER_WEBGL`) | Capacidade real de GPU e suporte a shaders | Ausência de WebGL2 ou `SwiftShader`/software rasterizer ativa modo `LITE` 2D sem travar |

### 2.2. Matriz de Qualidade por Perfil (`ULTRA` vs. `BALANCED` vs. `LITE`)

| Subsistema | `ULTRA` (Desktop GPU) | `BALANCED` (Mobile Médio / Laptop) | `LITE` (Celular de Entrada / Hardware Fraco) |
| :--- | :--- | :--- | :--- |
| **Pixel Ratio (`DPR`)** | `Math.min(dpr, 2.0)` | `Math.min(dpr, 1.5)` no Estúdio / `Math.min(dpr, 1.25)` no mundo 3D | `1.0` fixo no mundo 3D (reduz pixels renderizados em até 75%); `Math.min(dpr, 1.5)` no Estúdio |
| **Babylon.js 9 + Havok (Personagem / Cenas 3D / Title)** | Glow/PBR + GLSL shaders + `100%` partículas + sombras suaves | Sem *post-processing* pesado, `40%` partículas, materiais PBR/Standard leves | Substituição elegante para visualização 2D CSS/Sprite HD sem contexto WebGL pesado (ou malha mínima sem shader complexo) |
| **Mundo 3D (`/mundo/explorar`)** | Splat Top-4 `1024²` (`aniso 4`), sombras suaves, até 4 Workers (`world-gen.pool.ts`), horizonte ~2,9 km | Splat Top-4 `512²` (`aniso 2`), `refreshRate = 2`, iGPUs padronizadas em `balanced`, horizonte ~1,9 km | `viewRadiusChunks = 2`, `512²` (`aniso 1`), sem sombras/pós-processamento, horizonte ~480 m |
| **Assets & Cenários** | Desktop WebP/AVIF (`1920px`, `~300–500 KB`), apenas ativo decodificado | Mobile/Tablet WebP/AVIF (`1080px`, `~150–250 KB`), apenas ativo no DOM | Mobile WebP (`720px–800px`, `< 100 KB`), carregamento único sob demanda |

### 2.3. Degradação Dinâmica em Tempo de Execução (*FpsWatchdog*)

- Mesmo se um aparelho declarar boas especificações no papel (ex.: modo economia de bateria ativo ou superaquecimento térmico), um monitor leve baseado em janela deslizante de `requestAnimationFrame` observa os quadros durante cenas ativas:
  - Se quadros consecutivos (~3 segundos) registrarem **média abaixo do alvo** (`< 35 FPS` no Estúdio e limites críticos no Mundo), o gerenciador reduz a resolução/tier (`ULTRA -> BALANCED` ou `BALANCED -> LITE`) em tempo real via `QualityStore.downgradeAutoTier()` e notifica discretamente no HUD.
  - **Estado atual no código (`MEL-26` concluído em 2026-12-13):** `advanceStageFpsWatchdog` ([`stage-orbit.util.ts`](../apps/web/src/app/core/engine-ports/stage-orbit.util.ts)) protege o Estúdio de Personagem (`/personagem`), enquanto [`world-fps-watchdog.ts`](../apps/web/src/app/features/world-sandbox/services/world-fps-watchdog.ts) integrado em [`world-sandbox.renderer.ts`](../apps/web/src/app/features/world-sandbox/services/world-sandbox.renderer.ts) e a detecção de GPUs integradas (`isIntegratedWebGlRenderer`) em [`QualityStore`](../apps/web/src/app/core/stores/quality.store.ts) protegem `/mundo/explorar`.
  - O usuário pode fixar manualmente sua preferência (**Auto / Ultra / Balanceado / Lite**) no menu de configurações do HUD.

---

## 3. Engenharia Mobile-First, Toque, Memória e Bateria

Como a plataforma atende Web Desktop e Smartphones modernos ou modestos:

1. **Zero Animação de Propriedades de Layout (Anti-Reflow):**
   - Proibido animar `padding`, `margin`, `top`, `left`, `width` ou `height` em transições visuais. Toda abertura/movimento no mobile e no desktop deve usar exclusivamente **`transform` (`translateX`, `translateY`, `rotateX`, `rotateY`, `scale`) e `opacity`** na *compositor thread* da GPU.
2. **Orçamento Estrito de VRAM para Imagens de Fundo:**
   - Proibido manter múltiplos cenários `4K` simultâneos escondidos com `opacity: 0` no DOM. O container de cenário renderiza somente o background ativo (usando `<picture>` com `srcset` responsivo e formato **AVIF/WebP**) e descarta referências antigas após a transição.
3. **Pré-Renderização de Microtexturas (*Texture Baking*):**
   - Filtros SVG pesados (`feTurbulence`, `feDiffuseLighting`) não devem ser recalculados pelo navegador sobre elementos com `mix-blend-mode` durante rotações 3D; texturas granuladas de metal e plástico devem ser pré-geradas em bitmap pequeno *tileable* (`96×96` PNG/WebP cacheado) ou *OffscreenCanvas* único no boot.
4. **Ergonomia Touch-First & Safe Areas:**
   - Todos os alvos interativos (botões de cenário, dock HUD, slots e direcional virtual `cov-world-touch-controls`) respeitam área mínima de toque **`44 × 44 px`** e `touch-action: manipulation` (elimina atraso de `300ms` e zoom acidental por toque duplo).
   - O mundo 3D (`/mundo/explorar`) em mobile exibe controles táteis nas laterais respeitando recortes de tela (`env(safe-area-inset-bottom)`, `safe-area-inset-left/right`) e alternando suavemente entre retrato e paisagem.
5. **Isolamento de Pintura em Listas Longas:**
   - Listagens como catálogos extensos, histórico de threads e inventário usam `contain: layout style paint` e `content-visibility: auto` (com `contain-intrinsic-size` exato) ou virtualização quando visíveis simultaneamente.
6. **Economia de Bateria:**
   - Pausa automática de áudio (`AudioContext.suspend()`), timers e render loops Babylon.js no evento `visibilitychange` quando o navegador móvel vai para segundo plano.

---

## 4. Orçamentos Mensuráveis de Desempenho (SLIs, SLOs e Budgets)

Nenhuma estimativa subjetiva: toda camada tem metas numéricas verificáveis.

### 4.1. Front-end, Mobile & WebGL

| Métrica / Indicador (SLI) | Meta `ULTRA` / Desktop | Meta `BALANCED` / `LITE` Mobile | Como é Medido |
| :--- | :---: | :---: | :--- |
| **LCP (*Largest Contentful Paint*)** | `<= 1.8 s` | `<= 2.5 s` (4G lento emulado) | Lighthouse CI + RUM `PerformanceObserver` |
| **INP (*Interaction to Next Paint*)** | `<= 100 ms` | `<= 200 ms` | Chrome Traces + RUM `event` observer |
| **CLS (*Cumulative Layout Shift*)** | `<= 0.02` | `<= 0.05` | Lighthouse CI + Playwright |
| **Bundle JS Inicial (Shell Angular)** | `<= 750 kB` aviso / `<= 950 kB` erro | `<= 750 kB` aviso / `<= 950 kB` erro (`@babylonjs/*` e Havok WASM em *lazy chunks*) | `apps/web/angular.json` budgets no build |
| **Sustained Frame Rate (Cenas Ativas)** | `>= 58 FPS` | `>= 50 FPS` (`BALANCED`) / `>= 45 FPS` (`LITE`) | `FpsWatchdog` + Playwright trace |
| **Long Tasks (`> 50ms` na Main Thread)** | `<= 2` no boot | `<= 3` no boot; `0` durante scroll/abertura | `PerformanceObserver('longtask')` |
| **Vazamento de Memória GPU (WebGL)** | `0` objetos retidos após unmount | `0` objetos retidos após unmount | Contadores Babylon `scene.meshes`/`textures` + `dispose()` no E2E |

### 4.2. Back-end NestJS, PostgreSQL, Redis e Kafka

| Camada | Indicador (SLI) | Orçamento Máximo (SLO) | Regra de Auditoria |
| :--- | :--- | :---: | :--- |
| **API HTTP (Cache Hit)** | Latência `p95` / `p99` | `p95 <= 50 ms` \| `p99 <= 120 ms` | Load Test `k6` + OpenTelemetry |
| **API HTTP (DB Read/Write)** | Latência `p95` / `p99` | `p95 <= 150 ms` \| `p99 <= 350 ms` | Load Test `k6` + OpenTelemetry |
| **WebSockets (`/ws/world` & `/ws/world-sync`)** | Latência de propagação de estado/movimento | `p95 <= 80 ms` | Teste E2E/WS multi-cliente |
| **PostgreSQL / Prisma** | Queries por requisição HTTP | `<= 3` queries em rotas críticas (**zero N+1**) | Contador via `prisma.$on('query')` em testes |
| **PostgreSQL Planos de Execução** | Varreduras em tabelas quentes | `0 Seq Scan` em tabelas `> 1.000` linhas | `EXPLAIN ANALYZE` automatizado na suíte DB |
| **Redis Cache** | Cache Hit Ratio Redis (Sessões & Consultas) | `>= 90%` após aquecimento | Métrica customizada `cache_hits / requests` |
| **Kafka + Outbox Relay** | Latência fim-a-fim (DB commit -> Consumer) | `p95 <= 250 ms` \| Lag `<= 500` msgs sob carga | Consumer lag exporter + OTel `traceparent` |
| **Confiabilidade HTTP** | Taxa de erro `5xx` sob carga nominal | `< 0.5%` | `k6` thresholds bloqueantes |

---

## 5. Telemetria Real (RUM) e Painel Interno de Diagnóstico (`PerfHUD`)

1. **Coleta Real de Usuários (*Real User Monitoring* — Implementada via Gate LGPD):**
   - [`WebTelemetryService`](../apps/web/src/app/core/telemetry/web-telemetry.service.ts) no Angular observa nativamente via `PerformanceObserver` as métricas `largest-contentful-paint` (`LCP`), `layout-shift` (`CLS`) e `longtask` (`LONG_TASK`), anexando a rota normalizada e o perfil de hardware ativo (`ULTRA` / `BALANCED` / `LITE`) sem nenhum dado pessoal (sem PII) e respeitando estritamente o opt-in `PrivacyConsentStore.optionalTelemetryEnabled()`.
   - Ao sair ou ocultar a página (`visibilitychange` -> `hidden`), envia em JSON (`fetch(..., { keepalive: true, credentials: 'same-origin' })`) para `POST /api/v1/telemetry/rum` ([`ClientTelemetryController`](../apps/api/src/modules/system/client-telemetry.controller.ts)), alimentando o histograma `web.vitals.value` no OpenTelemetry Collector -> Prometheus/Grafana ([doc 19](19-observabilidade-telemetria-e-monitoramento.md)).
   - Em paralelo, [`telemetryTraceInterceptor`](../apps/web/src/app/core/interceptors/telemetry-trace.interceptor.ts) propaga `traceparent` W3C nas chamadas `/api/*` e [`GlobalErrorHandler`](../apps/web/src/app/core/telemetry/global-error-handler.ts) encaminha crashes de UI (sob opt-in LGPD) para `POST /api/v1/telemetry/errors` -> `TelemetryIngestionService` (log estruturado + métrica).
2. **Painel Técnico Ativável (`PerfHUD` para Desenvolvimento e Diagnóstico — Concluído em `MEL-27` / [doc 29 §6](29-plano-desempenho-do-mundo-3d.md#6-sistema-de-medição-do-uso-do-pc)):**
   - Atalho discreto (`Ctrl+Shift+P` ou opção **Diagnóstico (`PerfHUD`)** no menu `Configurações` do HUD) abre o [`WorldPerfHudComponent`](../apps/web/src/app/features/world-sandbox/perf-hud/world-perf-hud.component.ts) alimentado por [`WorldPerfStore`](../apps/web/src/app/core/stores/world-perf.store.ts) e [`world-perf-probe.ts`](../apps/web/src/app/features/world-sandbox/services/world-perf-probe.ts) com:
     - **FPS atual e médio, tempo de quadro (`média`, `p95`, `p99`, `pior 5s`, `>33ms`, `>50ms`) e fatias de CPU (`física`, `lógica`, `mundo/terreno`, `envio GPU`, `chunk`, `horizonte`, `colisor`, `Long Tasks`, `Compute Pressure` e `Workers`)**;
     - **Hardware Tier ativo (`ULTRA` / `BALANCED` / `LITE`), perfil (`P1`–`P4`/`M1`), backend (`WebGPU` / `WebGL2`), GPU detectada (`UNMASKED_RENDERER_WEBGL`) e gargalo provável (`OK` / `CPU` / `GPU`)** com alternância imediata e botão **Copiar relatório (JSON)**;
     - **Uso de memória JS (`performance.memory`), estimativa de VRAM (texturas + geometria) e contadores do Babylon.js (`drawCalls`, malhas ativas, triângulos, texturas, chunks, horizonte e cenário)**;
     - **Métricas de rede do mundo (`/ws/world-sync`: remotos, msgs/s, latência)** e resumo RUM opt-in enviado ao sair do mundo para `POST /api/v1/telemetry/world-perf` (exibido por perfil em `/admin`).

---

## 6. Testes Obrigatórios e Performance Release Gates (Ativos vs. Planejados no CI/CD)

Os portões abaixo distinguem o que **já bloqueia o CI hoje** (`.github/workflows/ci.yml` + `npm run verify:push`) do que está **planejado no roadmap** (`MEL-29` e fase seguinte de load/profiling):

```mermaid
flowchart LR
  PR["Commit / Pull Request"] --> G1["Gate 1 (Ativo): Bundle Budget Angular + audit:ui"]
  G1 -->|"Passou"| G2["Gate 2 (Ativo): Playwright E2E Web + Caos API"]
  G2 -->|"Passou"| G3["Gate 3 (MEL-29 Planejado): perf:world p95/longtasks/VRAM"]
  G3 -->|"Passou"| G4["Gates Futuros: Lighthouse CI, EXPLAIN & k6"]
  G4 -->|"Aprovado"| Deploy["Liberado para Deploy em Produção"]

  G1 -->|"Estourou KB/UI"| Reject["BLOQUEADO: Volta para Refatoração"]
  G2 -->|"E2E falhou"| Reject
  G3 -->|"FPS baixo ou Leak GPU"| Reject
```

### Especificação de cada Gate

1. **Gate 1 — Orçamento de Bundle & Qualidade Visual (`angular.json` + `npm run audit:ui` — Ativo no CI):**
   - Reprova automaticamente o `build:web` caso o bundle inicial ultrapasse `750 kB` (aviso) / `950 kB` (erro) e valida contraste, tipografia e ausência de overflow em `1440×900` e `375×812` sem vazamento de `@babylonjs/*` para o bundle inicial.
2. **Gate 2 — Jornada Playwright Web & Caos/Integração API (`test:e2e:web` + `events-chaos.spec.ts` — Ativo no CI):**
   - Executa fluxos completos em Chromium (`/` -> `/inicio` -> `/personagem` -> `/biblioteca` -> `/mundo/explorar` -> `/devkit` -> `/admin`), validando zero erros de console e resiliência de Outbox/DLQ/fallback offline.
3. **Gate 3 — Suíte Playwright de Renderização, FPS e Vazamento WebGL (`MEL-29` — Planejado para CI; manual hoje via `npm run perf:world`):**
   - Estenderá o laboratório `perf:world` (`MEL-27`) para bloquear regressões no `verify:push`/CI com medição contínua de *frame time* `p95`/`p99`, detecção de *long tasks* (`> 50 ms`) durante deslocamento no mapa e verificação de `0` malhas/materiais/texturas retidos após `dispose()`.
4. **Gates Futuros (Roadmap pós-`MEL-29` — Ainda não ativos no `ci.yml`):**
   - **Lighthouse CI (Mobile Slow 4G):** auditoria automatizada de `Performance >= 90`, `Accessibility >= 95`, `LCP <= 2.5s`, `CLS <= 0.05`.
   - **Auditoria de Queries SQL & `EXPLAIN ANALYZE`:** verificação automatizada de orçamento de queries via `prisma.$on('query')` e ausência de `Seq Scan` em tabelas quentes.
   - **Teste de Carga (`k6`):** simulação de carga HTTP/WebSocket validando `p95` dentro do SLO e taxa `5xx < 0.5%`.

---

## 7. Diagnóstico de Gargalos no Mundo 3D e Plano de Aproveitamento Máximo do Hardware (`MEL-26` a `MEL-29`)

### 7.1. Por que um Jogo no Navegador Pode Travar com Baixo Uso Aparente de CPU

- **Saturação de *Main Thread* única vs. múltiplos núcleos ociosos:** por padrão, JavaScript, Angular, geração procedural de terreno, física Havok WASM ([`babylon-physics.util.ts`](../apps/web/src/app/core/engine-ports/babylon-physics.util.ts)) e chamadas WebGL2 executam em **1 única thread de CPU**. Em processadores multi-core (ex.: 8 núcleos / 16 threads), saturar 100% dessa única thread aparece no sistema operacional como apenas `~6%–12%` de uso global de CPU, mas já ultrapassa o orçamento de `16,6 ms` (`60 FPS`) e gera travamentos severos.
- **Overhead de WebGL2 e ausência de `SharedArrayBuffer`:** chamadas WebGL2 passam pela camada de tradução **ANGLE** (OpenGL ES -> Direct3D 11 / Metal / Vulkan) por *draw call*, sem *Compute Shaders* nem *Render Bundles*. Além disso, threads WASM via `SharedArrayBuffer` permanecem bloqueadas enquanto os headers **`Cross-Origin-Opener-Policy`** (`COOP`) e **`Cross-Origin-Embedder-Policy`** (`COEP`) não estiverem habilitados em [`_headers`](../apps/web/public/_headers).
- **Limites reais da sandbox Web vs. potencial desbloqueável:** navegadores mantêm limites de heap por aba, orçamento de VRAM gerenciado pelo processo GPU e sincronização de quadros pelo *V-Sync* do monitor (`requestAnimationFrame`, escalando até `120–240 Hz` em monitores de alta taxa). Porém, combinando **pool de Web Workers + `OffscreenCanvas` + `COOP`/`COEP` + `WebGPUEngine` + texturas `KTX2`**, o motor passa a utilizar múltiplos núcleos de CPU e a GPU moderna com eficiência próxima à de aplicações nativas.

### 7.2. Gargalos Mapeados no Código de `/mundo/explorar` (Resolvidos no `MEL-26` em 2026-12-13)

| Área | Evidência Original e Solução Entregue no `MEL-26` | Resultado Medido |
| :--- | :--- | :--- |
| **Shader & VRAM do Terreno** | [`world-terrain-splat.material.ts`](../apps/web/src/app/features/world-sandbox/services/world-terrain-splat.material.ts) migrado para **Top-4 camadas dominantes** por pixel + fast-path `terrainCarpetMix >= 0.995` + `bindForSubMesh` sem closures; [`world-terrain-texture-array.ts`](../apps/web/src/app/features/world-sandbox/services/world-terrain-texture-array.ts) usa `512²` em `balanced`/`lite` (`1024²` no `ultra`), anisotropia `4`/`2`/`1` e `OffscreenCanvas` único com `willReadFrequently: true`. | Eliminação de readbacks síncronos, queda de VRAM de textura e *fill-rate* estável a `74–75 FPS`. |
| **Geração Síncrona & Colisão `MESH`** | [`world-terrain-heightfield.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-terrain-heightfield.model.ts) + [`world-gen.pool.ts`](../apps/web/src/app/features/world-sandbox/services/world-gen.pool.ts) movem terreno, horizonte e grama para pool de até 4 Web Workers com `Transferable` zero-copy; [`world-chunk-streamer.ts`](../apps/web/src/app/features/world-sandbox/services/world-chunk-streamer.ts) aplica no máximo 1 operação pesada por quadro (incluindo 1 unload/frame e `far.follow` condicionado), `viewRadiusChunks = 2` no `lite`/mobile e colisor Havok `PhysicsShapeHeightField` quadrado `45×45` (era `39×39` até 2026-12-22) sob demanda (`radius <= 1`). | `chunkMaxMs` caiu de `106–1169 ms` para `0,9–2,7 ms`; `farTileLastMs` caiu de `237–728 ms` para `0,3–0,7 ms`. |
| **Sombras, Batching & Folhagem** | [`world-shadows.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-shadows.view.ts) aplica snap de 2 m e `refreshRate = 2` no `balanced`; [`world-scenery-batcher.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-scenery-batcher.view.ts) agrupa cenário por regiões (`2×2` perto + `3×3` longe com LOD1 `-lite.glb`, sem `bush` nas sombras) compartilhando geometria sem `Mesh.clone()` (`DeepCopy`) e reciclando malhas; [`world-foliage.material.ts`](../apps/web/src/app/features/world-sandbox/services/world-foliage.material.ts) e [`world-grass.material.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass.material.ts) compartilham programas em `Effect.ShadersStore` com tick único por cena e pré-aquecimento [`warmNatureKitShaders`](../apps/web/src/app/features/world-sandbox/services/world-nature-kit.view.ts). | Draw calls no `ultra` caíram de ~`961` para `247–253`, triângulos de `22–33 M` para `10,2–10,6 M` e geometria estimada de `902,8 MB` para `42,9 MB`. |
| **Detecção de GPU & Watchdog** | [`QualityStore`](../apps/web/src/app/core/stores/quality.store.ts) distingue GPUs integradas (`isIntegratedWebGlRenderer`, mantendo Arc/RTX/RX no `ultra` e padronizando iGPUs em `balanced` no modo `auto`); [`world-fps-watchdog.ts`](../apps/web/src/app/features/world-sandbox/services/world-fps-watchdog.ts) acoplado a [`world-sandbox.renderer.ts`](../apps/web/src/app/features/world-sandbox/services/world-sandbox.renderer.ts) com escala dinâmica de resolução e rebaixamento automático sob FPS crítico sustentado. | Adaptação automática do `P1`/`M1` ao `P4`, com `PerfHUD` e RUM opt-in ativos. |
| **DOM & Compositor sobre WebGL** | [`app.html`](../apps/web/src/app/app.html) oculta `<cov-cenarios-backdrop />` em `/mundo/explorar` (`isWorldGame()`) preservando `/personagem`, e [`cenarios-backdrop.component.ts`](../apps/web/src/app/shared/hud/cenarios-backdrop.component.ts) anexa apenas o cenário ativo. | Eliminação de 6 camadas de imagem `1920px` sobre o canvas WebGL no mundo. |

### 7.3. Plano Estruturado em 4 Fases (`MEL-26` a `MEL-29`)

1. **Fase 0 / Laboratório (`MEL-27` — Concluído em 2026-12-13): Medição do Uso do PC, `PerfHUD` & Perfis de Teste (`doc 29 §6–§7`):**
   - Entregues o **`PerfHUD` (`Ctrl+Shift+P`)** com marcas de `performance` por fatia, roteiro Playwright `npm run perf:world` com comparação contra linha de base (`docs/perf/world-perf-baseline.json`), perfis de teste (`P1` Fraco a `P4` Topo + `M1` Celular) e resumo RUM opt-in (`POST /api/v1/telemetry/world-perf` + painel `/admin`).
2. **Fase 1 / Núcleo Principal & Multi-Core CPU (`MEL-26` — Concluído em 2026-12-13): Estancar o Lag Atual do Mundo 3D + Pool de Web Workers (`doc 29 §5` Fases 1–5):**
   - **Terreno/GPU:** `TerrainSplatPlugin` em **Top-4 camadas dominantes** + fast-path de tapete e `bindForSubMesh` sem closures, texturas `1024²` (`ultra`) / `512²` (`balanced`/`lite`), anisotropia `4`/`2`/`1` e `OffscreenCanvas` com `willReadFrequently: true`.
   - **Streaming, geração barata & colisão leves:** orçamento único por quadro em `world-chunk-streamer.ts` e `world-chunk-streaming.step.ts` (`1` chunk/unload/collider/flush por quadro, `viewRadiusChunks = 2` no `lite`/mobile) e `world-far-terrain.ts` com os anéis em `world-far-terrain.ring.ts` (1 bloco distante por quadro mantendo o antigo visível, `useBoundingInfoFromGeometry`), gradiente central pelos vizinhos em `Float32Array`/`Uint32Array`, colisor `PhysicsShapeHeightField` `45×45` no Havok (mesmos vértices da malha, era `39×39` até 2026-12-22) e matrizes congeladas (`freezeWorldMatrix()`).
   - **Sombras, folhagem, Workers & watchdog:** batching regional sem `Mesh.clone()` (`DeepCopy`) com reciclagem e LOD1 `-lite.glb` em `world-scenery-batcher.view.ts`, `bush` fora do mapa de sombras, snap de 2 m + `refreshRate = 2` no `balanced`, tick único + `Effect.ShadersStore` + `warmNatureKitShaders`, flores em 2 passagens `Float32Array` em `world-grass-sectors.view.ts`, `scene.skipPointerMovePicking = true`, `<cov-cenarios-backdrop />` oculto no mundo 3D, pool de até 4 Web Workers (`world-gen.pool.ts`) com `Transferable` zero-copy, `WorldFpsWatchdog` conectado ao mundo e detecção de GPU integrada em `QualityStore`. Métricas pós-`MEL-26` gravadas em [`docs/perf/world-perf-baseline.json`](perf/world-perf-baseline.json) e [doc 29 §7.3](29-plano-desempenho-do-mundo-3d.md#73-resultado-medido-pós-mel-26-fases-15--2026-12-13).
3. **Fase 2 / Multi-Core Avançado & GPU Moderna (`MEL-28` — Prioridade P1): `COOP`/`COEP` + `OffscreenCanvas` + `WebGPUEngine` + `KTX2` (`doc 29 §5` Fase 6):**
   - Configurar `Cross-Origin-Opener-Policy: same-origin` e `Cross-Origin-Embedder-Policy: credentialless` em [`_headers`](../apps/web/public/_headers) (validando Google OAuth e scripts externos) para habilitar `SharedArrayBuffer` e threads WASM, e avaliar execução de Babylon.js + `HavokPhysics` em Worker dedicado via **`OffscreenCanvas`** caso as medições exijam.
   - Inicializar `WebGPUEngine` (nativo no `@babylonjs/core` `9.x`) quando suportado, com fallback automático para `Engine` (WebGL2), substituir o `RawTexture2DArray` RGBA descomprimido por texturas **`.ktx2` (BasisU / UASTC / ETC1S)**, compactar `.glb` com `gltfpack -tc` e aplicar LOD geométrico em árvores e rochas por distância.
4. **Fase 3 / Gate 3 Automatizado no CI (`MEL-29` — Prioridade P1):**
   - Estender o roteiro Playwright (`apps/web/e2e/` e `perf:world`) com medição contínua de *frame time* `p95`/`p99`, ausência de *long tasks* (`> 50 ms`) durante navegação no mapa e verificação de `0` malhas/materiais/texturas retidos após `dispose()` (materializando o Gate 3 da Seção 6).
