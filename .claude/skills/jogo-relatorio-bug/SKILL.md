---
name: jogo-relatorio-bug
description: Use para transformar uma descrição de bug do jogo em relatório estruturado com passos de reprodução e severidade, ou para analisar código em busca de bugs prováveis numa área.
---

# Relatório de Bug

Adaptado do Claude Code Game Studios (MIT).

## Modos
- **Descrição:** o responsável conta o problema; você estrutura, reproduz se possível e localiza a causa.
- **Análise:** você lê uma área do código e lista bugs prováveis com evidência (arquivo:linha).
- **Fechamento:** confirma a correção com o teste que reproduzia o bug.

## Formato
```markdown
## Bug: <título curto>
- Severidade: S1 (bloqueia jogar/perda de dados) · S2 (feature quebrada) · S3 (contornável) · S4 (cosmético)
- Área: shared / api / web / mcp · Rota ou tela
- Ambiente: produção | local | navegador | 1440×900 ou 375×812
### Passos para reproduzir
### Esperado × Obtido
### Evidência (console, rede, log com correlationId, captura)
### Causa provável (arquivo:linha)
### Correção sugerida e teste de regressão
```

## Regras
- Reproduza antes de corrigir; o teste que falha vem primeiro.
- Bug de CI, Sonar, lint, Docker ou E2E segue "nunca falhar duas vezes": checagem local + caso em `scripts/quality-gate.spec.mjs`.
- Bug sem correção imediata vira linha na fila (`docs/00-fila-prioritaria-melhorias.md`).
