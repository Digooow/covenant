# 02 — Front-end Angular, HUD de Jogo e Gerenciamento de Estado

> **Arquitetura Atual (`covenant-web`):** Angular 22 **Standalone + Signals + Zoneless** (`provideZonelessChangeDetection()`), sessão BFF opaca no Redis + cookies `HttpOnly`, tokens visuais exclusivos **`--game-*`** (vidro fosco Obsidian & Dourado Champanhe `#D4AF37`, UI kit 9-slice em `apps/web/public/assets/ui-kit/`, 36 ícones em `icons/`, selos em `brand/` e fontes `.woff2` OFL auto-hospedadas `Cinzel`, `Plus Jakarta Sans` e `JetBrains Mono`), primitivos **`.cov-*`** e renderização 3D em **Babylon.js 9 + Havok Physics WASM**.

## 1. Papel do Angular na Plataforma

Enquanto o **Babylon.js 9 + Havok WASM** renderiza os avatares e cenas 3D em `<canvas>`, o **Angular** atua como o **Shell e HUD** de toda a aplicação:

- **Zoneless + Signals:** evita ciclos globais de *change detection* durante loops de renderização a `60–120 FPS`, atualizando apenas os elementos vinculados a `signal()` / `computed()`.
- **Lazy Loading por Feature:** `/personagem`, `/devkit`, `/mundo` e `/combate` são carregados sob demanda com `@defer` e `loadComponent`, mantendo o bundle inicial abaixo do orçamento do CI.

---

## 2. Mapa de Rotas e Proteção de Acesso

```mermaid
flowchart TD
  Root["/ (Tela Inicial — sem topbar)"] -->|"Iniciar"| HubRoute["/inicio (Home Hub — Covenant)"]
  HubRoute -->|"Módulo Estúdio"| CharacterRoute["/personagem (Palco 3D Fullscreen sem topbar/rodapé · Prévia / Salvar)"]
  HubRoute -->|"Entrar / Registrar"| LoginModal["Dialog /auth/login & /auth/register"]

  LoginModal -->|"Sessão BFF Válida"| AuthRoutes["Módulos Protegidos (authGuard)"]
  AuthRoutes --> DevkitRoute["/devkit (Assistente Devkit IA + RAG + HITL)"]
  AuthRoutes --> BooksRoute["/biblioteca (Livros dos Jogadores: estante, leitura, escrita e assinatura)"]
  AuthRoutes --> ExploreRoute["/mundo/explorar (Mundo 3D compartilhado + personagem modular + Havok + Sandbox HUD)"]
  AuthRoutes --> AdminRoute["/admin (Ops Console ADMIN + 2FA via adminGuard)"]
  AuthRoutes --> WorldRoute["/mundo (Explorável 3D — Em Construção)"]
  AuthRoutes --> CombatRoute["/combate (Combate Tático — Em Construção)"]

  CharacterRoute -.->|"Salvar / Alocar sem Sessão"| LockedPrompt["Dialog: Acesso de Conta Necessário"]
  LockedPrompt -->|"Autenticar"| LoginModal
```

### Guards e Diretivas Compartilhadas

- **`authGuard` (`apps/web/src/app/core/guards/auth.guard.ts`) + `adminGuard` (`apps/web/src/app/core/guards/admin.guard.ts`) + `AUTH_ACCESS_POLICY`:** protege `/devkit`, `/biblioteca`, `/mundo`, `/mundo/explorar` e `/combate` em produção (`environment.ts`: `unlockGameFeaturesWithoutLogin: false`), enquanto `adminGuard` restringe `/admin` estritamente a contas `role === 'ADMIN'` (redirecionando não-admins para `/inicio`). Em desenvolvimento local (`npm run dev:web`), as rotas de gameplay ficam liberadas sem travas de login.
- **`RequiresAccountDirective` (`[covRequiresAccount]` em `apps/web/src/app/shared/directives/requires-account.directive.ts`):** mantém focabilidade via `aria-disabled="true"` e intercepta ações exclusivas de conta autenticada em produção, abrindo `VisitorLockDialogComponent` (padronizado em `.cov-dialog` Obsidian Glass com `cov-crest-mark`, `.cov-panel-secondary`, `.cov-divider`, abas segmentadas, correção `:-webkit-autofill` e toggle acessível de senha) preservando rascunhos locais (com opção Google OAuth visível tanto em `Entrar` quanto em `Criar Conta`, validação direcionada por campo, suporte a espaços simples no `Nome de Jogador` e semântica explícita de autofill `nickname` vs. `username` no e-mail).
- **`DialogLightDismissDirective` (`dialog[covDialogLightDismiss]` em `apps/web/src/app/shared/directives/dialog-light-dismiss.directive.ts`):** fecha diálogos nativos ao clicar fora da caixa delimitadora de forma acessível.
- **`MainHeadingDirective` (`[covMainHeading]` / `[covMainLandmark]` em `apps/web/src/app/shared/directives/main-heading.directive.ts`):** gerencia foco inicial acessível após transições de rota.

---

## 3. Signal Stores Ativos

| Store / Serviço | Responsabilidade Principal | Fonte de Verdade |
| :--- | :--- | :--- |
| **`AuthStore`** (+ `AuthRecoveryService`, `AuthCrossTabSyncService`) | Sessão BFF opaca (`Account`), login, registro, refresh, OTP, recuperação de senha e sincronização entre abas | `covenant-api` `/api/v1/auth/*` + `BroadcastChannel` `covenant_auth_sync` |
| **`SecurityIamStore`** | MFA TOTP, backup codes, Passkeys WebAuthn, Google OAuth2 PKCE, revogação de sessões, exportação e exclusão LGPD (`AccountDataExportSchema`) | `covenant-api` `/api/v1/auth/security/*` |
| **`PrivacyConsentStore`** | Consentimento LGPD no cookie `covenant_consent`, ciência do aviso em `covenant_lgpd_ack` (barra exibida só enquanto ausente; reabertura sob demanda em `Configurações > Privacidade`) e governança de chaves opcionais em `localStorage` | Cookie first-party + `localStorage` + `BroadcastChannel` |
| **`WorldTickerStore`** | Notificações globais via Socket.IO lazy (`/ws/world`) | WebSocket `/ws/world` |
| **`AudioStore`, `GameAudioDirectorStore`, `MusicPlayerService`, `AudioEngineService` & `WindowFocusStore`** | Controles de mudo/música/volume/SFX (`covenant_audio_*`), modos ao minimizar/segundo plano `backgroundMusicMode` / `backgroundSfxMode` (`off` = **Parar**, `low` = **Diminuir** para 25%, `keep` = **Continuar** no mesmo volume — `BackgroundAudioModeSchema` em `@covenant/shared`, aplicados em `visibilitychange`/`blur`/`pagehide`), acessíveis tanto em `Configurações` (`HudSettingsMenuComponent` com popover rolável no viewport e atalho na barra lateral de sistemas) quanto diretamente na Tela Inicial (`/`) e Estúdio 3D (`/personagem`) via `AudioQuickMenuComponent` + `AudioSettingsControlsComponent`; reprodutor dual-deck com `MusicCrossfadeController` resistente a throttling de abas ocultas em `apps/web/public/assets/game/audio/` (`mus_*.mp3`), desbloqueio de autoplay, política por faixa (`endBehavior: 'repeat'` / `loop: true` em telas, mapas, regiões, cidades, noite, `underworld` — Cavernas, Submundo & Inferno, ofícios e taverna trocando só por evento vs. `endBehavior: 'advance'` / `loop: false` com `trackEnded$` avançando pelas playlists de PvP/combate (`2` faixas) e guerra (`3` faixas) ao terminar) e troca reativa por tela, origem, região, cidade, dia/noite, subsolo (`weight-of-ore`/`decree-of-stone`/`claim-the-throne`), PvP, ataque de jogador e guerra via `@covenant/shared` + `/ws/world`; seletor **Trilha Sonora** em Configurações exibindo apenas as 39 faixas únicas em 10 categorias (`MUSIC_TRACK_GROUPS`, sincronizado com `activeTrack().id`), botão de alternância **`Ao fim: Repetir` / `Ao fim: Trocar`** (`covenant_audio_music_end_behavior`, que repete a faixa atual ou avança automaticamente para a próxima ao terminar fora de combate urgente) e botão *Trocar faixa* (`covenant_audio_music_selection`), mantendo `Travar fundo e música por tela` para o modo automático por rota | HTMLAudioElement + Web Audio API + opt-in LGPD |
| **`QualityStore` & `ScenarioStore`** | Detecção `ULTRA`/`BALANCED`/`LITE` (`covenant_perf_pref`) e os 6 cenários WebP responsivos oficiais (`titulo` `/` → *Mirante da Cidadela*, `portal` `/inicio` & `/devkit` → *Terraço do Portal*, `criacao` `/personagem` → *Pavilhão da Forja*, `vale` `/mundo` & `/combate` → *Vale de Aurel*, `cidadela` → *Cidadela Costeira* e `crepusculo` modal de conta → *Porto ao Crepúsculo* em `{portrait,1280,1920}.webp` gerados por `npm run assets:backdrops` a partir de `art-source/backgrounds/`); em **Configurações**, a grade exibe apenas os 6 cenários únicos (sem botão duplicado de `Por Tela`) e a trava unificada **`Travar fundo e música por tela`** (`ON`/`OFF`) sincroniza automaticamente cenário (`contextual`) e trilha (`adaptive`) por tela (`covenant_cenario_*`) | Hardware probe + `_backdrop.scss` |
| **`SystemStatusStore`** | Health check visual (`/health/ready`) e fase dinâmica (`COVENANT_PHASE`) | `covenant-api` `/health/ready` e `/api/v1/system/bootstrap` |
| **`ActiveCharacterStore` & `CharacterApiClient`** (`core/`) | Lista de personagens da conta e personagem ativo (`covenant_active_character`), compartilhados pelo seletor do menu da conta (Conta × Personagem Ativo, troca com um clique, `+ Criar Personagem` → `/personagem?criar=1`), Estúdio e HUD de `/mundo` | `covenant-api` `/api/v1/characters` |
| **`CharacterStudioStore`** | Criação livre sem classe no `/personagem`, 7 atributos, skill practice sem nível, classes emergentes, bazar e Holograma 3D (delegando lista/seleção ao `ActiveCharacterStore`) | `covenant-api` `/api/v1/characters/*` + `@covenant/shared` |
| **`BooksStore` & `BookApiClient`** | Estante pública/pessoal paginada, leitura com assinatura, editor com contador de palavras, salvamento com `expectedRevision`, assinatura por personagem e publicação em `/biblioteca` | `covenant-api` `/api/v1/books/*` + `@covenant/shared` (`BookDetailSchema`, `CreateBookDraftSchema`) |
| **`HudLayoutStore`** | Fixação (`Pin`) da barra lateral retrátil de sistemas do gameplay (`covenant_systems_sidebar_pinned`) | `localStorage` com opt-in LGPD |
| **`DevkitAgentStore`** | Execução do grafo LangGraph via BFF, exibição de fontes RAG, catálogo `@covenant/mcp` e aprovação humana HITL em `/devkit` | `covenant-api` `/api/v1/devkit-agent/*` |
| **`AdminConsoleStore` & `AdminApiClient`** | Abas do Ops Console (`/admin`), filtros paginados, confirmação em duas etapas para retry Outbox e limpeza controlada de cache Redis | `covenant-api` `/api/v1/admin/*` |
| **`SeoMetaService`** | Atualização reativa de `<title>`, `<meta name="description">`, `robots` (`index,follow` vs `noindex,nofollow`), Open Graph e link canônico por rota sem inline scripts | `Router` (`NavigationEnd`) + Angular `Title`/`Meta` |
| **`WorldTouchInputStore`** (escopo de componente) | Direcional virtual e botão `Pular` do `cov-world-touch-controls`, exibidos só em telas de toque (`hover: none` + `pointer: coarse`); zona morta `0,18` e corrida ao empurrar até a borda (`0,88`), mesclado ao teclado por `mergeChibiInputs` | Memória (sem persistência) |
| **`WorldSessionStore`** (`root`) + **`WorldSessionReuseStrategy`** | Fase da janela do jogo (`playing` / `minimized` / `closed`), última página do site para onde **Minimizar** volta e a rota `/mundo/explorar` estacionada pela `RouteReuseStrategy` (cena Babylon e socket `/ws/world-sync` continuam vivos; render e entrada pausados) | [`world-session.store.ts`](../apps/web/src/app/core/stores/world-session.store.ts), [`world-session-reuse.strategy.ts`](../apps/web/src/app/core/routing/world-session-reuse.strategy.ts); aviso `cov-world-session-dock` no shell |
| **`SandboxHudStore`** (escopo de componente) | Slot ativo da hotbar (`1`–`8`) e janela aberta da HUD sandbox (`inventory` / `journal`, atalhos `I` / `J`) montada em [`WorldSandboxPageComponent`](../apps/web/src/app/features/world-sandbox/world-sandbox-page.component.ts) (`/mundo/explorar`) | Estado efêmero local de [`SandboxHudComponent`](../apps/web/src/app/shared/sandbox-hud/sandbox-hud.component.ts) |

### HUD Sandbox de Gameplay (`cov-sandbox-hud`)

Camada Angular pronta para sobrepor o `<canvas>` Babylon.js de qualquer cena jogável ([`apps/web/src/app/shared/sandbox-hud/`](../apps/web/src/app/shared/sandbox-hud/)):

- **Montagem:** coloque `<cov-sandbox-hud [vitals] [items] [journal] [characterName] (slotActivated)>` dentro do mesmo contêiner `position: relative` do canvas. O host usa `position: absolute; inset: 0; pointer-events: none` e apenas os painéis capturam clique, preservando câmera e controles do mundo.
- **Contratos:** `vitals` aceita um recorte de `CharacterVitalsState` e `items` aceita diretamente `CharacterStarterItem[]` de `@covenant/shared` (sem duplicar schemas).
- **Composição:** `HudVitalsComponent` (Vida sólida, Fôlego listrado e Mana pontilhada; Fome/Sede/Cansaço só aparecem abaixo de `30%` de reserva), `HudHotbarComponent` (8 slots + botões Inventário/Diário, 44 px de alvo no mobile) e `HudLedgerDialogComponent` (`<dialog>` nativo com abas Inventário/Diário, carga atual × capacidade e estados vazios).
- **Teclado:** `1`–`8` selecionam o slot e chamam `preventDefault()`, o que faz o `HudModulesMenuComponent` ignorar seus atalhos numéricos globais enquanto a HUD está montada; `I`/`J` alternam as abas; `Esc` fecha. Teclas digitadas em `input`/`textarea`/`contenteditable` são ignoradas.

---

## 4. Design System, Estados de UI e Acessibilidade (WCAG 2.2 AA)

- **Tokens Exclusivos `--game-*`:** cores de superfície (`--game-canvas`, `--game-surface*`, `--game-glass-*`), textos (`--game-ink-*`), bordas/acentos (`--game-gold*`, `--game-silver`, `--game-crimson*`) e fontes (`--game-font-{serif,sans,mono}`) vivem em [`_tokens.scss`](../apps/web/src/styles/_tokens.scss), sem nenhum hex solto nos componentes.
- **Vidro Translúcido Oficial:** a referência é a `Criação de Personagem`. Painéis usam `.cov-glass-panel` (`--game-glass-panel-bg` `rgba(20, 24, 31, 0.56)`, `blur(14px)`, borda `--game-glass-panel-border`); botões primários usam vidro dourado (`--game-glass-gold-bg` + borda interna recuada), secundários usam vidro escuro (`--game-glass-control-bg`) e o `Jogar` do topo é pílula champanhe (`--game-pill-champagne-bg`). Ícones internos têm `--game-icon-size` (`22px`) com brilho `--game-icon-gold`. Menus e cards não exibem mais badges numerados.
- **Seleção de Texto:** bloqueada globalmente (`user-select: none`) em chrome, canvas e textos; liberada só em `input`, `textarea`, `[contenteditable='true']` e `.chat-messages` (histórico do Devkit IA).
- **Estados Completos & Teclado:** toda visualização assíncrona trata *loading*, *empty*, *error* (com retry), *success* e *mutating*, com foco visível, `prefers-reduced-motion` e zero overflow horizontal validados pelo `npm run audit:ui` em `1440×900` e `375×812`.
- **Evolução Visual Planejada (`MEL-25`):** os 3 mockups de UI preservados em `art-source/references/ui-mockups/` orientam o próximo ciclo de polimento da Tela Inicial, Hub, Estúdio 3D, Modal de Segurança e HUD In-Game (`cov-sandbox-hud`, incluindo vitais minimalistas, bússola em cena real e painel de inventário/equipamento), detalhado em [`20 — Polimento Visual e Design System`](20-polimento-visual-e-design-system-frontend.md).
