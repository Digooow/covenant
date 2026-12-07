---
name: jogo-relatorio-playtest
description: Use para preparar um roteiro de playtest ou transformar notas de quem jogou (o responsável, amigos, testes com vários jogadores) em feedback estruturado com prioridades.
---

# Relatório de Playtest

Adaptado do Claude Code Game Studios (MIT).

## Modo roteiro
Antes de jogar: foco do teste (ex.: andar no mundo hexagonal, ver outro jogador, câmera), build/URL, dispositivo, perguntas a responder.

## Modo análise
Recebe notas soltas, vídeo ou capturas e devolve:
```markdown
## Playtest: <data> · <build/URL> · <dispositivo>
### Foco
### Primeiras impressões (5 min)
### Fluxo
- Funcionou bem
- Dores
- Confusões
- Momentos bons
### Bugs encontrados (cada um vira jogo-relatorio-bug)
### Feedback por feature
### Dados (FPS, tempo até X, quantos se perderam)
### Top 3 prioridades
```

## Encaminhamento
- Bug → `jogo-relatorio-bug`. Ajuste de valor → `jogo-design-rapido`. Problema de regra → GDD do sistema. Sensação de movimento/câmera → registre junto das decisões de movimento já tomadas.
- Separe o que o jogador disse do que você interpreta. Não transforme gosto pessoal em requisito sem o responsável confirmar.
