---
name: jogo-checagem-escopo
description: Use para comparar o escopo atual de uma feature ou PR com o plano original (item da fila, GDD, pedido do responsável), apontando acréscimos, cortes e risco antes de seguir.
---

# Checagem de Escopo

Adaptado do Claude Code Game Studios (MIT).

## Procedimento
1. **Plano original:** item da fila (`docs/00-fila-prioritaria-melhorias.md`, critério de conclusão), GDD/spec e o pedido do responsável na thread.
2. **Estado atual:** diff do branch (`git diff main...`), arquivos tocados, tarefas abertas.
3. **Compare:**
```markdown
## Escopo: <item>
### Original
### Atual
### Acréscimos (fora do plano) — quem pediu?
### Removidos
### Inchaço: % de arquivos/linhas fora do plano
### Riscos (conflito com outras frentes, PR grande demais para revisar, docs desatualizados)
### Recomendação: seguir / dividir em PRs / cortar X
```
4. Mudança que vira PR grande demais vai contra a regra de entregas atômicas do `docs/ARCHITECTURE.md §6`: proponha a divisão.
5. Acréscimo que muda o objetivo do responsável é decisão dele: pergunte com opções.
