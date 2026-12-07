---
name: divida-tecnica
description: Use para levantar, registrar e priorizar dívida técnica no covenant (arquivos acima do limite, TODO, duplicação, módulos ainda chamando Prisma direto, testes faltando), mantendo o registro do docs/18.
---

# Dívida Técnica

Adaptado do Claude Code Game Studios (MIT). Registro oficial: `docs/18-auditoria-e-plano-divida-tecnica-arquitetura.md`.

## Modos
- **Varredura:** procure sinais e liste com evidência.
- **Adicionar:** registra um item novo informado.
- **Priorizar:** ordena por impacto × esforço.
- **Relatório:** resumo do estado.

## Sinais a varrer
- Services/stores acima de ~300 linhas, componentes acima de ~200 (`wc -l`).
- Services usando `PrismaService` direto em vez de repositório (nota de evolução do `docs/ARCHITECTURE.md §1.2`).
- `findMany` sem `take`, queries em loop, `$queryRawUnsafe`.
- `any`, números/strings mágicos, nomes proibidos (`manager`, `processor`, `temp`…).
- Componente/service/store sem `.spec.ts`.
- `// TODO`, código morto, duplicação que `npm run audit:duplication` aponta.
- Estado em memória na API (Map/Set de sessão/presença).

## Formato do registro
| ID | Área | Sintoma (arquivo:linha) | Impacto | Esforço | Prioridade | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |

## Regras
- Só registre o que tem evidência no código atual.
- Dívida que bloqueia o item P0 da fila sobe para a fila (`docs/00`).
- Pagar dívida segue as mesmas regras de qualquer mudança: spec junto, docs no mesmo PR, gates verdes.
