# ADR-0001: Arquitetura Web GPU-First (WebGPU WGSL, Liberação de RAM CPU e KTX2 Auto-Hospedado)

- Status: Substituído por ADR-0003 e doc 43 (Versão Web 3D / Babylon.js descontinuada — mantido apenas como referência para migração em Unreal Engine 5.9 / C++20)
- Data: 2026-12-25
- Sistemas afetados: `web`, `scripts`, `docs`

## Contexto

O Covenant Engine mantém foco **exclusivo na versão Web primeiro**, adiando o empacotamento desktop instalável (estilo Discord/Electron) para uma etapa posterior, caso as medições em máquina real mostrem necessidade de ultrapassar o teto de ~4 GB de heap JS por aba.

Os três gargalos reais do navegador são:

1. **RAM JS da aba (~4 GB):** cópias em CPU de malhas já enviadas para a GPU (`geometry` em cache) e picos de `ImageBitmap`s decodificados em paralelo durante a carga do terreno competem pelo limite de memória da aba.
2. **VRAM e envio para GPU (`gpuSubmitMs`):** texturas `.webp` chegam decodificadas em `RGBA` cru na GPU (sem compressão de bloco `BC7`/`ASTC`/`ETC1S`), enquanto o caminho anterior de `WebGPU` em `world-engine-backend.ts` mantinha `StandardMaterial.ForceGLSL = true` e `PBRBaseMaterial.ForceGLSL = true` globalmente (o que deixou a cena preta no primeiro teste na Intel Arc B580 / Opera).
3. **Zero CDN externo:** a CSP e o isolamento `COOP`/`COEP` do site exigem que todos os transcoders/conversores WASM sejam auto-hospedados a partir de `node_modules`.

As medições de referência registradas em [`docs/perf/world-perf-baseline.json`](../perf/world-perf-baseline.json) mostram que a lógica TypeScript (`0,4–0,9 ms`) e a física Havok WASM (`0,1–0,4 ms`) já têm ampla folga frente ao envio de GPU (`3,3–8,5 ms`) e ao uso de VRAM.

## Decisão

Manter a stack atual (**TypeScript + Angular 22 + Babylon.js 9 + Havok WASM + NestJS 11 + `@covenant/shared`**) e evoluir na direção **GPU-first na Web** em frentes incrementais:

1. **WebGPU nativo (`WGSL`) por padrão com fallback automático para WebGL2 (`babylon-backend.util.ts` + `world-engine-backend.ts` + `babylon-stage.util.ts`):**
   - Remover o `ForceGLSL` global (`StandardMaterial.ForceGLSL` / `PBRBaseMaterial.ForceGLSL`) para que materiais PBR/glTF (árvores, rochas, avatares) e `StandardMaterial` rodem em **WGSL nativo** no WebGPU.
   - Migrar os 5 plugins de material do mundo (`AtmosphereFogPlugin`, `PlanetCurvaturePlugin`, `NatureRevealPlugin`, `PlantBendPlugin`, `PlantCardAlphaPlugin`), `world-sky-stars.view.ts` e a sombra de contato do pavilhão (`createPavilionContactShadow` em `babylon-stage.util.ts`) para suportar `ShaderLanguage.WGSL` nativo junto do GLSL.
   - Manter `forceGLSL = true` (3º argumento do construtor de `StandardMaterial`) **exclusivamente** no material do terreno (`createTerrainSplatMaterial`), pois `TerrainSplatPlugin` usa `sampler2DArray` GLSL customizado convertido via `glslang` → `twgsl`.
   - Reaproveitar `/assets/babylon-webgpu/{glslang,twgsl}/` (carregamento **estritamente sequencial** pelo global `Module` compartilhado, com cache singleton por aba), dynamic `import()` de `webgpuEngine`, timeouts em todas as etapas (`IsSupportedAsync`, conversores e `initAsync`) e descarte (`engine?.dispose()`) no `catch` de `createWebGpuEngineCore`.
   - Aceitar `?motor=webgpu|webgl2|auto`, alias `?renderer=webgpu|webgl2|auto` e preferência opcional em `localStorage` (`covenant_renderer_pref`).
   - Ativar **`WEBGPU_BY_DEFAULT = true`** em `/mundo/explorar` e no Estúdio `/personagem` para navegadores reais com `navigator.gpu`, com fallback automático para WebGL2 caso WebGPU falhe, não exista ou estoure timeout (mantendo `webdriver` em WebGL2 para estabilidade do CI/SwiftShader).
2. **Deixar na aba só o essencial (liberação de cópias CPU pós-upload):**
   - Chamar `mesh.geometry?.clearCachedData()` em malhas estáticas após o upload para a GPU: estrelas (`world-sky-stars.view.ts`), água radial (`world-water.view.ts`), praça (`world-plaza.view.ts`), cartazes de plantas (`world-plant-cards.view.ts`) e templates do kit da natureza (`world-nature-kit.util.ts`) — neste último caso **somente após** `prepareSceneryFootprints(kit)` medir e cachear as pegadas de troncos/rochas em `world-scenery-collider-refit.ts`.
   - Em `world-terrain-texture-array.ts`, manter o `fetch` paralelo dos `.webp`, mas decodificar **1 `ImageBitmap` por vez** via cadeia de `Promise` (evitando `no-await-in-loop`), fechando cada bitmap imediatamente no `finally`.
3. **Infra auto-hospedada `.ktx2` / Basis Universal (zero CDN):**
   - Usar `@babylonjs/ktx2decoder@9.38.0` como `devDependency` na raiz e atualizar `scripts/sync-draco-assets.mjs` para empacotar `babylon.ktx2Decoder.js` (IIFE via `esbuild`, expondo `globalThis.KTX2DECODER`) e copiar os 9 binários de `wasm/` para `apps/web/public/assets/ktx2/`.
   - Configurar `ensureSelfHostedKtx2()` em `babylon-stage.util.ts` apontando `KhronosTextureContainer2.URLConfig` exclusivamente para `/assets/ktx2/...` e invocá-lo junto de `ensureSelfHostedDraco()` em `world-nature-kit.view.ts` e `character-kit.assets.ts`.
4. **Próximas etapas (fora deste PR):**
   - Conversão real das camadas de terreno e texturas de `.glb` para `.ktx2` (`UASTC`/`ETC1S`) com fallback `.webp`.
   - Avaliação de _compute culling_ WebGPU e cliente desktop instalável (ex.: Electron) apenas após maturar a versão Web.

## Alternativas consideradas

1. **Ir direto para cliente instalável desktop (Electron):** adiado por decisão de produto; o caminho mais barato agora é mover mais carga para a GPU e reduzir o que fica preso na RAM JS da aba antes de assumir instalador/auto-update.
2. **Manter `ForceGLSL` global no WebGPU:** causou tela preta na Arc B580 e impedia o uso de shaders WGSL nativos nos modelos glTF/PBR.
3. **Carregar decoders `.ktx2` via `cdn.babylonjs.com`:** rejeitado por violar a política CSP/`COOP`/`COEP` e o princípio de auto-hospedagem.

## Consequências

- **Positivas:** preserva 100% da arquitetura atual; elimina duplicação de factory/pastas WebGPU sobre `origin/main`; reduz picos de heap JS e `ImageBitmap`s na aba; deixa o pipeline pronto para ativos `.ktx2` sem nenhuma mudança de CSP ou código de loader.
- **Negativas:** plugins de material precisam manter paridade GLSL/WGSL; `sync-draco-assets.mjs` adiciona ~685 KB de artefatos locais ignorados pelo Git em `apps/web/public/assets/ktx2/`.
- **Riscos:** variações de performance/warnings no driver Dawn/D3D11 entre navegadores e GPUs; regressão caso `clearCachedData()` seja chamado antes de alguma leitura CPU (mitigado pela ordem explícita após `prepareSceneryFootprints`).

## Validação

- `scripts/quality-gate-assets.spec.mjs` (Suite 18) garante que `sync-draco-assets.mjs` sincroniza Draco, Havok, `babylon-webgpu` e `ktx2`, e que não há referências a `cdn.babylonjs.com` ou `preview.babylonjs.com` em `apps/web/src/`.
- Specs unitários dos 5 plugins WGSL, `world-engine-backend.spec.ts`, `world-terrain-texture-array.spec.ts` (máximo 1 bitmap aberto por vez) e `world-scenery-footprint.view.spec.ts`.
- Conferência visual real em Chromium (Arc B580) em `1440×900` e `375×812`, comparando `?motor=webgpu` × `?motor=webgl2` com métricas registradas em [`docs/29-plano-desempenho-do-mundo-3d.md`](../29-plano-desempenho-do-mundo-3d.md).
