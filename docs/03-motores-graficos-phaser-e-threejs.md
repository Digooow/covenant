# 03 — Motores Gráficos: Babylon.js 9, Havok Physics WASM & Atlas Vivo Studio

> **Motor Oficial do Covenant Engine (`apps/web`):** Renderização 3D baseada em **Babylon.js 9 (`@babylonjs/core` + `@babylonjs/loaders`)** com **Havok Physics WASM (`@babylonjs/havok`)**, decodificação Draco auto-hospedada (`/assets/draco/`) e runtime físico auto-hospedado (`/assets/havok/HavokPhysics.wasm`) para conformidade estrita de CSP (`'self'`, `blob:`, `'wasm-unsafe-eval'`).

## 1. Arquitetura de Renderização e Portas DIP

Os componentes UI não instanciam motores diretamente: a camada de visualização consome contratos desacoplados em `apps/web/src/app/core/engine-ports/`:

- **`AvatarStagePort` (`avatar-stage.port.ts`):** interface agnóstica para montar, atualizar aparência, rotacionar e descartar palcos 3D de personagem sem acoplar o componente ao Babylon.js.
- **`babylon-stage.util.ts`:** inicialização padronizada de `Engine` (respeitando `devicePixelRatio` dos perfis `ULTRA`/`BALANCED`/`LITE`), `Scene`, `ArcRotateCamera`, iluminação PBR (`HemisphericLight` + `DirectionalLight`), resize reativo e descarte determinístico (`dispose()`).
- **`babylon-physics.util.ts`:** configuração de `DracoDecoder` apontando para `/assets/draco/` e inicialização lazy de `HavokPhysics({ locateFile })` apontando para `/assets/havok/HavokPhysics.wasm` sob `@defer`.
- **`stage-orbit.util.ts`, `canvas-pointer.util.ts` & `stage-animation.util.ts`:** controle de órbita por clique e arraste esquerdo no canvas e detecção de clique secundário com suporte opcional a múltiplos cliques (`requiredClicks`, janela `400 ms` e tolerância de *pointer lock*) via `bindCanvasSecondaryClick` (1 clique direito para resetar câmera e travar/destravar auto-giro no Estúdio `/personagem`; 2 cliques direitos para recentrar câmera em `/mundo/explorar`), transições de pose e animação *idle* procedural quando um arquivo `.glb` não traz trilhas esqueléticas.

---

## 2. Holograma 3D do Estúdio de Personagem (`/personagem`)

- **`CharacterHologramBabylonRenderer` & `character-hologram-kit.util.ts`:** montam o personagem modular `chr_kit_*` (LOD de perto em `/assets/game/models/kit/studio/`) a partir da aparência escolhida (corpo, pele, cabelo, cor do cabelo e traje), tocam as animações do rig compartilhado e garantem fallback 2D/SVG caso o navegador perca contexto WebGL2 (`webglcontextlost`) ou opere em modo `LITE`.

---

## 3. Pipeline Blender -> Runtime (`Atlas Vivo Studio` + `ATLAS-82`)

1. **Add-on Blender ([`atlas_studio_addon.py`](../scripts/blender/atlas_studio_addon.py)):** configura câmera ortográfica padrão (`35,264°`), rig de luz direcional consistente, contorno `#16121c`, quantização com [`atlas-palette.json`](../scripts/blender/atlas-palette.json) e exportação `.glb` com compressão Draco + renderização em 8 direções.
2. **Qualidade Automatizada ([`game-assets-gate.mjs`](../scripts/game-assets-gate.mjs)):** valida que todas as texturas e sprites declarados em [`asset-manifest.json`](../apps/web/public/assets/game/asset-manifest.json) respeitam a paleta `ATLAS-82` (sem `#000000` nem `#FFFFFF`), nomenclatura padronizada e licenças compatíveis (`CC0` / autoral).
3. **Acesso MCP ([`@covenant/mcp`](../apps/mcp/README.md)):** o servidor MCP expõe ferramentas de inspeção `.glb`, presets Havok/Babylon e scaffold de cena integradas diretamente ao `/devkit`.
