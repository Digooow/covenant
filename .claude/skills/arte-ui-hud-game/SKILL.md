---
name: arte-ui-hud-game
description: Use ao projetar ou implementar HUD, janelas, botões, barras de vital, slots, tooltips, ícones, molduras 9-slice e tipografia do jogo (namespace exclusivo --game-*). Aplica material tátil, fontes oficiais, 5 estados e acessibilidade.
---

# UI/HUD do jogo (Atlas)

Leia `docs/direcao-de-arte/privado/07-ui-hud-molduras-icones-e-tipografia.md`. Tokens: `docs/direcao-de-arte/privado/tokens/_game-tokens.scss`. Combine com as regras do repositório (Angular standalone + signals, SOLID, componentes ≤ ~150 linhas, `P0-CI`/SonarQube).

## Regras duras

- **Só `--game-*`.** Zero hex literal fora de `_game-tokens.scss`; nenhum prefixo de CSS fora do namespace `--game-*` (REQ-ART-02).
- **Material, não vidro:** ferro + latão + couro/madeira + pergaminho. Sem glassmorphism, sem gradiente roxo→azul, sem `border-radius` de SaaS (use chanfro 6/12/24 px).
- **Moldura 9-slice** oficial (canto 24, borda 12) gerada pela Fábrica de Molduras (doc 06 §4).
- **Fontes:** Fraunces (títulos/nomes/lore ≥ 20 px) · Inter (UI 12–20 px, `font-variant-numeric: tabular-nums`) · JetBrains Mono (HP/mana/peso/coords). Mínimo 12 px. Teste pt-BR com `ç ã õ é ê`.
- **5 estados + foco visível:** normal, hover, pressed (afunda 2 px), focus-visible (anel `--game-sacred-gold` 2 px), disabled. Alvo de toque ≥ 44×44 px.
- **Vitais:** cor **+ ícone + padrão** (HP sólido, Fôlego listrado, Mana pontilhado). Contraste conforme doc 02 §6.
- **Ícones:** canvas 64, margem 12%, contorno `#16121c` 2 px, luz alto-esquerda, armas a 45°, raridade por cor **e** forma.
- **Movimento:** 110/140/220 ms, easing `cubic-bezier(0.22,1,0.36,1)`; respeitar `prefers-reduced-motion` e `data-perf-tier='lite'`.

## Fluxo

1. Liste os componentes e **especifique ícones/molduras/fonte antes de codar**.
2. Reutilize o que já existe em `apps/web` (não duplique primitivos).
3. Implemente com tokens; cubra loading/empty/error/mutating.
4. Verifique no navegador real em `1440×900` e `375×812` (zero overflow, console limpo) e rode `npm run audit:ui`.
5. Passe pelo Portão (`arte-portao-de-qualidade`) e atualize README/docs conforme as regras do repositório (sem citar este dossiê em docs públicos).
