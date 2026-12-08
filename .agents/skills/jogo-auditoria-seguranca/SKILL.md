---
name: jogo-auditoria-seguranca
description: Use para auditar trapaças e exploits do jogo (multiplayer, saves, inventário, economia, ranking) antes de abrir uma feature para jogadores. Complementa o dossiê de segurança da plataforma.
---

# Auditoria de Segurança do Jogo

Adaptado do Claude Code Game Studios (MIT). A segurança da plataforma (auth, sessões, CSP, CodeQL) já está em `docs/13-dossie-de-seguranca-e-blindagem.md` e `docs/04`; esta skill foca no que é específico de jogo. Para a parte de rede, pode usar o agente `programador-de-rede`.

## Escopo

Uma feature (ex.: `/mundo/explorar`, combate, livros) ou o jogo todo. Leia o código real: gateway Socket.IO, schemas em `@covenant/shared`, services e repositórios.

## Categorias

1. **Autoridade do servidor:** o cliente só envia intenção? Posição, dano, loot, XP e moeda são calculados ou validados na API? Velocidade e teleporte checados contra o máximo do servidor?
2. **Mensagens de rede:** todo evento WS e Kafka passa por Zod `.strict()` com limites de tamanho e faixa? Há rate limit por conta nos eventos de alta frequência? Eventos chegam fora de ordem ou duplicados sem efeito (idempotência)?
3. **Saves e dados do jogador:** nada confiado do cliente sem checar faixa; chaves S3 geradas pelo servidor (sem path traversal); posse (`accountId`) checada contra IDOR.
4. **Economia e inventário:** duplicação por corrida (dois pedidos simultâneos), transação atômica com constraint `UNIQUE`, nada de get-then-set; trocas entre jogadores atômicas.
5. **Exposição de dados:** presença e broadcast não vazam e-mail, IP ou dados de outra conta; erros sem stack; nada de segredo em `apps/web`.
6. **Ranking e conquistas:** pontuação calculada no servidor; envio do cliente nunca aceito direto.
7. **Dependências:** libs novas do jogo (física, rede) com versão sem CVE conhecido (`npm audit`).

8. **Blindagem de Runtime, Concorrência, 3D & Infra (`covenant-blindagem-tecnica`):** checar claim/CAS atômico (`updateMany` condicional) e reserva/estorno Lua antes de chamadas LLM/MCP; `try/catch` com `dispose()` de `Engine`/`Scene` antes de `await` e zero `catch {}` silencioso; proibição de `$queryRawUnsafe`/`$executeRawUnsafe`; higiene de `dependencies` na raiz vs `api.Dockerfile` e bind `127.0.0.1:` nas portas de `docker-compose.yml`.

## Classificação

CRÍTICO (exploit remoto, perda de dados de outra conta, economia quebrada) · ALTO · MÉDIO · BAIXO · Risco aceito (com justificativa do responsável).

## Relatório

```markdown
## Auditoria de Segurança: <escopo>
### Resumo
### Achados (SEG-NNN | severidade | arquivo:linha | vetor | correção)
### Ordem de correção
### Quando reauditar
```

Cada correção vem com teste (unitário ou E2E, incluindo concorrência com `Promise.all` e cleanup de falha `await`) que prova o exploit/defeito fechado, e regra bloqueante local + CI/CD (`scripts/security-parity-checks.mjs`, `scripts/ci-parity-checks.mjs`, `scripts/quality-gate.spec.mjs` e `.github/workflows/ci.yml`).
