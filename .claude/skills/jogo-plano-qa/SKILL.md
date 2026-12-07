---
name: jogo-plano-qa
description: Use para montar o plano de testes de uma feature ou item da fila (MEL-xx), classificando o que precisa de unitário, E2E de API, Playwright, checagem visual e playtest, com a definição de pronto.
---

# Plano de QA

Adaptado do Claude Code Game Studios (MIT). Pode usar o agente `lider-de-qa`.

## 1. Entradas
O item da fila (`docs/00-fila-prioritaria-melhorias.md`), o GDD ou spec (`docs/design-de-jogo/`) com seus critérios de aceite, e o código que muda.

## 2. Classifique cada parte
| Tipo | Prova exigida no Covenant |
| :--- | :--- |
| Lógica (fórmula, regra, domínio) | Vitest em `@covenant/shared` ou Jest no service, cobrindo guard clauses e limites |
| Integração (API, Redis, Kafka, Prisma) | Jest com `createDeepPrismaMock()`, E2E Supertest em `apps/api/test`, Testcontainers quando toca concorrência real |
| Tempo real (mundo, WS) | E2E do gateway e teste com dois clientes |
| UI/visual | Spec do componente + Playwright + `npm run audit:ui` + comparação antes/depois 1440×900 e 375×812 sem erro de console |
| Sensação (game feel) | Playtest registrado com `jogo-relatorio-playtest` |

## 3. Plano
```markdown
## Plano de QA: <item>
### Resumo (o que muda e riscos)
### Testes automatizados (arquivo .spec.ts | o que prova | critério de aceite coberto)
### Checagem manual / visual
### Smoke (caminho crítico que não pode quebrar: login → hub → mundo)
### Playtest (o que observar)
### Definição de pronto
- typecheck, lint, audit:duplication, test:quality-gates, unitários e E2E verdes
- docs atualizados (README, docs/14, guia do tema)
- regra "nunca falhar duas vezes" aplicada a qualquer falha nova
```
Todo critério de aceite precisa de pelo menos uma prova. Critério sem prova vira pendência no plano.
