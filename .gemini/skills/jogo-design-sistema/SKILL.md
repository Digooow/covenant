---
name: jogo-design-sistema
description: Use para escrever ou completar o documento de design (GDD) de um sistema do jogo, seção por seção, cruzando com os sistemas de que ele depende. Grava em docs/design-de-jogo/<sistema>.md.
---

# Design de Sistema (GDD)

Adaptado do Claude Code Game Studios (MIT).

## Antes de começar

1. Leia `CLAUDE.md`, `AGENTS.md`, o índice `docs/design-de-jogo/00-indice-de-sistemas.md` se existir (se não, crie-o com a tabela `Sistema | Camada | Prioridade | Depende de | Status | Doc` ou trate o sistema como avulso) e os GDDs das dependências (só as seções Dependências, Fórmulas, Casos de Borda e Ajustes).
2. Leia `docs/*/privado/` quando existir. Specs privadas prevalecem; não copie trechos privados para o GDD público sem o responsável pedir.
3. Confira o que o código já faz (`packages/shared/src/domain`, schemas Zod, módulos da API, features do web). O GDD descreve o jogo; não invente o que contradiz código validado sem marcar como mudança.
4. Se o arquivo já existir, preencha só seções vazias ou com `[A definir]`. Nunca sobrescreva seção escrita.

## Seções

```markdown
# <Sistema>
> Status: Em design · Atualizado: AAAA-MM-DD · Camada: <...> · Prioridade: <...>

## Resumo            (2–3 linhas: o que é e por que existe)
## Visão Geral       (o que o jogador faz e vê)
## Fantasia do Jogador (o sentimento pretendido)
## Regras Detalhadas (regras centrais, estados e transições, interações com outros sistemas)
## Fórmulas          (toda conta com tabela de variáveis, unidades, faixas e exemplo calculado nos extremos)
## Casos de Borda    (desconexão, concorrência entre jogadores, limites, valores zero/máximos)
## Dependências      (consome / é consumido por, nos dois sentidos)
## Ajustes           (valores tunáveis, faixa segura, onde vivem: constantes em @covenant/shared)
## Requisitos de Arte/Áudio/UI (remeta a arte-direcao-atlas e arte-ui-hud-game)
## Critérios de Aceite (Dado/Quando/Então, cada um testável por unitário, E2E ou Playwright)
## Questões em Aberto
```

Fórmulas é obrigatória sempre que o sistema define número (taxa, curva, custo, dano, limite).

## Ciclo por seção

Contexto → perguntas → 2–4 opções com prós e contras e uma recomendação → rascunho → aprovação → gravar. Em threads assíncronas, siga com a opção recomendada e registre a decisão como provisória em "Questões em Aberto".

## Regras do Covenant que o GDD deve respeitar

- Multiplayer é servidor-autoritativo: toda regra que muda estado compartilhado roda na API e é validada com Zod `.strict()`.
- Valores tunáveis viram constantes tipadas em `@covenant/shared`, nunca números mágicos.
- Mundo: mapa periódico de hexágonos de ~10 × 10 km que dá a volta nas bordas (`ATLAS_LAYOUT` em `world-map-layout.ts`), gerado por semente sem escultura manual ([gerador procedural](../../../docs/design-de-jogo/gerador-procedural-do-mundo.md)). A esfera que cresce com os jogadores é só ideia futura (decisão de 2026-12-19). Specs privadas em `docs/*/privado/` prevalecem, quando existirem.
- Personagens humanos low-poly, não chibi.

## Depois

- Atualize o status no índice de sistemas.
- Peça `jogo-revisao-design` numa sessão nova (o revisor não deve herdar este contexto).
