---
name: jogo-mapa-sistemas
description: Use para decompor o jogo (ou uma frente nova, como mundo, combate ou economia) em sistemas, mapear dependências e definir a ordem de design. Cria ou atualiza o índice de sistemas em docs/design-de-jogo/.
---

# Mapa de Sistemas

Adaptado do Claude Code Game Studios (MIT). Saída: `docs/design-de-jogo/00-indice-de-sistemas.md`.

## Antes de começar
1. Leia `CLAUDE.md`, `AGENTS.md`, `docs/00-visao-geral-e-roadmap.md` e `docs/00-fila-prioritaria-melhorias.md`.
2. Leia `docs/*/privado/` quando existir (specs originais, ex.: `REQ-WLD-*`). Nunca cite caminhos `privado/` em docs públicos ou commits.
3. Se o índice já existir, atualize-o; não recomece.

## Procedimento
1. **Sistemas explícitos:** liste o que os docs e o código já nomeiam (mundo hexagonal, presença, personagem, combate, livros, áudio…). Confira `packages/shared/src/domain/` e `apps/*/src/modules|features/`.
2. **Sistemas implícitos:** o que os explícitos exigem e ninguém escreveu (persistência, tutorial, economia de recursos, moderação, telemetria de jogo).
3. **Dependências:** para cada sistema, o que ele consome e quem consome ele. Ordene em camadas: Fundação → Núcleo → Feature → Apresentação. Aponte ciclos e proponha como quebrá-los.
4. **Prioridade:** MVP (serve ao item P0 da fila), Fatia Vertical, Alfa, Visão Completa.
5. **Mostre ao responsável** a lista, o grafo e a ordem, com 2–3 opções quando houver escolha real, e só então grave o índice.

## Formato do índice
| Sistema | Categoria | Camada | Prioridade | Depende de | Status | Doc |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |

Categorias: Núcleo, Gameplay, Progressão, Economia, Persistência, UI, Áudio, Narrativa, Meta. Status: Não iniciado, Em design, Revisado, Implementado.

## Depois
- Próximo passo: `jogo-design-sistema <sistema>` no primeiro "Não iniciado" da camada mais baixa.
- Se o mapa mudar o backlog, atualize `docs/00-fila-prioritaria-melhorias.md` e `docs/14-status-e-changelog-implementacao.md` na mesma entrega.
