---
name: jogo-balanceamento
description: Use para checar balanceamento de combate, economia, progressão ou loot a partir das constantes e fórmulas do jogo, achando valores fora da faixa, estratégias dominantes e loops sem dreno.
---

# Checagem de Balanceamento

Adaptado do Claude Code Game Studios (MIT).

## 0. Dados suficientes?

Liste o que vai ler (constantes em `packages/shared/src`, seeds, GDD em `docs/design-de-jogo/`, telemetria `business_*`) e marque ENCONTRADO ou AUSENTE. Seção sem dados é **NÃO AVALIADO — SEM DADOS**. Nunca estime o que não existe e nunca dê "saudável" por falta de dados.

## 1. Domínio

Combate (DPS, tempo para matar, dano × resistência) · Economia (fontes e drenos de recurso, preços) · Progressão (curva de XP e poder, zonas mortas, picos) · Loot (raridade, tempo esperado, proteção de azar). Atributos do Covenant: physique, dexterity, stamina, magic, perception, willpower, handling; criação sem classe e prática de habilidade.

## 2. Alvos

Pegue as faixas pretendidas do GDD. Valor sem faixa declarada não é outlier: liste como "sem faixa declarada — não julgado".

## 3. Análise

- Compare cada valor com o alvo.
- Combate: alguma opção domina todas? Existe estado imortal?
- Economia: projete acúmulo no tempo; ache loops infinitos; drenos escalam com a geração? Item que nunca vale a compra?
- Progressão: tempo até o teto, platôs, saltos; atalhos de grind quebram o ritmo?
- Multiplayer: algum valor cria vantagem por latência ou por cliente (deve ser calculado na API)?

## 4. Relatório

```markdown
## Balanceamento: <sistema>
### Fontes lidas
### Saúde: CRÍTICO / ATENÇÃO / NÃO AVALIADO / SAUDÁVEL
### Outliers (valor | faixa | atual | problema)
### Estratégias degeneradas
### Progressão (tabela da curva)
### Recomendações (prioridade | problema | correção | impacto)
```

CRÍTICO = estratégia dominante, progressão travada ou loop sem dreno. Correções mudam constantes em `@covenant/shared` com teste unitário cobrindo a fórmula, e atualizam o GDD na mesma entrega.
