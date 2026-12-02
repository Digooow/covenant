# 02 — Front-end Angular, HUD de Jogo e Gerenciamento de Estado

> **Arquitetura Atual (`covenant-web`):** Angular 22 **Standalone + Signals + Zoneless** (`provideZonelessChangeDetection()`), sessão BFF opaca no Redis + cookies `HttpOnly`, tokens visuais táticos exclusivos **`--game-*`** (estética *Atlas Vivo Estilizado*), primitivos **`.cov-*`** e renderização 3D em **Babylon.js 9 + Havok Physics WASM**.

## 1. Papel do Angular na Plataforma

Enquanto o **Babylon.js 9 + Havok WASM** renderiza os avatares e cenas 3D em `<canvas>`, o **Angular** atua como o **Shell e HUD** de toda a aplicação:

- **Zoneless + Signals:** evita ciclos globais de *change detection* durante loops de renderização a `60–120 FPS`, atualizando apenas os elementos vinculados a `signal()` / `computed()`.
- **Lazy Loading por Feature:** `/personagem`, `/devkit`, `/mundo` e `/combate` são carregados sob demanda com `@defer` e `loadComponent`, mantendo o bundle inicial abaixo do orçamento do CI.

---

## 2. Mapa de Rotas e Proteção de Acesso

```mermaid
flowchart TD
  Root["/ (Tela Inicial — sem topbar)"] -->|"Iniciar"| HubRoute["/inicio (Home Hub — Covenant)"]
  HubRoute -->|"Módulo Estúdio"| CharacterRoute["/personagem (Público: Prévia 3D / Conta: Salvar & Alocar)"]
  HubRoute -->|"Entrar / Registrar"| LoginModal["Dialog /auth/login & /auth/register"]

  LoginModal -->|"Sessão BFF Válida"| AuthRoutes["Módulos Protegidos (authGuard)"]
  AuthRoutes --> DevkitRoute["/devkit (Assistente Devkit IA + RAG + HITL)"]
  AuthRoutes --> WorldRoute["/mundo (Explorável 3D — Em Construção)"]
  AuthRoutes --> CombatRoute["/combate (Combate Tático — Em Construção)"]

  CharacterRoute -.->|"Salvar / Alocar sem Sessão"| LockedPrompt["Dialog: Acesso de Conta Necessário"]
  LockedPrompt -->|"Autenticar"| LoginModal
```

### Guards e Diretivas Compartilhadas

- **`authGuard` (`apps/web/src/app/core/guards/auth.guard.ts`) + `AUTH_ACCESS_POLICY`:** protege `/devkit`, `/mundo` e `/combate` em produção (`environment.ts`: `unlockGameFeaturesWithoutLogin: false`). Em desenvolvimento local (`npm run dev:web` com `environment.development.ts`), todas as rotas e a prévia local do Estúdio ficam desbloqueadas sem travas de login.
- **`RequiresAccountDirective` (`[covRequiresAccount]` em `apps/web/src/app/shared/directives/requires-account.directive.ts`):** mantém focabilidade via `aria-disabled="true"` e intercepta ações exclusivas de conta autenticada em produção, abrindo `VisitorLockDialogComponent` preservando rascunhos locais (com opção Google OAuth visível tanto em `Entrar` quanto em `Criar Conta`, validação direcionada por campo, suporte a espaços simples no `Nome de Jogador` e semântica explícita de autofill `nickname` vs. `username` no e-mail).
- **`DialogLightDismissDirective` (`dialog[covDialogLightDismiss]` em `apps/web/src/app/shared/directives/dialog-light-dismiss.directive.ts`):** fecha diálogos nativos ao clicar fora da caixa delimitadora de forma acessível.
- **`MainHeadingDirective` (`[covMainHeading]` / `[covMainLandmark]` em `apps/web/src/app/shared/directives/main-heading.directive.ts`):** gerencia foco inicial acessível após transições de rota.

---

## 3. Signal Stores Ativos

| Store / Serviço | Responsabilidade Principal | Fonte de Verdade |
| :--- | :--- | :--- |
| **`AuthStore`** (+ `AuthRecoveryService`, `AuthCrossTabSyncService`) | Sessão BFF opaca (`Account`), login, registro, refresh, OTP, recuperação de senha e sincronização entre abas | `covenant-api` `/api/v1/auth/*` + `BroadcastChannel` `covenant_auth_sync` |
| **`SecurityIamStore`** | MFA TOTP, backup codes, Passkeys WebAuthn, Google OAuth2 PKCE, revogação de sessões, exportação e exclusão LGPD (`AccountDataExportSchema`) | `covenant-api` `/api/v1/auth/security/*` |
| **`PrivacyConsentStore`** | Consentimento LGPD no cookie `covenant_consent` e governança de chaves opcionais em `localStorage` | Cookie first-party + `BroadcastChannel` |
| **`WorldTickerStore`** | Notificações globais via Socket.IO lazy (`/ws/world`) | WebSocket `/ws/world` |
| **`AudioStore` & `AudioEngineService`** | Controles de mudo/SFX (`covenant_audio_muted`, `covenant_audio_sfx`) e síntese tátil via Web Audio respeitando `LITE`/`reduced-motion` | Web Audio API + opt-in LGPD |
| **`QualityStore` & `ScenarioStore`** | Detecção `ULTRA`/`BALANCED`/`LITE` (`covenant_perf_pref`) e background oficial ativo do site (cidadela, variantes WebP responsivas `covenant-cidadela-costeira-{portrait,1280,1920}.webp` (≈79/124/263 KiB; geradas por `npm run assets:backdrops` a partir do master em `art-source/backgrounds/`); o ackdrop escolhe retrato em telas em pé, 1280 px em telas médias/LITE e 1920 px em telas largas/densas; com suporte de catálogo em `ScenarioIdSchema` incluindo `floresta`/`cidade` e preservação dos SVGs `atlas-bosque-alvor.svg` e `atlas-cidade-central.svg`) (`covenant_cenario_*`) | Hardware probe + `_backdrop.scss` |
| **`SystemStatusStore`** | Health check visual (`/health/ready`) e fase dinâmica (`COVENANT_PHASE`) | `covenant-api` `/health/ready` e `/api/v1/system/bootstrap` |
| **`CharacterStudioStore` & `CharacterApiClient`** | Criação livre sem classe no `/personagem`, 7 atributos, skill practice sem nível, classes emergentes, bazar e Holograma 3D | `covenant-api` `/api/v1/characters/*` + `@covenant/shared` |
| **`DevkitAgentStore`** | Execução do grafo LangGraph via BFF, exibição de fontes RAG, catálogo `@covenant/mcp` e aprovação humana HITL em `/devkit` | `covenant-api` `/api/v1/devkit-agent/*` |

---

## 4. Design System, Estados de UI e Acessibilidade (WCAG 2.2 AA)

- **Tokens Exclusivos `--game-*`:** cores de superfície (`--game-surface-*`), ferro/latão/pergaminho, textos (`--game-ink-*`) e acentos (`--game-crimson*`, `--game-sacred-gold`) vivem em [`_tokens.scss`](../apps/web/src/styles/_tokens.scss), sem nenhum hex solto nos componentes.
- **Estados Completos & Teclado:** toda visualização assíncrona trata *loading*, *empty*, *error* (com retry), *success* e *mutating*, com foco visível, `prefers-reduced-motion` e zero overflow horizontal validados pelo `npm run audit:ui` em `1440×900` e `375×812`.
