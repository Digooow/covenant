# ADR-0002: Arquitetura Multi-Core do Mundo 3D (Batching em Workers, `SharedArrayBuffer`, Física Espacial, Compute Culling e Fundação `OffscreenCanvas`)

- Status: Substituído por ADR-0003 e doc 43 (Versão Web 3D / Babylon.js descontinuada — mantido apenas como referência para migração em Unreal Engine 5.9 / C++20)
- Data: 2026-12-26
- Sistemas afetados: `web`, `docs`

## Contexto

Com a adoção do WebGPU nativo (`ADR-0001`), o mundo `/mundo/explorar` já gerava terreno, horizonte e grama em um pool de Web Workers (`w-1`..`w-10` adaptativo em `world-gen.pool.ts`, `MEL-92`), além de `world-terrain-texture.worker.ts`, `world-water-depth.worker.ts` e `world-atlas-map.worker.ts`. Entretanto, o loop de cada frame ainda concentrava na thread principal:

1. **Batching de cenário (`thinInstance`):** seleção de LOD, culling 3D de sub-bosque e montagem de matrizes `Float32Array` para regiões visuais e shadow proxies (`world-scenery-batcher.view.ts`).
2. **Simulação de atores remotos:** interpolação temporal e encapsulamento toroidal executados no loop principal de render.
3. **Consultas espaciais:** varreduras de `heightField` e resolução de segmento contra cilindros sólidos no mesmo contexto do render.
4. **Visibilidade em escala:** frustum culling exclusivamente na CPU, sem aproveitar compute shaders WGSL em GPUs WebGPU.
5. **Acoplamento DOM × Render:** ausência de protocolo tipado e codec de input zero-alloc para futura migração de renderização para `OffscreenCanvas`.

O site já envia `Cross-Origin-Opener-Policy: same-origin` e `Cross-Origin-Embedder-Policy: credentialless` em [`apps/web/public/_headers`](../../apps/web/public/_headers), habilitando `crossOriginIsolated === true`, `SharedArrayBuffer` e `Atomics` sem alterar infraestrutura.

## Decisão

Implementar uma arquitetura multi-core incremental em 5 frentes integradas (`MEL-94` a `MEL-98`), preservando o `PhysicsCharacterController` síncrono do herói (menor latência de input), compatibilidade total com WebGL2/CI/SwiftShader e encerramento determinístico de todos os workers (`workerCount === 0` no gate `MEL-29`):

1. **`MEL-94` — Pool de Workers de Batching de Cenário (`sb-1`, `sb-2`):**
   - Extrair lógica pura de montagem (`buildRegionBatchBuffers` e `shouldCastShadowProxy`) para `world-scenery-batch.model.ts` (zero imports de Babylon, única fonte de verdade entre worker e fallback síncrono).
   - Replicar `SceneryCatalogSnapshot` e `PackedScenery` uma única vez por chunk para `world-scenery-batch.worker.ts`; em `refocus`, trafegar apenas `chunkIds` e foco, devolvendo `Float32Array` de matrizes via `Transferable` zero-copy.
   - `world-scenery-batcher.view.ts` aplica resultados prontos apenas com `thinInstanceSetBuffer` + `setBoundingInfo`, mantendo `flushSync` para o spawn inicial (`primeSpawnChunk`) e `pendingCount()` restrito a pendências estruturais (`hasAsyncWork()` separado para `canSkipFrame`).
2. **`MEL-95` — Canal `SharedArrayBuffer` Lock-Free Double-Buffered + Worker de Simulação (`sim-1`):**
   - Criar `world-sim-shared.model.ts` com cabeçalho `Int32Array` alinhado, plano de foco local e dois planos `Float32Array` de atores alternados atomicamente via `Atomics.store`/`Atomics.load`/`Atomics.add` (fallback automático para `ArrayBuffer` quando `!crossOriginIsolated`).
   - `world-sim.worker.ts` interpola atores remotos (`RemoteAvatarBuffer` + `nearestImageInto`) em loop de `16 ms` só enquanto houver atores registrados, publicando direto na memória compartilhada sem `postMessage` por frame.
3. **`MEL-96` — Worker Dedicado de Física Espacial (`phys-1`):**
   - `world-physics.worker.ts` mantém índice de `heightField` e colisores sólidos compactados (`Float32Array` stride 5) para consultas espaciais em lote (`sampleChunkHeightField` + `resolveSegmentAgainstCircles` de `@covenant/shared`) fora da thread principal.
   - `PhysicsCharacterController` do jogador permanece síncrono para evitar atraso de resposta de controle e manter compatibilidade com o Havok WASM single-threaded oficial (`@babylonjs/havok`).
4. **`MEL-97` — WebGPU Compute Shader Culling (WGSL):**
   - `world-gpu-cull.compute.ts` fornece `WORLD_GPU_CULL_WGSL` (`@compute @workgroup_size(64)` testando 6 planos de frustum e distância máxima ao quadrado), `evaluateSpheresAgainstFrustum` (paridade CPU/testes) e `createWorldGpuCuller(engine, maxInstances)` retornando `null` com custo zero fora de WebGPU com `supportComputeShaders`.
5. **`MEL-98` — Fundação `OffscreenCanvas` Render Worker:**
   - `world-offscreen-canvas.model.ts` define detecção segura por opt-in explícito (`?renderWorker=1`, bloqueado em `webdriver`), protocolo discriminado `WorldRenderBridgeCommand`/`WorldRenderBridgeEvent` e codec de input bit-packed compatível com `SharedArrayBuffer`/`ArrayBuffer`.
6. **Telemetria e zero duplicação:**
   - Extrair `WorkerBusyWindow` (`world-worker-metrics.util.ts`) compartilhado entre `world-gen.pool.ts`, `world-scenery-batch.pool.ts`, `world-sim.client.ts` e `world-physics.client.ts`.
   - `ground.workerStats()` agrega todos os workers (`w-*`, `sb-*`, `sim-1`, `phys-1`) no `PerfHUD`, e `ground.dispose()` encerra todos os pools/clientes de forma determinística.

## Consequências

- **Positivas:** tira montagem de `thinInstance`, interpolação de atores e consultas espaciais em lote da thread principal; prepara GPU compute culling e `OffscreenCanvas` sem quebrar WebGL2, CI ou `MEL-29`; mantém teto conservador de workers (evitando saturação do escalonador observada em `MEL-82`).
- **Negativas:** aumenta a contagem de arquivos de infraestrutura em `world-sandbox/services/` e requer sincronização de chunks/catálogo entre main thread e workers.
- **Critério para cutover futuro do `OffscreenCanvas`:** só habilitar por padrão após portar eventos de teclado/mouse/pointer-lock/resize completos, validar perda de dispositivo WebGPU no worker e confirmar ganho líquido em `PerfHUD` sem regressão de `p99` ou E2E.

## Validação

- Specs unitários dedicados: `world-scenery-batch.model.spec.ts`, `world-scenery-batch.pool.spec.ts`, `world-scenery-batcher.view.spec.ts`, `world-sim-shared.model.spec.ts`, `world-sim.client.spec.ts`, `world-physics.client.spec.ts`, `world-gpu-cull.compute.spec.ts`, `world-offscreen-canvas.model.spec.ts`, `world-gen.pool.spec.ts`.
- Gate `MEL-29` (`apps/web/e2e/world-perf-gate.e2e.ts`): valida `workerCount === 0` após sair do mundo.
- Portão `P0-CI`: `npm run verify:push`.
