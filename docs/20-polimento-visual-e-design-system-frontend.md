# 20 — Polimento Visual e Design System Front-end — Covenant Engine

> **Identidade Visual ("Obsidian Glass & Champagne Gold"):** O **Covenant Engine** combina vidro fosco translúcido (`#12161E` sobre canvas `#0B0D11` com `backdrop-filter: blur`), filetes de dourado champanhe (`#D4AF37`) e prata (`#9AA6B2`) em painéis 9-slice reais (`apps/web/public/assets/ui-kit/`), tipografia editorial/UI auto-hospedada (`Cinzel`, `Plus Jakarta Sans`, `JetBrains Mono` em `fonts/`), 36 ícones line-art (`icons/`) e emblemas (`brand/`), tudo sob tokens exclusivos **`--game-*`** em [`_tokens.scss`](../apps/web/src/styles/_tokens.scss) e classes base **`.cov-*`** em [`_primitives.scss`](../apps/web/src/styles/_primitives.scss).

---

## 1. Arquitetura de Tokens e Primitivos

| Arquivo | Escopo | Regras Duras |
| :--- | :--- | :--- |
| [`apps/web/src/styles/_tokens.scss`](../apps/web/src/styles/_tokens.scss) | Paleta semântica `--game-*` (superfícies glass, tokens cênicos `--game-studio-*` para `/personagem`, tinta `#ECEAE4`/`#CFD5DE`/`#F0D896`, bordas chanfradas douradas/prata, acentos `--game-crimson` e `--game-gold*`, variáveis de HUD e fontes) | Zero hex/rgb literal avulso fora de `_tokens.scss`. |
| [`apps/web/src/styles/_fonts.scss`](../apps/web/src/styles/_fonts.scss) | Registro `@font-face` auto-hospedado (`latin` + `latin-ext`) para `Cinzel`, `Plus Jakarta Sans` e `JetBrains Mono` em `apps/web/public/assets/fonts/` | Aderência estrita ao `_headers` CSP (`font-src 'self' data:`) sem CDNs externos. |
| [`apps/web/src/styles/_primitives.scss`](../apps/web/src/styles/_primitives.scss) | Painéis `.cov-glass-card` / `.cov-panel-secondary` / `.cov-panel-card`, botões `.cov-btn*` (âmbar-dourado primário, ghost, perigo), `.cov-chip` (`tab-active`/`tab-inactive`), `.cov-divider`, `.cov-dialog*` e `.cov-close-btn` em `border-image` 9-slice (`/assets/ui-kit/*.png`) | Chanfros arquiteturais nítidos, estado `:active` e `prefers-reduced-motion`. |
| [`apps/web/src/styles/_backdrop.scss`](../apps/web/src/styles/_backdrop.scss) | Cenários contextuais em variantes WebP responsivas (`covenant-{title,portal,character-creation,hud,account,cidadela-costeira}-{portrait,1280,1920}.webp` geradas por `npm run assets:backdrops` a partir de `art-source/backgrounds/`), preservando os SVGs `atlas-bosque-alvor.svg` e `atlas-cidade-central.svg` | Modo padrão `contextual` por rota/modal; respeita perfil `LITE` e seleção em `ScenarioStore`. |
| [`scripts/blender/atlas-palette.json`](../scripts/blender/atlas-palette.json) | Paleta `ATLAS-82` usada por texturas/sprites/Blender e validada via `npm run assets:gate` | Sem preto puro (`#000000`) nem branco puro (`#FFFFFF`). |

---

## 2. Portão Automatizado de Qualidade UI (`npm run audit:ui`)

Todas as rotas do Covenant (`/`, `/inicio`, `/personagem` visitante e autenticado, `/devkit`, `/mundo` e `/combate`) são auditadas em Chromium/Edge nos viewports **Desktop (`1440×900`)** e **Mobile (`375×812`)** exigindo:

1. Zero erros de console JavaScript e zero falhas de rede inesperadas.
2. Contraste mínimo **WCAG AA** (`4.5:1` texto / `3:1` controles) e *backing* opaco legível sobre cenários/palcos 3D (com validação cênica dedicada para vidro `0.42` + `backdrop-filter` e `text-shadow` em `/personagem`).
3. Zero corte ou sobreposição de texto (*text-fit*) e zero overflow horizontal (`scrollWidth <= clientWidth`).
