# Criação e Receitas

> Status: Aprovado em direção, detalhes provisórios · Atualizado: 2026-12-20 · Camada: Economia · Prioridade: P1

## Resumo

Define como materiais coletados viram itens: estações de trabalho, receitas, cadeias de refino, qualidade do resultado, assinatura do artesão e progressão das lifeskills de transformação (refino, ferraria, alquimia, culinária e engenharia, que já existem em `character-skill-catalog.ts`). Liga a [coleta](lifeskills-e-coleta.md) ao [combate](combate-em-tempo-real.md) e à construção (`MEL-35`): as ferramentas e armas melhores saem daqui.

## Visão Geral

O jogador volta à praça com toras e minério. Na serraria transforma toras em tábuas; na fornalha, minério e carvão em lingotes; na forja, lingotes e tábuas num machado de ferro. O machado sai com qualidade que depende dos materiais e da habilidade dele, e leva o nome dele gravado. Com o machado de ferro ele já consegue cortar árvores raras.

## Fantasia do Jogador

"Eu faço as coisas que todo mundo usa. Um machado com meu nome vale mais porque eu sou bom nisso e uso madeira boa."

## Regras Detalhadas

### 1. Estações de trabalho

| Estação | Lifeskill | O que faz | Onde |
| :--- | :--- | :--- | :--- |
| Fogueira | culinária | assar carne e peixe, ferver água | portátil (montada com galhos e pedras), dura 10 min |
| Bancada simples | refino, ferraria | ferramentas de pedra, cordas, cestos | portátil |
| Serraria | refino | toras → tábuas, vigas | praça; casas depois (`MEL-35`) |
| Fornalha | refino | minério + carvão → lingote; madeira → carvão | praça |
| Forja e bigorna | ferraria | armas, armaduras, ferramentas de metal | praça |
| Curtume | refino | couro cru → couro curtido | praça |
| Tear | refino | fibras → corda, tecido | praça |
| Bancada de alquimia | alquimia | poções, antídotos, óleos, tinturas | praça |
| Cozinha | culinária | refeições com bônus | praça |
| Bancada de obra | engenharia | kits de estrutura (`MEL-35`) | praça; terreno do jogador |

Estações da praça são públicas e iguais para todos no começo. Com o `MEL-35`, jogadores constroem estações próprias de nível maior (bônus de qualidade).

### 2. Receitas

- Receita (`RecipeDef`, estática em `@covenant/shared`): id, estação, lifeskill, posto recomendado, tempo, entradas, saídas.
- **Entradas por categoria** sempre que possível ("qualquer tora", "qualquer lingote de ferro ou melhor"), para ter poucas receitas e deixar o material escolher o resultado. A espécie da madeira ou o metal mudam os atributos (carvalho: duro e pesado; salgueiro: flexível para arco; pinheiro: leve).
- **Saídas:** item e quantidade. Receitas de refino podem render mais de uma unidade (1 tora → 4 tábuas).
- **Descoberta:** receitas básicas já vêm conhecidas; as avançadas aparecem quando o posto da lifeskill chega ao recomendado ou ao ler um livro de receita (liga com a Biblioteca no futuro).

### 3. Cadeias de refino (primeira versão)

| Bruto | Estação | Refinado | Usado em |
| :--- | :--- | :--- | :--- |
| tora | serraria | tábua, viga | cabos, arcos, estruturas |
| madeira | fornalha | carvão | fundição |
| minério de cobre + estanho | fornalha | lingote de bronze | ferramentas e armas iniciais |
| minério de ferro + carvão | fornalha | lingote de ferro | ferramentas e armas médias |
| lingote de ferro + carvão (posto 40+) | fornalha | lingote de aço | ferramentas de aço (pedidas por ultra raros) |
| couro cru | curtume | couro curtido | armaduras leves, bolsas |
| capim, junco, fibra | tear | corda, tecido | arcos, roupas, construção |
| erva, cogumelo, seiva, resina | bancada de alquimia | reagente, óleo, tintura | poções, verniz, tingir roupas |
| carne, peixe, frutos | fogueira ou cozinha | refeições | fome, sede, bônus curtos |

### 4. Níveis de ferramenta (ligação com a coleta)

| Nível | Feita com | Libera (coleta) |
| :--- | :--- | :--- |
| Pedra | pedra + galho + corda, bancada simples | comum |
| Bronze | lingote de bronze + tábua | até incomum |
| Ferro | lingote de ferro + tábua | até raro |
| Aço | lingote de aço + tábua de madeira dura | até ultra raro |
| Obra-prima | aço, qualidade final 80 ou mais | lendário |

Coincide com a tabela de ferramenta mínima de [lifeskills-e-coleta.md](lifeskills-e-coleta.md) §4.

### 5. Qualidade, raridade e assinatura do resultado

- A **qualidade** do item sai da qualidade média das entradas, da habilidade, do nível da estação e de um pouco de sorte (fórmula abaixo).
- A **raridade** do item é a do material principal da receita (o de maior peso): um machado com lingote de aço comum é comum; com mithril ultra raro é ultra raro.
- **Sem falha que destrói material** no MVP: a criação sempre sai; a habilidade aparece na qualidade.
- **Obra-prima:** chance pequena, maior acima do posto recomendado, de somar +10 de qualidade e marcar o item com o nome do artesão em destaque.
- **Assinatura:** todo item único guarda quem o criou (personagem e nome), como o catálogo de skills já promete.

### 6. A ação de criar

1. O jogador fica a até 4 m da estação e escolhe a receita e as entradas (a interface sugere as de maior qualidade).
2. O cliente envia a intenção `craft:start` (receita, entradas, quantidade de vezes até 10). O servidor confere estação por perto, receita conhecida, materiais no inventário, espaço e peso para o resultado.
3. Os materiais de cada vez são reservados no começo daquela vez; afastar-se mais de 4 m ou entrar em combate cancela as vezes que faltam e devolve os materiais não usados.
4. No fim de cada vez: tira os materiais, cria o item, aplica XP (`applySkillTrainingAction`) e grava no Postgres imediatamente (regra de [itens-e-inventario.md](itens-e-inventario.md) §9).
5. Eventos: `craft:progress`, `craft:done` (item, qualidade, obra-prima), `craft:cancelled`.

> **Como está no código (2026-12-24, `MEL-46`):** primeira versão em duas fases, sem estado no processo. `craft:start` confere receita, alcance (posição autoritativa da conexão; fogueira e bancada simples são portáteis, as outras ficam num anel de 10 m em volta da praça) e materiais, e guarda a fila no Redis. Os materiais saem só no `craft:collect`, depois do tempo da fila, sempre os de maior qualidade (o cliente ainda não escolhe entradas). Se algo sumiu da mochila nesse meio tempo, a fila é descartada sem criar nada. A sorte e a obra-prima são sorteadas por item da fila; a mochila, a assinatura dos itens únicos e o XP (com cascata para as skills pai) entram numa transação só, protegida pela versão do inventário. Ainda não existem `craft:progress`, a interrupção por afastamento ou combate e o bônus das estações de jogador.

## Fórmulas

| Variável | Significado | Unidade | Faixa |
| :--- | :--- | :--- | :--- |
| `Q` | qualidade média das entradas, ponderada pelo peso de cada uma na receita | pontos | 1 a 100 |
| `S` | posto da lifeskill da receita | posto | 0 a 100 |
| `R` | posto recomendado da receita | posto | 0 a 70 |
| `e` | bônus da estação (praça 0, própria 2 a 5) | pontos | 0 a 5 |
| `d` | sorte, sorteada no servidor | pontos | −5 a +5 |
| `t0` | tempo base da receita | s | 2 a 30 |

- **Qualidade:** `q = clamp(1; 100; round(0,65 × Q + 0,3 × S + e + d))`
- **Chance de obra-prima:** `p = 0,005 + 0,0005 × max(0; S − R)`, no máximo 4%
- **Tempo:** `t = t0 × clamp(0,5; 2; 1 − 0,01 × (S − R))` (mesma regra da coleta)
- **XP:** `xp = 10 × (1 + r_t) × clamp(0,2; 1,5; 1 + (R − S) / 50)`, com `r_t` a posição da raridade do resultado (comum 0 a lendário 4)

**Exemplos nos extremos:**

- **Mestre com material perfeito** (`Q = 100`, `S = 100`, `e = 5`, `d = 0`): `q = 65 + 30 + 5 = 100`.
- **Novato com material perfeito** (`S = 0`, `e = 0`, `d = 0`): `q = 65` (Excelente). Material bom ajuda muito, mas não substitui a habilidade.
- **Mestre com material bruto** (`Q = 10`, `S = 100`, `e = 5`, `d = 0`): `q = 6,5 + 30 + 5 = 41,5 → 42` (Fino). Habilidade não substitui material.
- **Obra-prima de mestre numa receita de posto 25:** `p = 0,005 + 0,0005 × 75 = 4,25%`, limitada a 4%.

## Casos de Borda

- **Inventário cheio no fim:** o item vai para a bolsa de excesso ([itens-e-inventario.md](itens-e-inventario.md) §8).
- **Material gasto por outra ação durante a criação:** impossível, porque os materiais daquela vez ficam reservados.
- **Desconexão no meio:** a vez em andamento termina no servidor e o item fica no inventário; as vezes seguintes são canceladas.
- **Estação portátil some** (fogueira acabou): cancela as vezes que faltam.
- **Receita com entrada por categoria e materiais de qualidades diferentes:** `Q` usa a média ponderada dos que foram escolhidos.

## Dependências

- **Consome:** [itens e inventário](itens-e-inventario.md), [raridade e qualidade](raridade-e-qualidade.md), [lifeskills e coleta](lifeskills-e-coleta.md) (materiais e posto), progressão (`character-progression.ts`), presença em `/ws/world-sync`.
- **É consumido por:** [combate em tempo real](combate-em-tempo-real.md) (armas e armaduras), coleta (ferramentas), construção (`MEL-35`), economia e comércio (a escrever).

## Ajustes

Constantes em `@covenant/shared` (proposta: `CRAFT_RULES`, `RECIPE_DEFS`, `STATION_DEFS`).

| Ajuste | Valor | Faixa segura |
| :--- | ---: | :--- |
| Peso da qualidade das entradas | 0,65 | 0,5 a 0,75 |
| Peso do posto | 0,3 | 0,2 a 0,4 |
| Sorte | ±5 | ±2 a ±10 |
| Bônus máximo de estação | 5 | 3 a 10 |
| Obra-prima: base / por posto / teto | 0,5% / 0,05% / 4% | — |
| Bônus da obra-prima | +10 | +5 a +15 |
| Distância da estação | 4 m | 3 a 6 m |
| Vezes por fila | 10 | 5 a 20 |
| Duração da fogueira | 10 min | 5 a 20 min |

## Requisitos de Arte/Áudio/UI

- Janela de criação: lista de receitas da estação, entradas sugeridas, qualidade prevista em faixa (por exemplo, "Fino a Excelente"), tempo, barra de progresso e fila.
- Modelos das estações da praça entram no lote de modelos do fim; até lá, formas simples.
- Áudio por estação: serra, fole e martelo, água fervendo, borbulhar da alquimia.

## Critérios de Aceite

- **Dado** os exemplos de fórmula acima, **quando** calculados, **então** batem (unitário no shared).
- **Dado** um jogador a 6 m da forja, **quando** envia `craft:start`, **então** o servidor recusa (unitário).
- **Dado** uma fila de 5 vezes, **quando** o jogador se afasta depois da segunda, **então** recebe 2 itens e os materiais das outras 3 voltam (teste do gateway).
- **Dado** um item criado, **quando** se lê do Postgres, **então** tem qualidade, raridade e assinatura do artesão (teste da API).

## Questões em Aberto

- **Provisório:** sem falha que destrói material no MVP.
- **Provisório:** estações públicas e iguais na praça até o `MEL-35`.
- Livros de receita ligados à Biblioteca: entram junto com a economia ou depois?
