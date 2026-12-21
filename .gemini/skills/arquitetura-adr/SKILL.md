---
name: arquitetura-adr
description: Use para registrar uma decisão técnica relevante (ADR) com contexto, alternativas e consequências, por exemplo escolha de lib, protocolo de rede, formato de dados ou mudança de infraestrutura. Grava em docs/adr/.
---

# Registro de Decisão de Arquitetura (ADR)

Adaptado do Claude Code Game Studios (MIT).

## Quando usar

Decisão difícil de desfazer ou que outras threads precisam seguir: protocolo do mundo em tempo real, modelo de grade hexagonal, motor de física, formato de save, provedor externo, estratégia de cache. Mudança pequena e local não precisa de ADR.

## Procedimento

1. Leia `AGENTS.md`, `docs/ARCHITECTURE.md` e os ADRs existentes em `docs/adr/`. A decisão não pode violar o contrato de arquitetura; se precisar, diga explicitamente que o ADR propõe mudar o contrato e peça aprovação.
2. Confira a versão real das dependências em `package.json` e pesquise a documentação atual (APIs mudam; não confie só na memória).
3. Próximo número: maior `NNNN` em `docs/adr/` + 1.
4. Apresente 2–4 alternativas com prós, contras, custo e risco, e uma recomendação. A escolha é do responsável quando muda o produto.
5. Grave `docs/adr/NNNN-<titulo-kebab>.md`:

```markdown
# ADR-NNNN: <Título>
- Status: Proposto | Aceito | Substituído por ADR-XXXX
- Data: AAAA-MM-DD
- Sistemas afetados: <shared/api/web/mcp/infra>

## Contexto
## Decisão
## Alternativas consideradas
## Consequências (positivas, negativas, riscos)
## Regras derivadas (faça / nunca faça, verificáveis)
## Validação (testes, gates, métricas que confirmam)
```

## Depois

- Se o ADR cria regra verificável, proponha a checagem local (`eslint.base.mjs`, `scripts/*-parity*.mjs`) com caso em `scripts/quality-gate.spec.mjs`.
- Atualize `docs/14-status-e-changelog-implementacao.md` e o guia temático afetado.
