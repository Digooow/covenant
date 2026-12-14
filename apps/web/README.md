# Covenant Web (`covenant-web`)

Interface **Angular 22** (Standalone Components, Signals e Zoneless) do universo sandbox MMORPG **Covenant**, incluindo o estúdio holográfico de criação/treino de personagens em Babylon.js + Havok Physics, painel do Assistente Devkit IA (LangGraph + `@covenant/mcp`), HUD adaptativo por tier (`ULTRA`, `BALANCED`, `LITE`), consentimento LGPD e proxy *same-origin* para Cloudflare Pages.

## Diretórios Principais

- `src/app/core/`: stores reativas (`AuthStore`, `QualityStore`, `ScenarioStore`, `PrivacyConsentStore`, `WorldTickerStore`, `AudioStore`, `GameAudioDirectorStore`, `WindowFocusStore`, `HudLayoutStore`, `ActiveCharacterStore`, `SystemStatusStore`, `ApiCreditsStore`, `WorldPerfStore`, `WorldSessionStore`), motor musical dual-deck + Web Audio (`core/audio/music-player.service.ts`, `music-crossfade.util.ts` e `audio-engine.service.ts`), portas 3D Babylon/Draco/Havok (`core/engine-ports/`), SEO dinâmico (`SeoMetaService`), guards (`authGuard`, `adminGuard`, `devkitGuard`), interceptors e telemetria RUM (`WebTelemetryService`).
- `src/app/shared/`: topbar HUD, menus de módulos/conta/configurações (`HudSettingsMenuComponent`), controles compartilhados de áudio/minimizado (`AudioSettingsControlsComponent`, `AudioQuickMenuComponent` na Tela Inicial e Estúdio 3D), player personalizado (`MusicPlayerDialogComponent`, `MusicTrackBrowserComponent`), painel adaptativo de eventos sonoros (`WorldAudioPanelComponent`), diálogos modais (`VisitorLockDialog`, `SecuritySettingsDialog`, `PrivacyConsentDialog`, `ApiCreditsDialog`), emblema autoral (`CovenantCrestMarkComponent`) e diretivas (`CovMainHeadingDirective`, `RequiresAccountDirective`, `DialogLightDismissDirective`).
- `src/app/features/` (8 módulos de rota):
  - `title-screen`: tela inicial Press Start (`/`).
  - `home-hub`: central do aventureiro e atalhos dos módulos (`/inicio`).
  - `character-studio`: criação de personagem sem classes em palco 3D tela cheia `100vw×100vh` sobre o Pavilhão da Forja (`CreatorIdentityPanelComponent`, `CreatorAttributesPanelComponent`, `StudioPanelCornersComponent`, `CharacterAvatarPreviewComponent` com física Havok), além de `Ficha & Prática` (`CharacterSheetViewComponent` + `CharacterPathsReferenceComponent`) e Bazar P2P (`/personagem`).
  - `devkit-agent`: orquestração LangGraph + Gemini + MCP com aprovação humana HITL (`/devkit`).
  - `books`: Biblioteca de Crônicas com rascunho, assinatura e leitura (`/biblioteca`, `/biblioteca/escrever`, `/biblioteca/:bookId`, `/biblioteca/:bookId/editar`).
  - `world-sandbox`: protótipo 3D em tempo real com terreno splat, workers, Havok, mapa Atlas e `PerfHUD` (`/mundo/explorar`).
  - `admin-console`: Ops Console administrativo com 6 abas (`/admin`).
  - `under-construction`: prévias dos módulos `/mundo` (`world`) e `/combate` (`combat`).
- `e2e/`: testes Playwright ponta a ponta com BFF mockado (`covenant-journey.e2e.ts`).
- `cloudflare/api-proxy.ts`: proxy *same-origin* preservando cookies `HttpOnly` e cabeçalhos CSP (`public/_headers`).

## Comandos Úteis

```bash
npm run build:web
npm run typecheck --workspace=covenant-web
npm run lint --workspace=covenant-web
npm run test --workspace=covenant-web -- --watch=false
npm run test:e2e:web
```
