---
name: blender-core
description: Foundation for any Blender 5.2+ task an agent drives - running bpy via MCP (live) or headless CLI, context overrides, locale-safe node lookup, enum discovery, 5.x API changes, verification. Use first for any Blender, bpy, .blend or 3D-asset request; routes to the specialized blender-* skills.
license: MIT
compatibility: Blender 5.2 LTS or newer, verified on 5.3. Optional blender-mcp server for live sessions.
metadata:
  author: blender-agent-skills
  version: "1.2.0"
---

# Blender Core (5.2 LTS+, 5.3)

## No Covenant (leia primeiro)

Copiado de [EL4CTEO/blender-skills](https://github.com/EL4CTEO/blender-skills) (MIT, commit `9e2c3aa`, licença em `LICENSE`). O texto em inglês abaixo é o original testado; a seção em pt-BR adapta ao Covenant e vence em caso de conflito.

- Leia antes `CLAUDE.md`, `AGENTS.md` e a skill `arte-direcao-atlas` (identidade Atlas, paleta ATLAS-82, anti-IP).
- Não mexa em `art-source/`, `assets/krita-imagens/` nem `apps/web/public/assets/` sem pedido explícito. Nunca troque ou simplifique modelo, material ou animação existente sem aprovação (Regra Zero de UI).
- Todo asset novo passa por `arte-portao-de-qualidade` e `npm run assets:gate` (prefixos `chr_`, `env_`, `itm_`, `crt_`…, licença no `asset-manifest.json`).
- **Versão:** estas skills pedem Blender 5.2 LTS ou mais novo. Os scripts próprios do repo (`scripts/blender/*.py`) rodam em Blender 4.2+ e, na nuvem, em `bpy` instalado por `pip` (ver `docs/28`). Confira a versão com `scripts/env_report.py` antes de usar os scripts destas skills; se for menor que 5.2, use só as regras, não os scripts.
- **Onde ficam:** `<skills_dir>` aqui é `.agents/skills` (espelhos em `.claude/skills` e `.gemini/skills`).
- **Ao vivo:** o MCP `blender` já está em `.mcp.json` (`uvx mcp-for-blender`, ferramentas `execute_blender_code`, `get_scene_info`, `look`). Ele só funciona com o Blender aberto no PC do responsável, com o add-on "MCP for Blender" ativo e o servidor iniciado (aba `N` → MCP for Blender → Start MCP Server). Sem isso, use o modo headless.
- **Instaladas neste repo:** `blender-core`, `blender-asset-qa`, `blender-stylized-npr`, `blender-character-rigging`, `blender-animation`, `blender-game-optimization`, `blender-export-pipelines`. As outras `blender-*` citadas no texto original (materiais PBR, baking, retopologia, cena, render…) **não** estão instaladas: siga as regras gerais desta skill.
- **Kit de personagem do Covenant:** use os scripts próprios `scripts/blender/character_kit_*.py` para o `chr_kit` (corpo por slot, rig de 64 ossos, LODs `world` ≈ 1.800 e `studio` ≈ 4.500 triângulos, Draco + WebP até 1.024 px). Estas skills complementam, não substituem.
- **Qualidade Python (`P0-CI` / SonarLint / Ruff):** ao escrever ou editar qualquer `.py` em `scripts/blender/` ou nas skills, respeite complexidade cognitiva `<= 15`, parâmetros `<= 13`, constantes para strings repetidas `>= 3` vezes, `math.isclose(...)` para floats (`python:S1244`), literais `{...}` em vez de `dict(...)`, `.startswith((...))`, zero parâmetros/variáveis locais sem uso, nomes em `snake_case`, exceções específicas (sem `except Exception:`), zero `# noqa` desnecessário, além de sincronizar `.agents/`, `.claude/` e `.gemini/` mantendo Markdownlint limpo.

## Route to the specialized skill

| Task | Skill |
| --- | --- |
| Body rigging, Rigify, weight painting | `blender-character-rigging` |
| Keyframes, actions, NLA, mocap retarget, loops, root motion | `blender-animation` |
| Poly budgets, LODs, draw calls, cleanup | `blender-game-optimization` |
| Export to the web (Babylon.js, `.glb`) | `blender-export-pipelines` |
| Toon/cel shading, outlines | `blender-stylized-npr` |
| Checking a mesh/asset before delivery (always) | `blender-asset-qa` |
| Visual identity, palette, art gate (Covenant) | `arte-direcao-atlas`, `arte-portao-de-qualidade` |

## Execute

**Live (blender-mcp `execute_blender_code`)**: work in small steps and print only what you need. To call a skill script, import it:

```python
import sys, importlib; sys.path.insert(0, r"<skills_dir>/blender-asset-qa/scripts")
import qa_check; importlib.reload(qa_check); print(qa_check.run(objects=["Chair"]))
```

Each MCP call runs in a **fresh namespace**: re-`import` in every call. That's cheap because modules stay cached in `sys.modules`. `reload` only after editing a script.
**Headless (any agent with a shell)**: this prints only the script's JSON (`@@JSON@@` lines):

```bash
python <skills_dir>/blender-core/scripts/run_in_blender.py --blend in.blend <script.py> -- --objects Chair --save out.blend
python <skills_dir>/blender-core/scripts/run_in_blender.py --expr "import bpy; print(len(bpy.data.objects))"
```

**Windows + Git Bash**: call `run_in_blender.py` normally, with no `MSYS_NO_PATHCONV=1` prefix and no `cygpath`: it undoes Git Bash's path rewriting itself (`//out.png` → `/out.png`), so `~/.claude/skills/...` paths and `//` blend-relative paths both work. Calling `blender` directly from Git Bash is not covered: write `//out.png` as `//./out.png` there, or go through `run_in_blender.py`.
**WSL2 + Windows Blender**: `python3`; auto-finds `blender.exe` under Windows `Program Files`, `Steam`, and `%LOCALAPPDATA%` on `/mnt/<drive>`. `BLENDER_EXE` remains an override (`/mnt/c/...` or `C:\...`). WSL paths passed to Windows `blender.exe` are converted with `wslpath`; no user wrapper is needed.
Raw form: `blender -b in.blend --factory-startup --python-exit-code 1 -P x.py -- args`. Every script here exposes `run(**kw) -> dict` and the same flags after `--`.
**First call in a session**: `scripts/env_report.py`, which returns the version, engines, GPU, add-ons, units, color management and scene counts.

## Rules

- **Data API over operators**: use `bpy.data`, `bmesh`, `mesh.attributes`, and `foreach_get/set` with numpy. Operators depend on context and selection, and many need a 3D View, which background mode doesn't have.
- If an operator is unavoidable: `with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob], selected_editable_objects=[ob]): bpy.ops...`. Check that the result is `{'FINISHED'}`.
- **Edit mode isolation**: `ob.data` isn't updated while in Edit Mode. Use `bmesh.from_edit_mesh` + `bmesh.update_edit_mesh`, or switch to OBJECT mode before reading.
- **Nodes**: find them by `type` (`n.type == "BSDF_PRINCIPLED"`), never by `name`, because names are localized. Sockets by English name or `identifier` are fine.
- **Enums**: read the valid values with `[i.identifier for i in T.bl_rna.properties[p].enum_items]`. Dynamic enums (`render.engine`, `view_transform`, `look`) under-report, so assign them inside `try/except TypeError` (the message lists the valid values).
- **Engines**: `BLENDER_EEVEE`, `CYCLES`, `BLENDER_WORKBENCH`. Cycles device: `scene.cycles.device = "GPU"` + preferences `compute_device_type`.
- **Evaluated data**: use `ob.evaluated_get(depsgraph)`, then `.to_mesh()`, then always `.to_mesh_clear()`. Call `view_layer.update()` before reading `matrix_world` after a change.
- **Freed data**: applying or removing a modifier, or removing an object or ID, frees it. Collect names first (`[m.name for m in ob.modifiers]`) and never touch the old Python reference afterward, because it returns garbage or crashes.
- **Never trust default names** ("Cube.001"). Keep object references, rename explicitly, and look objects up via `bpy.data.objects[name]`.
- **Scale**: 1 unit = 1 m. Apply rotation/scale (`transform_apply`) before bevels, modifiers with distances, rigging, physics, baking and export.
- **Paths**: `bpy.path.abspath("//textures/x.png")` resolves relative to the .blend. Save explicitly; use `save_as_mainfile(filepath=..., copy=True)` for backups.
- **Live sessions are the user's work**: never `read_factory_settings`, never delete data you didn't create, and save a backup copy before destructive batch edits.
- **GPU module in background**: call `gpu.init()` first (5.2+). `bgl` no longer exists.
- **Big meshes**: no per-vertex `bpy.ops`. Use numpy `foreach_get` (see references/bpy-patterns.md).

## 5.x API changes that break old tutorials/LLM memory

`action.fcurves` → channelbags · `scene.node_tree` → `scene.compositing_node_group` · `material.use_nodes` is deprecated (new materials already have nodes) · `mod["Socket_2"]` → `mod.properties.inputs.Socket_2.value` (5.2) · `BLENDER_EEVEE_NEXT` → `BLENDER_EEVEE` · Boolean `FAST` → `FLOAT` · bone layers → bone collections · `bl_info` add-ons → extensions (`blender_manifest.toml`) · `bpy.props` values are no longer dict-accessible (`scene["cycles"]`) · 5.3: compositor effects stack, glTF WebP options → compressed-image options, VSE `EXPAND` → `RIPPLE`. Full table: [references/api-changes-5x.md](references/api-changes-5x.md).

## Verify (required before saying "done")

1. Numbers, not adjectives: report tris, objects, materials, dimensions (`ob.dimensions`) and the output files written.
2. Geometry changed → run `blender-asset-qa` `qa_check.py` (z-fighting, detached parts, non-manifold, flipped normals, scale).
3. Look at it: MCP `look` (`mode="angles"`, shading `material`/`wireframe`). Headless: `blender-asset-qa/scripts/review_shots.py` renders contact sheets.
4. Re-read your own output: confirm that exported files exist and that their size is non-zero.

## References

- [references/api-changes-5x.md](references/api-changes-5x.md): 4.x→5.3 migration table. Load it when code fails with AttributeError/KeyError.
- [references/bpy-patterns.md](references/bpy-patterns.md): verified snippets for bmesh, attributes, numpy, temp_override, depsgraph, drivers, append/link, handlers and timers.
