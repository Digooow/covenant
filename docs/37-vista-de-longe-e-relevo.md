# 37 — Vista de longe e relevo do planeta

> **Pedido do responsável (2026-12-22):** "eu quero saber como os jogos fazem aquelas vistas maravilhosas. Eu quero poder subir numa montanha e ver tudo lá em baixo. Pra isso ser possivel é obvio que precisa que os elementos continuem mantendo os detalhes e a beleza mesmo a longas distancias" e "também trabalhe na criação e na documentação de relevos. Preciso que o planeta seja parecido com a vida real. Com muitos relevos e alterações de alturas, buracos, canions, vales, planicies."
> **Complementa:** [doc 35](35-niveis-de-detalhe-por-distancia.md) (detalhe por distância, hoje todo ligado pela chave `WORLD_FULL_DETAIL`), [céu e clima real](design-de-jogo/ceu-e-clima-real.md) e [estações e duração real](design-de-jogo/estacoes-e-duracao-real.md) e [coerência entre bioma, relevo, clima e mares](design-de-jogo/coerencia-bioma-relevo-clima.md) (MEL-45, regras de onde cada bioma pode existir; este doc é a parte do relevo e da vista).
> **Regra desta fase:** nada volta a perder detalhe pela distância. Versão leve de árvore ou de terreno só volta quando estiver igual à de perto no tamanho em que aparece na tela, com aprovação do responsável vendo no jogo (§6).

---

## 1. Resumo para leigos

Os jogos com vistas bonitas (montanha, voo, horizonte) não desenham tudo no máximo até o fim. A vista fica bonita por quatro coisas, nesta ordem de peso:

1. **Relevo com silhueta forte:** serras, vales e planaltos com centenas de metros de altura. De longe o olho lê a forma do terreno, não a folha.
2. **Atmosfera:** o ar deixa o fundo mais claro e azulado com a distância. É isso que dá a sensação de quilômetros, e o fundo se funde com o céu sem borda.
3. **Luz e sombra:** sol baixo, encostas de sombra, sombra de nuvem no chão.
4. **Chão e água que mudam de verdade em escala grande:** manchas de floresta, campo, rocha e areia que seguem o relevo, e água que reflete o céu no horizonte.

## 2. Como estava (medido em `60b000d`, 2026-12-22)

| Ponto                   | Estado                                                                                                                                                           | Efeito nos prints a 3.526 m                                             |
| :---------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------- |
| Relevo                  | Terra sobe ~4 m da praia; montanha de bioma até ~26 m, cânion 10 m, vulcão 30 m ([`world-relief-field.ts`](../packages/shared/src/domain/world-relief-field.ts)) | De cima o mundo parece um mapa plano                                    |
| Mar                     | No máximo 0,75 m de fundo                                                                                                                                        | Água ciano chapada, igual em todo lugar                                 |
| Atmosfera               | Com tempo limpo a neblina fica desligada (`FOGMODE_NONE`), por decisão do MEL-59                                                                                 | Sem profundidade; a borda do terreno (~17 km) aparece seca contra o céu |
| Céu abaixo do horizonte | O shader escurece a cor do horizonte                                                                                                                             | Faixa marrom acima da curva do planeta                                  |
| Cor do chão de longe    | Pesos por vértice em células de 9 a 35 m, troca de bioma bem marcada                                                                                             | Manchas com borda em degrau, parecendo hexágonos                        |
| Altitude sincronizada   | `WORLD_MAX_ALTITUDE_M = 256`                                                                                                                                     | Serra mais alta que isso não cabe na posição válida do servidor         |

O mundo é um toro de ~10 × 10 km (2.304 × 2.672 hexágonos de 2,5 m). A curvatura visual usa raio estilizado de 60 km: do alto de 3,5 km o horizonte fica a ~20 km. Por isso as escalas do relevo abaixo são as de uma serra costeira real (como a Serra do Mar perto de Joinville), não as de uma cordilheira de 6 mil metros.

## 3. Plano em fases

| Fase | O quê                                                                                                                                    | Estado                                                                      |
| :--- | :--------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------- |
| A    | Atmosfera sempre ligada: névoa por distância que afina com a altitude, na cor do horizonte do céu; céu abaixo do horizonte igual à névoa | Feito na 1ª leva (§4)                                                       |
| B    | Relevo grande: serras, vales de rio, cânions, planaltos, planícies e dolinas (§5)                                                        | Feito na 1ª leva                                                            |
| C    | Água de longe: cor mais funda e reflexo do céu no horizonte                                                                              | Feito na 1ª leva (reflexo por ângulo); fundo real do mar fica para a fase E |
| D    | Cor do chão por pixel em escala grande (sem degrau de bioma), rocha nas encostas, neve no alto                                           | A fazer                                                                     |
| E    | Mar fundo (plataforma, talude), rios com água nos vales, lagos nas dolinas                                                               | A fazer                                                                     |
| F    | Sombra de longa distância (cascata) e sombra de nuvem no chão                                                                            | A fazer                                                                     |
| G    | Versões leves iguais à de perto (§6), só com aprovação                                                                                   | A propor                                                                    |

## 4. Atmosfera (fase A)

- **Onde:** [`world-aerial-haze.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-aerial-haze.model.ts) calcula densidade e cor; [`world-sky-effects.ts`](../apps/web/src/app/features/world-sandbox/services/world-sky-effects.ts) aplica a cada quadro.
- **Densidade:** com tempo limpo, visibilidade de ~22 km ao nível do chão (2% de contraste, a definição meteorológica). Ao subir, o ar fica mais fino: a densidade cai pela média da coluna de ar até a câmera (escala de altura de 1,5 km), com piso para o horizonte nunca ficar seco. Com neblina, chuva ou neve de verdade, vale a mais densa das duas.
- **Cor:** a do horizonte do céu na hora (dia azulado, sol baixo quente, noite escura), misturada com o cinza da neblina quando é o clima que manda.
- **Céu:** o domo recebe a mesma cor e pinta a faixa do horizonte e tudo abaixo dele com ela. Assim a borda do terreno some no céu sem linha e sem o marrom de antes.
- **Todos os materiais juntos:** é a mesma neblina exponencial que grama, copas, cartazes do horizonte, terreno e água já aplicam.

## 5. Catálogo de relevos

Cada relevo tem um gerador procedural no pacote compartilhado (API e navegador usam a mesma conta). O mundo continua fictício: nada de continentes reais.

### 5.1 Como as peças se juntam

`sampleSurfaceHeight` ([`world-terrain-surface.ts`](../packages/shared/src/domain/world-terrain-surface.ts)) soma, nesta ordem:

1. **Terra e mar** (`sampleNaturalHeight`): continentes e costa por ondas de baixa frequência.
2. **Detalhe fino** de 7 a 48 m (ondulação do chão).
3. **Relevo de bioma** ([`world-relief-field.ts`](../packages/shared/src/domain/world-relief-field.ts)): morrotes, terraços, dunas, ravinas, vulcões, poças do pântano.
4. **Relevo grande** ([`world-macro-relief.ts`](../packages/shared/src/domain/world-macro-relief.ts)), novo: serras, planaltos, vales, cânions e dolinas. **Não depende do bioma:** um campo de soerguimento decide onde nasce serra e um de aridez decide os planaltos. O clima e as leis dos biomas ([coerência](design-de-jogo/coerencia-bioma-relevo-clima.md)) leem `sampleMacroHeight` (altura antes dos detalhes do bioma) e `sampleLandform` ([`world-landform.ts`](../packages/shared/src/domain/world-landform.ts): mar, costa, planície, colinas, serra, planalto, vale, cânion ou dolina, com a inclinação), para pôr pedreira na serra e pântano na baixada.
5. **Praça plana** em volta do ponto de nascer (Joinville). O relevo grande some de 450 m a 1,4 km da praça, então a cidade fica na baixada, como a real.

### 5.2 Lista

Legenda da fase: **1** = já gerado na 1ª leva; **2** = próxima leva; **3** = depois.

| Relevo                          | Como é gerado                                                                                               | Onde aparece                                                                                                 | Escala real            | Escala no Covenant                        |            Fase            |
| :------------------------------ | :---------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- | :--------------------- | :---------------------------------------- | :------------------------: |
| Cadeia de montanhas (serra)     | Cristas multifractais em 4 oitavas, 3,2 km a 320 m, com dobra de domínio para alongar                       | Onde o campo de soerguimento é alto; a coerência de biomas põe pedreira, vulcânico e floresta de encosta ali | 500 a 3.000 m          | Picos de 600 a ~1.100 m                   |             1              |
| Pico e cume                     | Topo das cristas do ruído                                                                                   | Dentro das serras                                                                                            | —                      | Pontas da serra                           |             1              |
| Encosta e escarpa               | Inclinação natural do ruído; rocha automática acima de ~27°                                                 | Bordas de serras e planaltos                                                                                 | —                      | —                                         |             1              |
| Contraforte e colinas           | Ruído suave 900 e 380 m, até ~90 m                                                                          | Volta das serras, campo e bosque                                                                             | 50 a 300 m             | 20 a 90 m                                 |             1              |
| Morros e morrotes               | Já existia (`hills`), 5 m                                                                                   | Campo, floresta                                                                                              | 10 a 50 m              | até ~5 m                                  |             já             |
| Planalto e mesa                 | Máscara de ruído com borda estreita: topo plano a ~220 m e paredão em volta                                 | Clima quente e seco (deserto, planície seca)                                                                 | 200 a 1.000 m          | ~220 m com paredão                        |             1              |
| Chapada                         | Planalto grande com topo levemente ondulado                                                                 | Mesmo lugar do planalto, células grandes                                                                     | —                      | —                                         |             1              |
| Cânion                          | Linha de nível de um ruído (como um rio antigo) cortando com degraus                                        | Dentro dos planaltos secos                                                                                   | 100 a 1.800 m          | até ~160 m, paredes em degraus de 22 m    |             1              |
| Vale de rio                     | Linha de nível de outro ruído; o relevo grande cai a quase zero no fundo, em V na serra e aberto na baixada | Em todo o mundo                                                                                              | 50 a 1.000 m           | Corta serras e planaltos de ponta a ponta |             1              |
| Garganta e desfiladeiro         | Vale de rio passando dentro da serra (V estreito e fundo)                                                   | Onde vale cruza serra                                                                                        | —                      | —                                         |             1              |
| Ravina                          | Já existia (`ravine`), 3 m                                                                                  | Campo, planície                                                                                              | 2 a 30 m               | até 3 m                                   |             já             |
| Planície                        | Aspereza baixa: o relevo grande some, sobra só o detalhe fino                                               | Capim alto, pântano, campo de baixada                                                                        | —                      | Quase plana                               |             1              |
| Baixada e várzea                | Planície perto de rio e mar                                                                                 | Costa, fundo de vale                                                                                         | —                      | —                                         |             1              |
| Dolina (buraco)                 | Funil circular sorteado em células de 900 m                                                                 | Mais nos contrafortes rochosos (calcário), raro no resto                                                     | 10 a 600 m             | 30 a 140 m de largura, até ~40 m de fundo |             1              |
| Cratera de vulcão               | Já existia (`volcano`), cone 30 m                                                                           | Vulcânico                                                                                                    | —                      | Cone de 30 m; aumentar na fase 2          |             2              |
| Vulcão grande                   | Cone de 400 a 800 m com cratera, sobre a serra                                                              | Vulcânico                                                                                                    | 1 a 6 km               | —                                         |             2              |
| Terraços                        | Já existia (`terraces`), degraus de 2,4 m                                                                   | Pedreira                                                                                                     | —                      | —                                         |             já             |
| Dunas                           | Já existia (`dunes`), 1,6 m                                                                                 | Deserto                                                                                                      | 2 a 300 m              | Aumentar para 10 a 40 m                   |             2              |
| Falha e escarpa de falha        | Degrau ao longo de uma linha de nível, um lado mais alto                                                    | Serras                                                                                                       | 10 a 1.000 m           | —                                         |             2              |
| Erosão térmica (tálus)          | Suaviza encostas acima do ângulo de repouso e junta material no pé                                          | Toda encosta                                                                                                 | —                      | —                                         | 3 (precisa de pré-cálculo) |
| Erosão hidráulica               | Simulação de gotas que cavam sulcos e depositam leques                                                      | Toda encosta                                                                                                 | —                      | —                                         | 3 (pré-cálculo por região) |
| Leque aluvial e delta           | Depósito no pé da serra e na foz                                                                            | Saída dos vales                                                                                              | —                      | —                                         |             3              |
| Lago e lagoa                    | Água no fundo de dolinas e vales fechados                                                                   | —                                                                                                            | —                      | —                                         |  3 (nível de água local)   |
| Rio com água                    | Água no fundo do vale descendo até o mar                                                                    | —                                                                                                            | —                      | —                                         |             3              |
| Cachoeira                       | Rio caindo num degrau de falha ou paredão                                                                   | —                                                                                                            | —                      | —                                         |             3              |
| Fiorde                          | Vale de rio que chega ao mar entre paredões                                                                 | Costa de serra                                                                                               | —                      | —                                         |             3              |
| Falésia e costão                | Serra que encosta no mar                                                                                    | Costa                                                                                                        | 10 a 300 m             | Já aparece onde a serra toca a costa      |             1              |
| Praia e restinga                | Areia nos primeiros centímetros acima do mar (já existe)                                                    | Costa baixa                                                                                                  | —                      | —                                         |             já             |
| Ilha                            | Terra isolada pelo ruído de continentes (já existe)                                                         | Mar                                                                                                          | —                      | —                                         |             já             |
| Plataforma continental e talude | Mar raso perto da costa e queda para o fundo                                                                | Mar                                                                                                          | 0 a 200 m, depois 4 km | Hoje 0,75 m; fase E                       |             3              |
| Fossa oceânica                  | Corte fundo no mar                                                                                          | Mar                                                                                                          | até 11 km              | —                                         |             3              |
| Caverna e arco de pedra         | Não dá com mapa de altura; precisa de malha própria                                                         | —                                                                                                            | —                      | —                                         |             3              |
| Geleira e neve eterna           | Cor e acúmulo acima de uma altitude, ligada às estações reais                                               | Picos                                                                                                        | —                      | Linha de neve na fase D                   |             3              |

### 5.3 Números da 1ª leva

Tudo em `MACRO_RELIEF` ([`world-macro-relief.ts`](../packages/shared/src/domain/world-macro-relief.ts)). Os valores são o primeiro chute para a vista; o responsável ajusta vendo no jogo.

- **Serra:** máscara pelo campo de soerguimento de 0,52 a 0,82; picos até ~1.100 m.
- **Planalto:** onde o campo de aridez passa de 0,55; ruído de 2,6 km, borda de 4% da célula (~100 m de paredão para 220 m de altura).
- **Vale:** linha de nível de um ruído de 2,2 km; fundo de 70 m e paredes de 450 m de largura.
- **Cânion:** só dentro do planalto; 18 m de fundo plano, paredes de 40 m, até 160 m de profundidade em degraus de 22 m.
- **Dolina:** 22% das células de 900 m (até 60% nos contrafortes rochosos), raio de 15 a 70 m.
- **Altitude máxima sincronizada:** `WORLD_MAX_ALTITUDE_M` subiu de 256 para 9.000 m (voo até milhares de metros e serras de 1 km).

## 6. Versões leves (fase G, só com aprovação)

Quando o mapa inteiro estiver bonito, a placa de vídeo vai pesar. A proposta, para depois:

- **Cartaz com relevo (impostor com normal e profundidade):** a árvore de longe é uma foto tirada de 8 a 16 ângulos, com mapa de normal e de profundidade, para receber a mesma luz e sombra da árvore de perto.
- **Agrupamento por região (HLOD):** de longe, cada região de floresta vira uma malha só com a cor média das copas, trocando quando a árvore ocupa menos de 2 a 3 pixels.
- **Teste de aprovação:** print de perto e de longe lado a lado, na mesma hora do dia; a versão leve só entra se o responsável não souber dizer qual é qual.

## 7. O que não foi visto na nuvem

A nuvem não abre o jogo no navegador. Ficam para conferir no PC: a vista do alto de uma serra, a névoa no nascer e no pôr do sol, a costa com falésia, a praça plana em Joinville e o FPS com o relevo novo.
