# GEMINI.md

**[AGENTS.md](AGENTS.md) é o livro de regras vinculante deste repositório (`P0-CI`, SOLID, zero duplicação, entrega contínua automática e sincronia documental).** Consulte também [CLAUDE.md](CLAUDE.md) e [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Textos voltados ao usuário e documentação seguem em português do Brasil (`pt-BR`).

## Entrega Contínua Automática (Commit + Push / PR)

- Ao concluir qualquer tarefa que modifique arquivos versionados neste repositório, valide os portões `P0-CI` (`npm run verify:push` e `npm run audit:sonar` quando configurado), sincronize `README.md` e `docs/` e **finalize automaticamente com `git commit` + `git push`** (ou abertura/atualização de Pull Request em branch de feature) seguindo [`.agents/rules/entrega-push-automatico.md`](.agents/rules/entrega-push-automatico.md) e a skill [`covenant-entrega-continua`](.agents/skills/covenant-entrega-continua/SKILL.md). Proibido `--no-verify` e `--force` em `main`; ao fim, rode `npm run audit:ci` e reporte o commit e o status do CI/deploy.

## Padrão 3D & Blender do Covenant (Babylon.js 9 + Havok WASM)

- **Identidade & Estilo Visual:** siga [`.agents/rules/arte-identidade-visual.md`](.agents/rules/arte-identidade-visual.md) e as skills `arte-*`. Para o jogo (*Atlas Vivo Estilizado*), adote proporção realista estilizada ou kit modular `chr_kit_*` via [`scripts/blender/character_kit_build.py`](scripts/blender/character_kit_build.py), câmera/luz de referência em [`scripts/blender/atlas_studio_addon.py`](scripts/blender/atlas_studio_addon.py), contorno `#16121c` e paleta oficial **`ATLAS-82`** ([`scripts/blender/atlas-palette.json`](scripts/blender/atlas-palette.json) — proibido `#000000` e `#ffffff` puros). **Regra Zero de UI:** nunca substitua ou simplifique modelos, cenas ou visuais existentes sem aprovação explícita.
- **Pivô & Orientação:** posicione a origem de *props* na base central (`Z = 0`) e a de personagens na origem do mundo entre os pés (`Z = 0`), olhando para **`-Y`** no Blender (conversão automática para Y-up no exportador glTF).
- **Apply Transforms Obrigatório:** aplique escala (`1, 1, 1`) e rotação (`0, 0, 0`) com `transform_apply` antes de bevels, modificadores baseados em distância, rigging, baking e exportação.
- **Saída `.glb` Otimizada para Babylon.js:**
  - Antes de exportar, execute `blender-asset-qa` (`qa_check.py`) + inspeção visual (`look` / `review_shots.py`) e respeite os orçamentos de `blender-game-optimization` (e `character_kit_lod.py` para o kit: `world` ≈ 1.800 tris / `studio` ≈ 4.500 tris, 64 ossos sem `root`).
  - Exporte em **`.glb` (glTF 2.0)** com compressão **Draco** (único decodificador configurado no Babylon do projeto; `meshopt` não carrega), texturas **WebP** (`<= 1024 px`; `512 px` no LOD `world`) e `gltfpack` quando aplicável.
  - Fontes `.blend` e `art-source/` ficam fora do Git (`.gitignore`). Assets exportados para `apps/web/public/assets/game/` devem ser registrados no manifesto e validados por `npm run assets:gate` e `npm run audit:boundaries`.
- **Skills & MCP Blender:** use o servidor MCP `blender` (`uvx mcp-for-blender`) com o add-on ativo no Blender 5.3 ou execute scripts headless via `blender-core/scripts/run_in_blender.py`, roteando entre `blender-core`, `blender-stylized-npr`, `blender-character-rigging`, `blender-animation`, `blender-game-optimization`, `blender-export-pipelines` e `blender-asset-qa`.
