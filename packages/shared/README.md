# `@covenant/shared` — Contratos Zod e Domínio Puro

Pacote compartilhado do monorepo **Covenant Engine** compilado com `tsup` (ESM + CJS + `.d.ts`) e testado com `Vitest`. É a fonte única de verdade de contratos Zod v4, constantes e regras puras de domínio consumidas por `covenant-api`, `covenant-web` e `@covenant/mcp`.

## Estrutura (`packages/shared/src`)

- **`schemas/` (14 módulos Zod v4):** `admin.schemas.ts`, `audio-taxonomy.schemas.ts`, `audio.schemas.ts`, `auth.schemas.ts`, `book.schemas.ts`, `character.schemas.ts`, `devkit-agent.schemas.ts`, `environment.schemas.ts`, `events.schemas.ts`, `health.schemas.ts`, `rbac.schemas.ts`, `telemetry.schemas.ts`, `world-perf.schemas.ts` e `world-sync.schemas.ts`.
- **`domain/` (25 módulos puros):**
  - Livros: `book-rules.ts`.
  - Personagens: `character-bazaar.ts`, `character-domain.ts`, `character-hero.ts`, `character-kit.ts`, `character-kit-choices.ts`, `character-presets.ts`, `character-progression.ts`, `character-rules.ts` e `character-skill-catalog.ts`.
  - Áudio adaptativo e player: `soundtrack-catalog.ts`, `soundtrack-director.ts`, `soundtrack-events.ts`, `soundtrack-player.ts`, `soundtrack-scenarios.ts` e `soundtrack-selection.ts`.
  - Mundo 3D e mapa: `world-atlas-map.ts`, `world-biome-field.ts`, `world-hex-grid.ts`, `world-map-layout.ts`, `world-movement-rules.ts`, `world-periodic-noise.ts`, `world-relief-field.ts`, `world-terrain-field.ts` e `world-terrain-surface.ts`.
- **`constants/`, `types/` e `utils/`:** `platform.constants.ts`, `async-state.ts` e `error-format.util.ts`.

## Comandos

```bash
npm run build:shared
npm run typecheck:shared
npm run lint:shared
npm run test:unit:shared
```
