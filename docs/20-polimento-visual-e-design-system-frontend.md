# 20 — Polimento Visual e Design System Front-end — Covenant Engine

> **Identidade Visual ("Atlas Vivo Estilizado"):** O **Covenant Engine** utiliza linguagem tátil inspirada em ferro escovado, latão envelhecido, pergaminho e pedra escura sobre tokens exclusivos **`--game-*`** em [`_tokens.scss`](../apps/web/src/styles/_tokens.scss) e classes base **`.cov-*`** em [`_primitives.scss`](../apps/web/src/styles/_primitives.scss).

---

## 1. Arquitetura de Tokens e Primitivos

| Arquivo | Escopo | Regras Duras |
| :--- | :--- | :--- |
| [`apps/web/src/styles/_tokens.scss`](../apps/web/src/styles/_tokens.scss) | Paleta semântica `--game-*` (superfícies, tinta, bordas chanfradas, acentos `#crimson` e `--game-sacred-gold`, paleta `stage-*` e HUD) | Zero hex/rgb literal avulso fora de `_tokens.scss`. |
| [`apps/web/src/styles/_primitives.scss`](../apps/web/src/styles/_primitives.scss) | Botões `.cov-btn*`, cartões `.cov-card`, chips `.cov-chip`, badges `.cov-badge` e diálogos `.cov-dialog*` | Chanfros táteis, estado `:active` e `prefers-reduced-motion`. |
| [`apps/web/src/styles/_backdrop.scss`](../apps/web/src/styles/_backdrop.scss) | Background oficial atual do site (cidadela, variantes WebP responsivas `covenant-cidadela-costeira-{portrait,1280,1920}.webp` (≈79/124/263 KiB; geradas por `npm run assets:backdrops` a partir do master em `art-source/backgrounds/`)), preservando os SVGs autorais `atlas-bosque-alvor.svg` e `atlas-cidade-central.svg` no diretório de backgrounds com vinheta mínima só no topo para legibilidade do HUD | Respeita perfil `LITE` e seleção do jogador (`ScenarioStore`). |
| [`scripts/blender/atlas-palette.json`](../scripts/blender/atlas-palette.json) | Paleta `ATLAS-82` usada por texturas/sprites/Blender e validada via `npm run assets:gate` | Sem preto puro (`#000000`) nem branco puro (`#FFFFFF`). |

---

## 2. Portão Automatizado de Qualidade UI (`npm run audit:ui`)

Todas as rotas do Covenant (`/`, `/inicio`, `/personagem` visitante e autenticado, `/devkit`, `/mundo` e `/combate`) são auditadas em Chromium/Edge nos viewports **Desktop (`1440×900`)** e **Mobile (`375×812`)** exigindo:

1. Zero erros de console JavaScript e zero falhas de rede inesperadas.
2. Contraste mínimo **WCAG AA** (`4.5:1` texto / `3:1` controles) e *backing* opaco legível sobre cenários/palcos 3D.
3. Zero corte ou sobreposição de texto (*text-fit*) e zero overflow horizontal (`scrollWidth <= clientWidth`).
