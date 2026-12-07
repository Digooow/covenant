---
name: jogo-revisao-design
description: Use para revisar um documento de design do jogo (GDD, spec rápida, proposta de mecânica) antes de implementar, checando completude, consistência e se dá para implementar e testar. Emite veredito.
---

# Revisão de Design

Adaptado do Claude Code Game Studios (MIT). Rode de preferência numa sessão que não escreveu o documento.

## 1. Carregue
O documento alvo, o índice `docs/design-de-jogo/00-indice-de-sistemas.md`, os GDDs das dependências e `docs/*/privado/` quando existir. Leia por seção.

## 2. Completude
Obrigatórias: Visão Geral, Regras Detalhadas, Casos de Borda, Dependências, Critérios de Aceite, e Fórmulas quando o sistema define números. Recomendadas: Fantasia do Jogador, Ajustes. Seção só com título ou `[A definir]` conta como ausente.

## 3. Consistência e implementabilidade
- As fórmulas produzem o comportamento descrito? Calcule pelo menos os extremos.
- Algum caso de borda contradiz a regra principal?
- Dependências batem nos dois sentidos?
- Um programador implementaria sem adivinhar? Aponte cada trecho vago.
- Cada critério de aceite é testável? "Fica equilibrado" não é critério: reescreva de forma mensurável.
- Conflita com mecânica existente, com o código em `@covenant/shared` ou com outro GDD? Cite linha e valor.
- Respeita o Covenant: servidor-autoritativo, validação Zod, sem estado em memória na API, paginação, orçamento de desempenho do `docs/11`, identidade Atlas.

## 4. Olhares especialistas (opcional, para sistemas grandes)
Aplique os pontos de vista dos agentes `designer-de-jogo`, `designer-de-sistemas`, `designer-de-economia`, `programador-de-rede` e `lider-de-qa` conforme o tema. Mostre discordâncias em vez de escondê-las.

## 5. Relatório
```markdown
## Revisão de Design: <documento>
### Completude: X/N seções obrigatórias
### Obrigatório antes de implementar
### Revisões recomendadas
### Divergências entre especialistas
### Sinal de escopo (cabe numa entrega pequena?)
### Veredito: APROVADO / PRECISA REVISÃO / REVISÃO GRANDE / NÃO AVALIADO
```
Se não houver documento ou dados suficientes, o veredito é **NÃO AVALIADO**, dizendo o que faltou. Nunca aprove por ausência de evidência.
