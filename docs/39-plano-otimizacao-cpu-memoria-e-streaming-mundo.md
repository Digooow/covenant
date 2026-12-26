# 39 — Plano de Otimização de CPU, Memória e Streaming de `/mundo/explorar` (`MEL-81` a `MEL-85`)

> **Prioridade:** **P0** (logo abaixo do portão `P0-CI` de CI/CD & SonarQube).
> **Criado em:** 2026-12-26, a partir do relatório real do `PerfHUD` em `/mundo/explorar` (`P4 / ultra`, `1920×914`, `16 cores / 32 GB`, `WebGPU xe-2hpg`).
> **Regra Zero de UI:** preservar HUD, qualidade visual de perto e transições suaves (crossfade/reveal/impostores), sem buracos no chão nem pop-in brusco.

---

## 1. Baseline Capturado (Antes das Melhorias)

Relatório `PerfHUD` capturado em `2026-12-26T07:36:44.132Z` com o jogador sozinho no mundo (sem monstros, sem construções):

| Métrica | Valor Baseline | Observação |
|---|---:|---|
| `profile` / `tier` | `P4` / `ultra` (`auto`) | `16` cores, `32 GB`, `1920×914`, `WebGPU xe-2hpg` |
| `frames.fpsCurrent` / `fpsAvg` | `38.2` / `31.2` | `8.793` frames em `322,1 s` |
| `frames.frameAvgMs` / `P95` / `P99` / `Worst5s` | `32.01` / `44.9` / `85.6` / `105.3 ms` | `2.364` > 33 ms, `488` > 50 ms |
| `longTasksLastMin` / `cpuPressure` | `56` / `critical` | Escalonador do SO sob saturação |
| `cpu.totalMs` | `46.33 ms` | Gargalo reportado: `CPU` |
| `cpu.physicsMs` | `27.06 ms` | **Contaminado** pelo game loop inteiro (`onAfterPhysicsObservable`) |
| `cpu.logicMs` / `worldBuildMs` / `gpuSubmitMs` | `6.6` / `0.1` / `4.69 ms` | `logicMs` e `worldBuildMs` mostravam só o último quadro |
| `cpu.chunkLastMs` / `chunkMaxMs` / `farTileLastMs` / `colliderLastMs` | `1.5` / `7.8` / `0.2` / `0.5 ms` | `chunkBuildsTotal: 775` |
| `workers` (`w-1`..`w-12`) | `110.3` a `422.4 ms/s` | 12 workers ocupados continuamente (~2,5 núcleos cheios) |
| `gpu.frameMs` / `drawCalls` / `activeMeshes` / `triangles` | `13.31 ms` / `162` / `163` / `2.028.642` | `textures: 180` |
| `memory.jsHeapUsedMb` / `Limit` | `569.5` / `4.192 MB` | Pressão de GC |
| `memory.estTexturesMb` / `estGeometryMb` | `558.7` / `566.4 MB` | ~`1,7 GB` somados (RAM + estimativa GPU) |
| `memory.sceneObjects` | `1.781` meshes | Custo contínuo em `evaluateActiveMeshes` |
| `world.loadedChunks` / `farTiles` / `sceneryObjects` | `322` / `264` / `589.693` | `farDiagnostics: 4:33/0/24 16:41/0/41 48:165/60/165 576:25/21/25` |

---

## 2. Causas Raiz Identificadas no Código

1. **Tela de carregamento abrindo andando a pé:** `holdIfViewDefective` em `apps/web/src/app/features/world-sandbox/services/world-load-step.ts` checava `isViewClear` com `DEFECT_GRACE_MS = 300 ms` e exigia `sceneryPending === 0` e `grass` pronta mesmo andando. Qualquer atraso de 300 ms abria a tela de carregamento.
2. **Fila de cenário entupindo a si mesma:** `FULL_DETAIL_TREE_DISTANCE_M.refocus = 8` (`world-full-detail.model.ts`) marcava regiões visíveis em `state.dirty` a cada 8 m andados, competindo na mesma fila de `flushDirtyRegions` com chunks novos ainda não desenhados (`world-scenery-batcher.view.ts`).
3. **`physicsMs` enganoso no PerfHUD:** `bindWorldFrameStep` registra em `scene.onAfterPhysicsObservable` no mount; `SceneInstrumentation.capturePhysicsTime = true` só era ativado ao abrir o painel, inserindo seu observer **depois** do game loop inteiro. `logicMs` e `worldBuildMs` guardavam apenas o último quadro isolado.
4. **Excesso de tiles de grama e saturação de workers/IndexedDB:** `FAR_REACH.horizonRadiusM = 1200` (`world-ground-cover.model.ts`) gerava milhares de tiles e centenas de MB de thin instances além do necessário (o shader `TERRAIN_CARPET` já cobre o horizonte). `MAX_WORKERS = 12` (`world-gen.pool.ts`) + `REGION_EXTRA_CHUNKS = 8` (`world-chunk-prefetch.ts` / `world-chunk-region.ts`) + cache de `farTile` (cuja `openMask` quase nunca dá hit) e duas transações `readwrite` por escrita no IndexedDB (`world-gen.cache.store.ts`) mantinham `cpuPressure: "critical"`.
5. **589.693 objetos JS de cenário + micro-props invisíveis longe:** `SceneryPlacement[]` consome heap rastreado pelo GC e `structuredClone` entre worker e thread principal; além disso, `pebbles`/`litter`/`flowers`/`grass` distantes eram processados mesmo a > 140 m (< 1 px).
6. **Havok superdimensionado + câmera reamostrando ruído todo frame + far terrain pesado:** `COLLIDER_SAMPLES = 45` (`world-terrain-surface.model.ts`), `clearOrbitFromGround` recalculando altura por ruído multi-oitava mesmo parado (`chibi-follow-camera.ts`), `WORLD_FULL_VIEW_PROFILE` com `48: cells 96, radiusTiles 6` (`world-view-profile.model.ts`) e varredura contínua em `syncOneChunkNearState`.
7. **Texturas duplicadas entre LODs:** `loadNatureKit` (`world-nature-kit.view.ts`) carrega `-ultra`, `-lite` e `-far` em paralelo sem compartilhar texturas idênticas entre `perto` e `meio`, e micro-props (`<= 2 m`) carregam texturas de até `1024 px`.

---

## 3. Metas Pós-Execução (`P4 / ultra`, `1920×914`)

| Métrica | Baseline | Meta Fases 1–4 | Meta Fase 5 |
|---|---:|---:|---:|
| Telas de carregamento andando | Frequentes | **0** | **0** |
| CPU total (`totalMs`) | `46,33 ms` | **`< 8 ms`** | **`< 6 ms`** |
| Física + Lógica | `27,06 + 6,6 ms` | **`< 3 ms`** | **`< 2,5 ms`** |
| Long Tasks / min (`> 50 ms`) | `56` | **`0–2`** | **`0`** |
| `cpuPressure` | `critical` | `nominal` / `fair` | `nominal` |
| FPS médio | `31,2` | **`60+`** | **`60+` com folga** |
| JS Heap | `569,5 MB` | **`< 180 MB`** | **`< 150 MB`** |
| Geometria GPU estimada | `566,4 MB` | **`< 130 MB`** | **`< 120 MB`** |
| Texturas GPU estimadas | `558,7 MB` | `~420 MB` (dedup) | **`< 180 MB` (KTX2, `MEL-28`)** |

---

## 4. Etapas em Prioridade P0 (Checklist de Execução)

| ID | Status | Commit | Escopo e Arquivos-Alvo | Validação Focada |
|---|:---:|---|---|---|
| **MEL-81** | `[x] Concluída` | `262ee02` (PR `#145`) | **Fim do carregamento andando + PerfHUD real + fila de prioridade de cenário:** `world-perf-window.model.ts` (novo), `world-perf-probe.ts`, `world-load-step.ts`, `world-chunk-readiness.ts`, `world-full-detail.model.ts`, `world-scenery-batch-mesh.ts`, `world-scenery-batcher.view.ts` e specs. | `world-perf-probe`, `world-load-step`, `world-chunk-readiness`, `world-scenery-batcher.view`, `world-scenery-focus` (`28/28` verdes) |
| **MEL-82** | `[x] Concluída` | `1fe384e` (PR `#145`) | **Grama (~90% menos tiles) + freio de workers + cache IndexedDB:** `world-ground-cover.model.ts` (`close 26/22/16`, `near 52/44/28`, `far 180`, `horizon 340`), `world-gen.pool.ts` (`MAX_WORKERS: 6`, `LARGE_PC_RESERVED_CORES: 8`), `world-chunk-prefetch.ts` (`REGION_EXTRA_CHUNKS: 2`, `MEMORY_EXTRA_CHUNKS: 1`, `CACHE_SLACK: 16`), `world-chunk-region.ts` (`MAX_IN_FLIGHT: 1`), `world-gen.cache.model.ts` (sem cache `farTile`), `world-gen.cache.store.ts` (transação única `readwrite`) e specs. | `world-ground-cover.model`, `world-grass-field.view`, `world-grass.material`, `world-gen.pool`, `world-chunk-region`, `world-chunk-prefetch`, `world-gen.cache.*` (`verify:push` `17/17`) |
| **MEL-83** | `[x] Concluída` | `e7aba84` (PR `#145`) | **Cenário compacto (SoA zero-copy + filtro micro-props + raio 6):** `world-full-detail.model.ts` (`FULL_DETAIL_NATURE_RADIUS_CHUNKS: 6`), `world-scenery-batcher.view.ts` (`MICRO_PROP_CULL_M = 140`), `world-scenery-pack.model.ts` (novo SoA `Transferable`), `world-gen.protocol.ts`, `world-gen.runner.ts`, `world-chunk-prefetch.ts`, `world-chunk-streaming.step.ts`, `world-chunk-assembly.ts` e specs. | `world-scenery-pack.model`, `world-scenery-batcher.view`, `world-gen.pool`, `world-chunk-prefetch`, `world-chunk-region`, `world-atmosphere.model` (`verify:push` `17/17`) |
| **MEL-84** | `[x] Concluída` | `e81ad98` (PR `#145`) | **Havok leve + `logicMs < 1.5 ms` + malhas distantes:** `world-terrain-surface.model.ts` (`COLLIDER_SAMPLES: 25`), `sampleChunkHeightField` bilinear O(1) em `world-terrain-heightfield.model.ts` + fast-path em `world-chunk-streamer.ts`/`world-sandbox-ground.ts`/`world-player-input.ts`/`world-sandbox.renderer.ts`, dirty-check `OrbitClearanceCache` em `world-camera-clearance.model.ts` + `chibi-follow-camera.ts`, `WORLD_FULL_VIEW_PROFILE` (`16: cells 48`, `48: cells 48, radiusTiles 4`), early-out `nearSyncKey` em `world-chunk-streaming.step.ts` e specs. | `world-terrain-heightfield.model`, `world-camera-clearance.model`, `world-view-profile.model`, `world-chunk-streaming.step` (`verify:push` `17/17`) |
| **MEL-85** | `[x] Concluída` | `b8a6e83` (PR `#145`) | **Deduplicação de texturas LOD + micro-props `<= 512 px` + roadmap KTX2:** `world-texture-shrink.ts` (`textureScaleForModel` com `MICRO_PROP_MAX_HEIGHT_M = 2`), `deduplicateNatureLodTextures` em `world-nature-kit.util.ts` + chamada em `world-nature-kit.view.ts`, roadmap KTX2/BasisU (§6 deste doc) e specs. | `world-texture-shrink`, `world-nature-kit.view` |
| **MEL-86** | `[x] Concluída` | _este commit_ | **Fim dos engasgos e telas de carregamento em voo + estabilidade E2E SwiftShader (`P0-CI`):** `world-load-step.ts` (`OUTRUN_GRACE_MS = 1_500`, `isViewClear` e viagem em voo ignoram grama/cenário/overlap e só seguram buraco real), `WorldFollowMotion` em `world-frame-step.ts`/`world-sandbox-ground.ts`/`world-chunk-streamer.*`, pausa e cancelamento de grama em voo rápido/alto (`FAST_FLIGHT_SPEED_MPS: 42`, `HIGH_ALTITUDE_M: 65`) em `world-grass-field.{view,state}.ts`, `prefetchAhead` dinâmico (`4..12` chunks) e orçamento acelerado em voo rápido, coalescência `DirtyFarQueue` (`MASK_COALESCE_MS = 140`) em `world-far-terrain.{retired,ring}.ts`, e timeouts `WORLD_FRAME_POLL_TIMEOUT_MS` em `world-perf-gate.e2e.ts` e `covenant-journey.e2e.ts`. | `world-load-step`, `world-grass-field.view`, `world-chunk-prefetch`, `world-chunk-streaming.step`, `world-far-terrain.ring` |
| **MEL-87** | `[x] Concluída` | _este commit_ | **Pipeline SoA zero-alloc no cenário + pool ampliado de malhas:** `world-scenery-pack.model.ts` (`createScratchPlacement`, `forEachPackedPlacement`, `extractPackedPlacements`, `isPackedScenery`), `LoadedChunk` e `StoredChunkScenery` mantêm `PackedScenery` sem `unpackScenery` na thread principal (extraindo só sólidos sob demanda para colisores e só troncos cacheados para câmera), `pushInstance` escalar sem arrays temporários em `world-scenery.view.ts`, `MAX_RECYCLED_PER_TEMPLATE: 8` + `staticBuffer: false` em `world-scenery-batch-mesh.ts`, e `flushSet` priorizando a região mais próxima via `pickClosestRegionKey` em `world-scenery-region-index.util.ts` / `world-scenery-batcher.view.ts` (pulando refocus em voo rápido). | `world-scenery-pack.model`, `world-scenery-batcher.view`, `world-scenery-collider-refit` |
| **MEL-88** | `[x] Concluída` | `ed4b8bf` | **Sombras de nuvens móveis no terreno (`MEL-71`) + biomas mais ricos:** `terrainMaterial` exposto em `WorldGround` e conectado em `world-sandbox.renderer.ts` → `world-sky.controller.ts` usando `writeCloudShadowUniform` + `setTerrainCloudShadow` (elevação solar física e zero alocação); densidade ampliada em `world-biome-catalog.data.json` (`campo`, `bosque`, `floresta`, `planicie`, `pantano`, `pedreira`, `deserto`, `vulcanico`) mantendo intactos os conjuntos permitidos de cada bioma. | `world-sky.controller`, `world-scenery.model` |
| **MEL-89** | `[x] Concluída` | `31b5176` | **Eliminação do gargalo de GPU na Floresta Fechada (`305–410M → 29–67M tris`, shadow `101,6M → 0–0,6M`):** `FULL_DETAIL_TREE_DISTANCE_M` (`perto: 32`, `meio: 95`), `FULL_DETAIL_SMALL_DISTANCE_M` (`maxHeightM: 2.5`, `meio: 45`, `cardBand: 16`), distância 3D (`x, y, z`) em `FocusPoint`/`RegionBounds` + correção de refocus pós-`skipRefocus`, culling 3D escalonado de sub-bosque (`pebbles`/`litter`/`grass`/`flowers`/`fern`/`bush`) + `FAR_REGION_SPAN_CHUNKS = 4`, shadow proxy oculto `-far.glb` (`layerMask = 0`, `world-scenery-shadow.util.ts`) + pausa de sombras em voo alto (`> 70 m`), `#define OPAQUE_FAR` em `covenantFoliage` (Early-Z em `-lite`/`-far`), `floresta` rebalanceada (`propRolls: 2, coverRolls: 3`) e skip de colisores Havok acima de `35 m`. | `world-scenery-focus`, `world-scenery-batcher.view`, `world-scenery.model`, `world-foliage.material`, `world-shadows.view`, `world-nature-kit.view`, `world-chunk-streaming.step` |
| **MEL-90** | `[x] Concluída` | _este commit_ | **CPU, UBO dirty-check e zero-alloc no loop de render (sem mexer no mapa):** dirty-check por UBO em `AtmosphereFogPlugin` (`version` em `AtmosphereFogState`) e `PlantBendPlugin`; reúso de GPU buffer com folga (`1.25×` + `thinInstanceBufferUpdated`) em `world-scenery-batch-mesh.ts` + `subarray()` em `GrowableFloat32`; bounding box fundida em passagem única em `world-grass-sector-buffers.ts`; scratch único `ctx` em `world-grass.material.ts`; skip de `time` em `world-foliage.material.ts` sem `CARDS`/vento; cache de flags de uniformes em `world-sky.controller.ts`; lista fixa `deckMaterials` em `world-cloud-deck.view.ts`; assinatura escalar e `cameraPos`/`planetCurve` com dirty-check em `world-clouds.view.ts`. | `world-atmosphere-fog.plugin`, `world-plant-bend.plugin`, `world-scenery-batcher.view`, `world-grass-sector-buffers`, `world-grass.material`, `world-foliage.material`, `world-sky.controller`, `world-sky-views` |
| **MEL-91** | `[x] Concluída` | _este commit_ | **GPU pipeline e otimização matemática pura de shaders (sem mexer no mapa):** `antialias: false` no swapchain em `worldEngineSettings` (fim do duplo MSAA com `DefaultRenderingPipeline`); `scene.autoClear = false` no `world-sandbox.renderer.ts` (reativado no modo debug `hideSky`); early-out em `terrainSnow` (`y < 620`), early-out em `terrainEdge` (grupo vazio/peso único), eliminação de `distance`/`normalize` duplicados e guard no bump `dFdx/dFdy` (derivadas de altura preservadas em quad uniforme) em `world-terrain-splat-shaders.data.json`; early-out antes de `fbm3`, `cloudLightDensity` (2 oitavas) para luz e empty-space skipping em `world-clouds-shaders.data.json`. | `world-engine-backend`, `world-mount-lifecycle`, `world-terrain-splat.material`, `world-clouds.view` |
| **MEL-92** | `[x] Concluída` | _este commit_ | **Multi-core CPU (Binary Min-Heap, pool adaptativo e worker de texturas do terreno):** `world-gen.queue.ts` migrado de `splice`/`shift` O(N) para Binary Min-Heap O(log N) com desempate FIFO e `heapify` O(N) na compactação; `world-gen.pool.ts` ampliado para `MAX_WORKERS = 10` (`LARGE_PC_RESERVED_CORES = 4`) com `setMaxActiveWorkers` dinâmico em `world-chunk-streaming.step.ts` (econômico `4` vs burst `10` no warmup/voo rápido/fila cheia); novo `world-terrain-texture.worker.ts` + helper compartilhado `world-terrain-texture-decode.util.ts` decodificando texturas do terreno fora da main thread com transferência zero-copy (`Transferable`) e `terminate()` determinístico. | `world-gen.pool`, `world-terrain-texture-array`, `world-chunk-streaming.step` |
| **MEL-93** | `[x] Concluída` | _este commit_ | **WebGPU nativo por padrão (`WEBGPU_BY_DEFAULT = true`):** desktop real com `navigator.gpu` sobe em WebGPU com fallback automático ao WebGL2, `?motor=webgl2` para A/B e navegadores automatizados (`webdriver`) mantidos em WebGL2 para estabilidade do CI/SwiftShader. _(Conversão offline `.ktx2` / `MEL-28` aguarda CLI `toktx`/`gltf-transform`.)_ | `world-engine-backend` |

---

## 5. Como Continuar na Próxima Sessão (Handoff para Claude / Próximo Agente)

Se a sessão anterior encerrar por limite de tokens/contexto:

1. Abra este arquivo (`docs/39-plano-otimizacao-cpu-memoria-e-streaming-mundo.md`) e verifique qual é a **primeira etapa `[ ] Pendente`** na tabela da §4.
2. Rode `git status -s` e `git log -n 5 --oneline` para confirmar que a etapa anterior já foi commitada e enviada para `origin/main` (nunca misture duas etapas sem commit).
3. Antes de editar qualquer código, leia apenas os arquivos-alvo e specs listados naquela etapa (isolamento de domínio + respeito a `max-lines: 300`, zero `any`, zero clones Type-1/Type-2).
4. Execute os testes focados da etapa, atualize a tabela da §4 (`[x] Concluída` + hash do commit), `docs/00-fila-prioritaria-melhorias.md` e `docs/14-status-e-changelog-implementacao.md` (+ `README.md` se houver novo doc/rota).
5. Rode **`npm run verify:push`** (e `npm run audit:sonar` quando `SONAR_TOKEN` estiver configurado). Proibido `--no-verify` e `--force`.
6. Faça `git add` seletivo → `git commit` atômico (Conventional Commits) → `git push origin main` → `npm run audit:ci`.
7. Após concluir `MEL-85`, colete um novo snapshot do `PerfHUD` em `/mundo/explorar` (`P4 / ultra`, `1920×914`) e registre o comparativo Antes × Depois na §3.

---

## 6. Próximo Passo Offline de VRAM: Compressão GPU KTX2 / BasisU (`MEL-28`)

Com `MEL-85`, texturas duplicadas entre `perto` (`-ultra`) e `meio` (`-lite`) são compartilhadas e micro-props (`heightM <= 2 m`) caem para `<= 512 px` em memória, mas os arquivos ainda trafegam como WebP/RGBA8 descomprimido na placa de vídeo (`~4 B/px + mipmaps`). Para atingir a meta `< 180 MB` de VRAM de texturas sobrando espaço para monstros, personagens e construções:

1. **Texturas do terreno (`apps/web/public/assets/game/textures/tex_terreno_*.webp`):** converter offline em `basis`/`toktx` para `.ktx2` (UASTC/ETC1S) e carregar diretamente em `RawTexture2DArray` / `CompressedTexture` sem `OffscreenCanvas` + `getImageData` na CPU (~`89 MB → ~18–22 MB`).
2. **Kit de natureza (`apps/web/public/assets/game/models/env/{arvores,plantas}/*-{ultra,lite,far}.glb`):** aplicar `KHR_texture_basisu` via `gltf-transform ktx2` (mantendo `Draco` para geometria — único decodificador configurado no Babylon do projeto) e validar no `npm run assets:gate`.
3. **Atlas de impostores e cartazes (`tex_env_arvores_impostor.webp`, atlas de cartazes):** comprimir em BC7/ASTC via `.ktx2` com alpha preservado.
