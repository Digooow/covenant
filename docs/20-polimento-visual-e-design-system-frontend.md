# 20 — Polimento Visual e Design System Front-end — Covenant Engine

> **Identidade Visual ("Obsidian Glass & Champagne Gold"):** O **Covenant Engine** combina vidro fosco translúcido (`#12161E` sobre canvas `#0B0D11` com `backdrop-filter: blur`), filetes de dourado champanhe (`#D4AF37`) e prata (`#9AA6B2`) em painéis 9-slice reais (`apps/web/public/assets/ui-kit/`), tipografia editorial/UI auto-hospedada (`Cinzel`, `Plus Jakarta Sans`, `JetBrains Mono` em `fonts/`), 36 ícones line-art (`icons/`) e emblemas (`brand/`), tudo sob tokens exclusivos **`--game-*`** em [`_tokens.scss`](../apps/web/src/styles/_tokens.scss) e classes base **`.cov-*`** em [`_primitives.scss`](../apps/web/src/styles/_primitives.scss).

---

## 1. Arquitetura de Tokens e Primitivos

| Arquivo | Escopo | Regras Duras |
| :--- | :--- | :--- |
| [`apps/web/src/styles/_tokens.scss`](../apps/web/src/styles/_tokens.scss) | Paleta semântica `--game-*` (superfícies glass, tokens cênicos `--game-studio-*` para `/personagem`, tinta `#ECEAE4`/`#CFD5DE`/`#F0D896`, bordas chanfradas douradas/prata, acentos `--game-crimson` e `--game-gold*`, variáveis de HUD e fontes) | Zero hex/rgb literal avulso fora de `_tokens.scss`. |
| [`apps/web/src/styles/_fonts.scss`](../apps/web/src/styles/_fonts.scss) | Registro `@font-face` auto-hospedado (`latin` + `latin-ext`) para `Cinzel`, `Plus Jakarta Sans` e `JetBrains Mono` em `apps/web/public/assets/fonts/` | Aderência estrita ao `_headers` CSP (`font-src 'self' data:`) sem CDNs externos. |
| [`apps/web/src/styles/_primitives.scss`](../apps/web/src/styles/_primitives.scss) | Painéis `.cov-glass-card` / `.cov-panel-secondary` / `.cov-panel-card`, botões `.cov-btn*` (âmbar-dourado primário, ghost, perigo), `.cov-chip` (`tab-active`/`tab-inactive`), `.cov-divider`, `.cov-dialog*` e `.cov-close-btn` em `border-image` 9-slice (`/assets/ui-kit/*.png`) | Chanfros arquiteturais nítidos, estado `:active` e `prefers-reduced-motion`. |
| [`apps/web/src/styles/_backdrop.scss`](../apps/web/src/styles/_backdrop.scss) | Os 6 cenários WebP responsivos (`covenant-{title,portal,character-creation,hud,account,cidadela-costeira}-{portrait,1280,1920}.webp` gerados por `npm run assets:backdrops` a partir de `art-source/backgrounds/`) | Modo padrão sincronizado por rota/modal (`Travar fundo e música por tela`); respeita perfil `LITE` e seleção manual em `ScenarioStore`. |
| [`scripts/blender/atlas-palette.json`](../scripts/blender/atlas-palette.json) | Paleta `ATLAS-82` usada por texturas/sprites/Blender e validada via `npm run assets:gate` | Sem preto puro (`#000000`) nem branco puro (`#FFFFFF`). |

---

## 2. Portão Automatizado de Qualidade UI (`npm run audit:ui`)

Todas as rotas do Covenant (`/`, `/inicio`, `/personagem` visitante e autenticado, `/devkit`, `/biblioteca`, `/mundo/explorar`, `/admin`, `/mundo` e `/combate` — `10` entradas rota/perfil em [`scripts/ui-quality-gate.mjs`](../scripts/ui-quality-gate.mjs)) são auditadas em Chromium/Edge nos viewports **Desktop (`1440×900`)** e **Mobile (`375×812`)** exigindo:

1. Zero erros de console JavaScript e zero falhas de rede inesperadas.
2. Contraste mínimo **WCAG AA** (`4.5:1` texto / `3:1` controles) e *backing* opaco legível sobre cenários/palcos 3D (com validação cênica dedicada para vidro `0.42` + `backdrop-filter` e `text-shadow` em `/personagem`).
3. Zero corte ou sobreposição de texto (*text-fit*) e zero overflow horizontal (`scrollWidth <= clientWidth`).

---

## 3. Evolução Visual Futura — Gaps Identificados nos Mockups de Referência (`MEL-25`)

> **Contexto (`2026-12-07`):** após a auditoria dos arquivos soltos na raiz (`MEL-22`), os 3 mockups gerados de referência do **Grupo B** foram preservados localmente fora do Git em `art-source/references/ui-mockups/` (com índice local em `art-source/references/ui-mockups/README.md`). Embora a interface atual já seja funcional e padronizada em `--game-*`, os mockups entregam acabamento visual, hierarquia espacial e integração com o cenário superiores, definindo o alvo da melhoria [`MEL-25`](00-fila-prioritaria-melhorias.md).

### 3.1. Inventário das Referências Preservadas

| Referência Local (`art-source/references/ui-mockups/`) | Origem Arquivada | Dimensões | Escopo Visual |
| :--- | :--- | :---: | :--- |
| `mockup-01-criacao-personagem.jpg` | `Gemini_Generated_Image_b3581ob3581ob358.jpg` | `2752×1536` | Estúdio de Criação de Personagem (`/personagem`) |
| `mockup-02-portal-conta-e-titulo.jpg` | `Gemini_Generated_Image_ph8dihph8dihph8d.jpg` | `2400×1792` | Portal Inicial (`/inicio`), Modal de Conta/2FA e Tela de Título (`/`) |
| `mockup-03-portal-web-e-hud-ingame.jpg` | `Gemini_Generated_Image_wkxxrzwkxxrzwkxx.jpg` | `2752×1536` | Portal Web (Crônicas/Desafios) e HUD In-Game (`/mundo/explorar`) |

### 3.2. Plano de Melhorias por Tela (UI Atual × Alvo dos Mockups)

1. **Tela de Título (`/`, [`TitleScreenComponent`](../apps/web/src/app/features/title-screen/title-screen.component.html) — `mockup-02`):**
   - Avaliar o uso ou destaque do brasão turquesa-dourado ([`crest-title-512.png`](../apps/web/public/assets/brand/crest-title-512.png)) no lugar ou em composição com o selo monocromático (`logo-seal.png`), aumentando luminosidade e identidade imediata da marca.
   - Refinar o cartão central `.cov-glass-panel` com gradiente translúcido sutil, borda dourada dupla de baixa opacidade e halo champanhe mais limpo no botão `Iniciar Aventura`, mantendo o cenário da Cidadela Costeira protagonista ao fundo.
2. **Portal Inicial (`/inicio`, [`HomeHubComponent`](../apps/web/src/app/features/home-hub/home-hub.component.html) — `mockup-02` e `mockup-03`):**
   - Tornar o card superior de boas-vindas mais enxuto verticalmente e alinhar os 3 módulos principais (`Personagem`, `Mundo Vivo`, `Arena & Guildas` / `Biblioteca`) em uma grade simétrica compacta com tipografia `Cinzel` e rodapé `Acessar ->` padronizado, reduzindo densidade textual.
   - Incorporar, na evolução editorial do portal e da `/biblioteca`, cards 16:9 com miniaturas ilustradas do mundo, moldura chanfrada fina e rótulo de categoria acima do título (`mockup-03`).
3. **Estúdio de Personagem 3D (`/personagem`, [`CharacterStudioPageComponent`](../apps/web/src/app/features/character-studio/character-studio-page.component.html) — `mockup-01`):**
   - Aprimorar iluminação quente dourada e sombras de contato do avatar sobre o pódio do Pavilhão da Forja no Babylon.js, harmonizando a leitura das colunas/vegetação em volta dos painéis laterais.
   - Aplicar filete luminoso superior e bordas duplas finas nos painéis laterais translúcidos, pílula segmentada mais limpa para `Aventureiro` / `Aventureira`, grade **2×2 de micro-cards** para *Vitais & Kit Inicial* (`HP`, `Fôlego`, `Mana`, `Carga`) na base do painel esquerdo e linhas de atributos com badge `10 PONTOS`, descrição em até 2 linhas, barra fina e controles `-` / `+` (`7 (+2)`) alinhados à direita.
   - **Trava de usabilidade:** manter a órbita direta no `<canvas>` sem reintroduzir botões `Girar` / `Pausar Giro` abaixo dos pés do personagem.
4. **Modal de Segurança da Conta & 2FA ([`SecuritySettingsDialogComponent`](../apps/web/src/app/shared/hud/security-settings-dialog.component.html) — `mockup-02`):**
   - Refinar o espaçamento vertical e a separação entre seções (`Authenticator App TOTP`, `Passkeys`, `Conta Google`, `Sessões e Contas ativas` e `Privacidade LGPD`), alinhando botões de ação em barra lateral uniforme à direita e destacando ações destrutivas na base sem poluição visual.
5. **HUD In-Game (`/mundo/explorar`, [`SandboxHudComponent`](../apps/web/src/app/shared/sandbox-hud/sandbox-hud.component.html) — `mockup-03`):**
   - **Vitais minimalistas (`HudVitalsComponent`):** evoluir para barras finas flutuantes com ícones coloridos (`icon-health.png`, `icon-mana.png`, `icon-stamina.png`) e micro-indicadores de status/efeitos no canto superior esquerdo sem caixa pesada de fundo.
   - **Bússola no mundo real:** integrar a bússola circular translúcida (`compass-ring.png` / `compass-needle.png`, hoje presente apenas nas prévias de `/mundo` e `/combate`) ao canto inferior esquerdo de `/mundo/explorar`, sincronizada com o heading da câmera.
   - **Hotbar translúcida (`HudHotbarComponent`):** suavizar os 10 slots (`1`–`0`) em vidro fosco uniforme centralizado na base com realce dourado sutil no slot selecionado.
   - **Inventário & Equipamento (`HudLedgerDialogComponent`):** evoluir o modal textual atual para um painel lateral translúcido à direita com silhueta/slots de equipamento no topo e grade `6×4` de mochila usando os ícones oficiais em `apps/web/public/assets/icons/` (preservando acesso por teclado `I`/`J`, `Esc` e `prefers-reduced-motion`).

### 3.3. Critérios Obrigatórios para Execução do `MEL-25`

- Preservar integralmente tokens `--game-*` em `_tokens.scss`, contratos `@covenant/shared` e acessibilidade WCAG 2.2 AA (`4.5:1` / `3:1`, foco visível, área de toque `>= 44×44 px` no mobile).
- Validar cada tela alterada com `npm run audit:ui`, `npm run test:unit:web`, `npm run test:e2e:web` e comparação visual Antes × Depois no navegador em `1440×900` e `375×812`.
