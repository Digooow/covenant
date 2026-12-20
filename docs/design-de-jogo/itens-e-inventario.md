# Itens e Inventário

> Status: Aprovado em direção, detalhes provisórios · Atualizado: 2026-12-20 · Camada: Economia · Prioridade: P1

## Resumo

Define o que é um item no Covenant, como o personagem carrega, equipa, empilha, gasta e guarda itens, e como o servidor mantém tudo isso sem duplicar nem perder nada. É a base que faltava para a [coleta](lifeskills-e-coleta.md), a [raridade e qualidade](raridade-e-qualidade.md), a [criação](criacao-e-receitas.md), o loot do [combate em tempo real](combate-em-tempo-real.md) e a construção (`MEL-35`).

## Visão Geral

O jogador abre a mochila (tecla `I`, que a HUD já tem) e vê seus materiais empilhados por qualidade, suas ferramentas e armas com durabilidade, comida e poções. Arrasta o machado para a hotbar (8 espaços, já existe) e o equipa com a tecla do número. Se carregar peso demais, anda mais devagar. Na praça há um baú pessoal para guardar o que não quer levar.

## Fantasia do Jogador

"O que eu carrego é meu e conta: o machado que eu forjei, a madeira rara que eu cortei, a comida para a viagem. Escolho o que levar."

## Regras Detalhadas

### 1. O que já existe no código

| Peça | Onde | O que faz hoje |
| :--- | :--- | :--- |
| Kit inicial | `CharacterStarterItem` e `SHARED_SURVIVAL_KIT` em `character-presets.ts` | itens fixos por origem (roupa, cantil, ração, ferramenta), com categoria `outfit`, `survival` ou `tool`, peso e durabilidade máxima. Não é salvo no banco: sai da origem do personagem |
| Capacidade de carga | `computeCharacterDerivedVitals` em `character-rules.ts` | `20 + 3,5 × FIS + 1,2 × STA` kg |
| Fome, sede e cansaço | colunas `hungerCurrent`, `thirstCurrent`, `fatigueCurrent` do `Character` | existem, sem item que mexa nelas |
| HUD | `sandbox-hud.models.ts` | hotbar de 8 espaços, janela de inventário e diário (`I`, `J`), item com nome, categoria, quantidade e peso |

O inventário de verdade (salvo no servidor) ainda não existe. Este GDD o define.

### 2. Tipos de item

| Categoria | Exemplos | Empilha? | Qualidade | Durabilidade |
| :--- | :--- | :---: | :---: | :---: |
| Material bruto | tora, minério, erva, cogumelo, couro cru, peixe | sim | sim | não |
| Material refinado | tábua, lingote, couro curtido, tecido, corda, reagente | sim | sim | não |
| Ferramenta | machado, picareta, pá, faca de coleta, vara de pesca, balde de seiva | não | sim | sim |
| Arma | espada, arco, adaga, cajado | não | sim | sim |
| Vestimenta e armadura | roupa, elmo, peitoral, botas, luvas | não | sim | sim |
| Consumível | comida, bebida, poção, ração | sim | sim | estraga (comida) |
| Semente | sementes coletadas | sim | sim | não |
| Especial | chave, mapa, peça de missão | depende | não | não |
| Estrutura (com o `MEL-35`) | kit de cerca, fundação, oficina | sim | sim | não |

O kit inicial atual passa a ser os primeiros itens do inventário real, criados uma vez quando o personagem nasce (a categoria `outfit` vira vestimenta, `survival` vira consumível, `tool` vira ferramenta).

### 3. Definição e instância

- **Definição do item** (`ItemDef`, estática em `@covenant/shared`): id, nome, categoria, peso, pilha máxima, raridade base, slot de equipamento, atributos base, durabilidade máxima, de onde vem (material de qual espécie ou receita).
- **Pilha** (materiais, consumíveis, sementes): `definição + faixa de qualidade + quantidade + qualidade média`.
- **Instância única** (ferramentas, armas, vestimentas): id próprio, qualidade, durabilidade atual, atributos finais, quem criou (assinatura do artesão, já prevista no catálogo de skills: "itens assinados").

### 4. Empilhar por faixa de qualidade

Materiais empilham por **definição + faixa de qualidade** (Bruto, Bom, Fino, Excelente, Primoroso, Perfeito, de [raridade-e-qualidade.md](raridade-e-qualidade.md) §4). Dentro da pilha guarda-se a **qualidade média ponderada**. Assim o jogador tem no máximo 6 pilhas de "tora de carvalho", não 100.

### 5. Mochila, peso e equipamento

- **Mochila:** 40 espaços. Cada pilha ou instância ocupa 1 espaço.
- **Peso:** a soma dos pesos conta contra a capacidade de carga que já existe. Acima de 100% o personagem anda mais devagar; acima de 150% não corre, não esquiva e não coleta.
- **Hotbar:** 8 atalhos que apontam para itens da mochila (não são espaços extras). O item do atalho ativo fica na mão.
- **Equipamento:** cabeça, tronco, pernas, pés, mãos, mão principal, mão secundária e costas. A mochila de costas pode aumentar os espaços (+10 a +30) mais tarde.
- **Baú da praça:** 100 espaços por personagem, sem limite de peso, só acessível na praça. Casas (`MEL-35`) terão baús próprios.

### 6. Durabilidade e reparo

- Ferramenta perde 1 ponto por coleta; arma perde 1 por golpe que acerta; armadura perde 1 por golpe recebido.
- Em 0 o item **quebra mas não some**: não funciona até ser reparado.
- Reparo na bancada certa, com parte dos materiais da receita. Cada reparo tira 5% da durabilidade máxima, para que itens velhos acabem sendo trocados.

### 7. Comida, bebida e estragar

- Comida e bebida recuperam fome e sede (campos que já existem) e podem dar um bônus curto (da [criação](criacao-e-receitas.md), culinária).
- Comida crua estraga: perde qualidade com o tempo no inventário (peixe e carne em horas de jogo; ração seca quase não estraga). Comida com qualidade 0 vira "estragada" e faz mal se comida.

### 8. Loot e morte

- **Loot de criatura:** cada jogador que causou dano recebe seu próprio sorteio, direto no inventário (sem item caído no chão no MVP, para o servidor não precisar guardar itens soltos no mundo). Regra de participação do [loop principal](loop-principal.md).
- **Mochila cheia:** o loot vai para uma "bolsa de excesso" que guarda até 10 entradas por 10 minutos; depois disso some.
- **Morte:** no MVP não perde itens (decisão provisória do [combate](combate-em-tempo-real.md)); só a durabilidade do equipamento cai 10%.

### 9. Autoridade e persistência

- Toda mudança de inventário acontece no servidor: coleta, loot, criação, consumo, equipar, mover para o baú, descartar. O cliente só envia intenção.
- **Cópia quente no Redis** por personagem enquanto ele está no mundo; **gravação no Postgres** a cada 30 s em lote, ao sair do mundo e imediatamente para itens raros ou melhores, para criação e para trocas. Isso equilibra segurança contra perda e o consumo do Neon (`MEL-42`).
- Cada inventário tem um número de **versão**. Toda mudança confere a versão (controle otimista), para duas ações ao mesmo tempo nunca duplicarem um item.
- Cada gravação no Postgres leva um `OutboxEvent` na mesma transação (padrão do projeto).

## Fórmulas

| Variável | Significado | Unidade | Faixa |
| :--- | :--- | :--- | :--- |
| `cap` | capacidade de carga (`20 + 3,5 × FIS + 1,2 × STA`, já existe) | kg | 43,5 (5/5) a ~200 |
| `carga` | soma dos pesos da mochila e do equipamento | kg | 0 a — |
| `v0` | velocidade normal | m/s | — |
| `q1, n1`, `q2, n2` | qualidade e quantidade da pilha e do que entra | pontos, unidades | — |
| `Dmax` | durabilidade máxima | pontos | 15 a 500 |
| `k` | número de reparos já feitos | — | 0 a — |

- **Velocidade com peso:** `v = v0 × clamp(0,5; 1; 1 − 2 × (carga / cap − 1))`
- **Qualidade média da pilha:** `q = round((q1 × n1 + q2 × n2) / (n1 + n2))`
- **Durabilidade máxima após reparos:** `Dmax_k = round(Dmax × 0,95^k)`

**Exemplos nos extremos:**

- Personagem novo (`FIS 5`, `STA 5`): `cap = 43,5 kg`. Com 50 kg: `v = v0 × (1 − 2 × 0,149) = 0,70 × v0`. Com 65,3 kg ou mais (150%): não corre nem coleta.
- Pilha de 10 toras de qualidade 30 (faixa Bom) recebe 5 de qualidade 40 (também Bom): `q = round((300 + 200) / 15) = 33`.
- Machado com `Dmax = 120` reparado 5 vezes: `Dmax = round(120 × 0,774) = 93`.

## Casos de Borda

- **Duas ações ao mesmo tempo no mesmo item** (equipar e descartar): a segunda falha pela versão e o cliente recebe o estado novo.
- **Desconexão:** a cópia do Redis vale; a gravação pendente vai ao Postgres ao expirar a sessão do mundo. Itens raros já estavam gravados.
- **Queda do servidor antes da gravação em lote:** perde-se no máximo 30 s de materiais comuns; raros, criação e trocas nunca se perdem.
- **Item com definição removida numa atualização:** vira "item antigo" com o mesmo peso e pode ser vendido ou descartado; nunca some sozinho.
- **Valores extremos:** quantidade nunca negativa nem acima da pilha máxima; peso nunca negativo.

## Dependências

- **Consome:** atributos e vitais (`character-rules.ts`), kit inicial (`character-presets.ts`), qualidade e raridade ([raridade-e-qualidade.md](raridade-e-qualidade.md)).
- **É consumido por:** [lifeskills e coleta](lifeskills-e-coleta.md), [criação e receitas](criacao-e-receitas.md), [combate em tempo real](combate-em-tempo-real.md) (arma, armadura, loot), construção (`MEL-35`), HUD (`MEL-25`), economia e comércio (a escrever).

## Ajustes

Constantes em `@covenant/shared` (proposta: `INVENTORY_RULES`, `ITEM_DEFS`).

| Ajuste | Valor | Faixa segura |
| :--- | ---: | :--- |
| Espaços da mochila | 40 | 30 a 60 |
| Espaços do baú da praça | 100 | 60 a 200 |
| Pilha máxima de material | 100 | 50 a 999 |
| Limite de peso para não correr | 150% | 125% a 175% |
| Intervalo da gravação em lote | 30 s | 10 a 60 s |
| Perda de durabilidade ao morrer | 10% | 0% a 25% |
| Perda de durabilidade máxima por reparo | 5% | 2% a 10% |
| Validade da bolsa de excesso | 10 min | 5 a 30 min |

## Requisitos de Arte/Áudio/UI

- Janela de inventário com grade de 40 espaços, abas de mochila e equipamento, peso atual e máximo, e moldura de cor por raridade (ver `arte-ui-hud-game` e o painel previsto no `MEL-25`).
- Dica do item: nome, raridade em texto, qualidade (número e faixa), durabilidade, peso, quem criou.
- Ícones de item em lote, no fim (mesma ordem do responsável: modelos e arte por último). Até lá, ícones simples por categoria.

## Critérios de Aceite

- **Dado** um personagem novo, **quando** é criado, **então** o kit da origem aparece no inventário salvo (teste da API).
- **Dado** duas pilhas da mesma faixa, **quando** se juntam, **então** a qualidade é a média ponderada arredondada (unitário).
- **Dado** carga acima de 150% da capacidade, **quando** o jogador tenta coletar, **então** o servidor recusa (unitário).
- **Dado** duas requisições simultâneas sobre o mesmo item, **quando** chegam ao servidor, **então** só uma é aplicada (teste de concorrência).
- **Dado** um item raro coletado, **quando** o servidor confirma, **então** ele já está gravado no Postgres antes da resposta (teste da API).

## Questões em Aberto

- **Provisório:** mochila de 40 espaços e baú de 100 na praça.
- **Provisório:** sem item caído no chão no MVP (loot vai direto para quem participou).
- Troca entre jogadores e mercado: no GDD de economia, a escrever.
