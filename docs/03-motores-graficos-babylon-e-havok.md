# 03 — Motores Gráficos: Babylon.js 9, Havok Physics WASM & Atlas Vivo Studio

> **Motor Oficial do Covenant Engine (`apps/web`):** Renderização 3D baseada em **Babylon.js 9 (`@babylonjs/core` + `@babylonjs/loaders`)** com **Havok Physics WASM (`@babylonjs/havok`)**, decodificação Draco auto-hospedada (`/assets/draco/`) e runtime físico auto-hospedado (`/assets/havok/HavokPhysics.wasm`) para conformidade estrita de CSP (`'self'`, `blob:`, `'wasm-unsafe-eval'`).

## 1. Arquitetura de Renderização e Portas DIP

Os componentes UI não instanciam motores diretamente: a camada de visualização consome contratos desacoplados em `apps/web/src/app/core/engine-ports/`:

- **`AvatarStagePort` (`avatar-stage.port.ts`):** interface agnóstica para montar, atualizar aparência, rotacionar e descartar palcos 3D de personagem sem acoplar o componente ao Babylon.js.
- **`world-sandbox.port.ts` & `world-perf.port.ts`:** contratos agnósticos da cena do mundo (`/mundo/explorar`) e da telemetria/sonda de desempenho em tempo real (`PerfHUD`).
- **`character-kit/` (`character-avatar.assembler.ts`, `character-kit.assets.ts`, `character-kit.rig.ts`):** montador compartilhado do personagem humano modular `chr_kit_*` (corpo, pele, cabelo e trajes) e modelos de herói com rig compatível e *LOD* por distância.
- **`babylon-stage.util.ts`:** inicialização padronizada de `Engine` (respeitando `devicePixelRatio` dos perfis `ULTRA`/`BALANCED`/`LITE`), `Scene`, `FreeCamera` (órbita própria em `stage-orbit.util.ts`), iluminação PBR (`HemisphericLight` + `DirectionalLight` + `PointLight` de contorno), configuração de `DracoDecoder` apontando para `/assets/draco/` (`ensureSelfHostedDraco`), resize reativo e descarte determinístico (`dispose()`).
- **`babylon-physics.util.ts`:** inicialização lazy de `HavokPhysics({ locateFile })` apontando para `/assets/havok/HavokPhysics.wasm` sob `@defer`.
- **`stage-orbit.util.ts` & `canvas-pointer.util.ts`:** controle de órbita por clique e arraste esquerdo no canvas e detecção de clique secundário com suporte opcional a múltiplos cliques (`requiredClicks`, janela `400 ms` e tolerância de *pointer lock*) via `bindCanvasSecondaryClick` (1 clique direito para resetar câmera e travar/destravar auto-giro no Estúdio `/personagem`; 2 cliques direitos para recentrar câmera em `/mundo/explorar`).

---

## 2. Holograma 3D do Estúdio de Personagem (`/personagem`)

- **`character-hologram-babylon.renderer.ts` (`mountCharacterHologramScene`) & `character-hologram-kit.util.ts`:** montam o personagem modular `chr_kit_*` (LOD de perto em `/assets/game/models/kit/studio/`) a partir da aparência escolhida (corpo, pele, cabelo, cor do cabelo e traje), tocam as animações do rig compartilhado e garantem fallback 2D/SVG caso o navegador perca contexto WebGL2 (`webglcontextlost`) ou opere em modo `LITE`.

---

## 3. Pipeline Blender -> Runtime (`Atlas Vivo Studio` + `ATLAS-82`)

1. **Add-on Blender ([`atlas_studio_addon.py`](../scripts/blender/atlas_studio_addon.py)):** configura câmera ortográfica padrão (`35,264°`), rig de luz direcional consistente, contorno `#16121c`, quantização com [`atlas-palette.json`](../scripts/blender/atlas-palette.json) e exportação `.glb` com compressão Draco + renderização em 8 direções.
2. **Qualidade Automatizada ([`game-assets-gate.mjs`](../scripts/game-assets-gate.mjs)):** valida que todas as texturas e sprites declarados em [`asset-manifest.json`](../apps/web/public/assets/game/asset-manifest.json) respeitam a paleta `ATLAS-82` (sem `#000000` nem `#FFFFFF`), nomenclatura padronizada e licenças compatíveis (`CC0` / autoral).
3. **Acesso MCP ([`@covenant/mcp`](../apps/mcp/README.md)):** o servidor MCP expõe ferramentas de inspeção `.glb`, presets Havok/Babylon e scaffold de cena integradas diretamente ao `/devkit`.

## 4. Terreno do Mundo (`/mundo/explorar`)

1. **Estado atual (`MEL-26` + `MEL-27` ativos):** 13 camadas de cor em `RawTexture2DArray` (`1024 px` no `ultra`; `512 px` em `balanced`/`lite`), misturadas pelos Top-4 pesos por pixel (pesos das camadas por vértice) no [`TerrainSplatPlugin`](../apps/web/src/app/features/world-sandbox/services/world-terrain-splat.material.ts) (`MaterialPluginBase` sobre `StandardMaterial`, GLSL) e horizonte em anéis de LOD ([`world-far-terrain.ts`](../apps/web/src/app/features/world-sandbox/services/world-far-terrain.ts)). O terreno não projeta sombra e conta com geração paralela em pool de até 4 Web Workers ([`world-gen.pool.ts`](../apps/web/src/app/features/world-sandbox/services/world-gen.pool.ts) com `Transferable` zero-copy), colisores Havok `PhysicsShapeHeightField` `39×39` sob demanda, batching regional de cenário com LOD distante (`-balanced.glb` no `ultra`, `-lite.glb` nos demais) ([`world-scenery-batcher.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-scenery-batcher.view.ts)), `WorldFpsWatchdog` adaptativo e sonda [`world-perf-probe.ts`](../apps/web/src/app/features/world-sandbox/services/world-perf-probe.ts) (`PerfHUD`).
2. **Evolução (skill [`terreno-3d-pbr`](../.agents/skills/terreno-3d-pbr/SKILL.md)):** manual de terreno com relevo adaptado ao Babylon.js: cavidade pré-calculada na cor, empacotamento em 2 texturas por camada (cor e normal/altura/rugosidade), hex-tiling com `textureGrad`, mistura por altura, deslocamento de vértice só num anel perto do jogador no tier `ultra`, e fluxo para gerar camadas novas (scans CC0 ou geração sem emenda) com custo e licença. Toda mudança responde "por que" e "quanto custa na GPU" e respeita a direção de arte (sem textura fotográfica crua) e a Regra Zero de UI.
3. **Ferramentas planejadas de criação e construção (`MEL-34` e `MEL-35`):**
   - **Voo & Navegação Livre do Criador (`MEL-34`):** alternância restrita a `ADMIN`/`dev:web` sobre `/mundo/explorar` para andar e voar rapidamente em 3D (*noclip* opcional, subida/descida, multiplicador de velocidade e teleporte por coordenadas `(x, z)` / hexágono `(q, r)` / bioma) mantendo o streaming de chunks e horizonte ativo.
   - **Manipulador Unificado de Cenários, Plantio & Cidades (`MEL-35`):** pré-visualização *ghost* 3D, mover/rotacionar/remover com snap hexagonal `(q, r)` ou livre, recálculo de colisores Havok e `InstancedMesh`/`ThinInstances` sobre um núcleo compartilhado para o **Modo Criador (`ADMIN`)** compor cenários oficiais e o **Modo Jogador (`PLAYER`)** plantar, construir estruturas e erguer vilas e cidades.
4. **Vento e colisão (`MEL-57` e `MEL-58`):** o movimento da vegetação vem de um vento global ([vento](design-de-jogo/vento.md)) e da passagem de personagens e criaturas ([colisão e física](design-de-jogo/colisao-e-fisica.md)), não de balanços próprios em cada shader. O Havok fica no cliente (herói, terreno, sólidos por camada); o servidor confere obstáculos com geometria simples a partir dos mesmos dados do `@covenant/shared`.

## 5. Céu Real do Mundo (`MEL-62`)

O céu de `/mundo/explorar` segue o céu de verdade ([GDD](design-de-jogo/ceu-e-clima-real.md)). [`world-sky.controller.ts`](../apps/web/src/app/features/world-sandbox/services/world-sky.controller.ts) roda a cada quadro: converte a posição da câmera em latitude e longitude (`earthCoordinatesAt`), calcula sol, lua e tempo sideral (`skySnapshotAt`) a cada 1 s e atualiza:

- **Domo** ([`world-sky-dome.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-sky-dome.view.ts)): dispersão atmosférica de Rayleigh e Mie com 12/8/6 passos (`ultra`/`balanced`/`lite`), disco do sol, luar no céu e nuvens baixas e cirros pela cobertura real, andando com o vento real.
- **Estrelas** ([`world-sky-stars.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-sky-stars.view.ts)): 5.044 pontos aditivos que giram pela matriz equatorial → local; cor pela B−V e brilho pela magnitude.
- **Lua** ([`world-sky-moon.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-sky-moon.view.ts)): esfera iluminada pela direção real do sol (a fase sai da geometria), disco de 0,9°.
- **Luz** ([`world-sky-light.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-sky-light.model.ts)): direcional e hemisférica pelo sol (ou pela lua à noite) e pelas nuvens; os shaders próprios (grama, copas, floresta do horizonte) recebem `skyTint` e `sunDirection` a cada 0,5 s, e o mapa de sombras redesenha quando o sol gira mais de 0,25°.
- **Clima** ([`world-weather.client.ts`](../apps/web/src/app/features/world-sandbox/services/world-weather.client.ts) + [`world-sky-weather.state.ts`](../apps/web/src/app/features/world-sandbox/services/world-sky-weather.state.ts)): pede `GET /api/v1/world/weather` a cada 5 min ou ao trocar de célula, mistura as 9 amostras e faz a transição em ~20 s; o vento real substitui o procedural na grama (`setRealWind`).
- **Efeitos do clima** ([`world-sky-effects.ts`](../apps/web/src/app/features/world-sandbox/services/world-sky-effects.ts)): chuva e neve em quads animados só no shader numa caixa presa à câmera ([`world-precipitation.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-precipitation.view.ts), 16.000/9.000/4.000 gotas por tier, quantidade pela chuva em mm/h e neve em cm/h, inclinadas pelo vento real), neblina exponencial só com visibilidade real abaixo de 10 km, clarão de relâmpago nas nuvens e na luz ambiente, e funis de tornado na posição mapeada dos alertas oficiais ([`world-tornado.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-tornado.view.ts), só visuais).
- **Conferência:** `?ceuHora=2026-12-21T23:00:00Z` fixa o instante e `?clima=rain` força uma condição ([`world-sky-debug.ts`](../apps/web/src/app/features/world-sandbox/services/world-sky-debug.ts)).
