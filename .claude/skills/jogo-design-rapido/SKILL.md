---
name: jogo-design-rapido
description: Use para mudanças pequenas de design (ajuste de valor, regra nova pequena, mecânica menor) que não justificam um GDD completo. Gera uma especificação curta pronta para virar tarefa.
---

# Design Rápido

Adaptado do Claude Code Game Studios (MIT).

## 1. Classifique
- **Ajuste:** muda só valores (velocidade, custo, cooldown).
- **Variação/Adição:** muda ou acrescenta uma regra num sistema existente.
- **Sistema pequeno novo:** autocontido, até ~1 dia de trabalho. Se for maior ou tocar 3+ sistemas, pare e use `jogo-design-sistema`.

## 2. Contexto
Leia o GDD do sistema em `docs/design-de-jogo/` (se houver), as constantes em `packages/shared/src/constants|domain` e o código que usa o valor.

## 3. Especificação
**Ajuste**
```markdown
## Mudança: <valor> de X para Y
## Onde vive: <arquivo:constante>
## Por quê: <observação ou dado>
## Critérios de aceite: <como medir que ficou certo>
```
**Variação/Adição**
```markdown
## Resumo · Motivação · Delta de design (antes → depois)
## Regras/valores novos · Sistemas afetados
## Critérios de aceite (Dado/Quando/Então)
## Precisa atualizar GDD? sim/não e qual seção
```
**Sistema pequeno novo**
```markdown
## Visão geral · Regras centrais · Ajustes · Critérios de aceite
## Linha nova para o índice de sistemas
```

## 4. Entrega
Mostre a spec. Se virar trabalho, proponha a linha na fila (`docs/00-fila-prioritaria-melhorias.md`, ID `MEL-xx`) ou anexe à tarefa em curso. Se mudar um GDD, atualize a seção afetada na mesma entrega.
