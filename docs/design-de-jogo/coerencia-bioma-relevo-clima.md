# Coerência entre Bioma, Relevo, Clima e Mares

> Status: Aprovado (planeta de 200 × 200 km escolhido em 2026-12-23) · Atualizado: 2026-12-23 · Camada: Mundo · Prioridade: Alta · Backlog: `MEL-45` (gerador v2)

## Resumo

Regras que decidem **qual bioma pode existir em cada lugar** do mundo procedural, a partir do relevo, da altitude, da temperatura, da chuva, da distância do mar e da água. É o "livro de leis" do gerador: nada de floresta no deserto, nada de mata densa sobre lava nova, nada de planta tropical na geleira, praia só no litoral, rio sempre descendo para o mar ou para um lago. Complementa [biomas-e-ecologia.md](biomas-e-ecologia.md) (o que existe dentro de cada bioma), o [catálogo de relevo](catalogo-de-relevo-e-estruturas.md) e o doc de relevos e vistas de longe (doc 36, da tarefa da vista da montanha). Cada regra aqui vira dado tipado e teste automático.

## Visão Geral

Na Terra, o bioma é consequência: o relevo e a latitude decidem a temperatura; o vento, o mar e as montanhas decidem a chuva; temperatura e chuva decidem a vegetação ([diagrama de Whittaker](https://en.wikipedia.org/wiki/Biome)). O gerador do Covenant passa a seguir a mesma ordem:

```text
relevo macro (sem bioma) ──► clima (temperatura + umidade) ──► bioma ──► micro-relevo do bioma
     │                              ▲                                    (dunas, poças, cone do vulcão)
     └── mar, rios, lagos ──────────┘
```

**Hoje é ao contrário:** o bioma sai de três ruídos (umidade, aspereza, calor) sem saber a altitude, a latitude nem o mar (`BIOME_CLIMATE` em `world-biome-field.ts`), e o relevo é que obedece ao bioma (`applyBiomeRelief` em `world-relief-field.ts`). Por isso um deserto pode aparecer colado a um pântano, ou uma montanha surgir só porque o ruído sorteou "pedreira". Este doc corrige a ordem.

## Fantasia do Jogador

"Se eu subo a serra, o ar esfria e a mata vira campo de altitude e depois neve. Se eu desço para o litoral, encontro restinga, praia e mangue. Atrás da cordilheira, onde a chuva não chega, começa o deserto. Tudo faz sentido sem eu precisar de mapa."

## Regras Detalhadas

### 1. Os campos que decidem o bioma

Todos são funções puras de `(semente, posição)`, periódicas e iguais no cliente e no servidor.

| Campo                        | De onde vem                                                                                  | Unidade                |
| :--------------------------- | :------------------------------------------------------------------------------------------- | :--------------------- |
| **Altitude** `h`             | relevo macro sem bioma (função da tarefa de relevos; até ela existir, `sampleNaturalHeight`) | m acima do mar         |
| **Inclinação** `s`           | diferença de altura entre vizinhos do relevo macro                                           | graus                  |
| **Forma do relevo**          | montanha, planalto, planície, vale, cânion, costa etc. (§4), também do relevo macro          | categoria              |
| **Latitude** `φ`             | `earthCoordinatesAt` (já existe, usado pelo céu e pelas estações)                            | °                      |
| **Temperatura** `T`          | latitude + altitude (§2)                                                                     | °C média anual de jogo |
| **Umidade** `U`              | ruído largo + faixas de circulação + mar + sombra de chuva + rios (§3)                       | 0 a 1                  |
| **Distância do mar** `d_mar` | grade grossa da hidrologia (`world-hydrology.<mapa>.bin`, gerador §4); até lá, busca local   | m                      |
| **Água**                     | rio, lago, nascente, lençol raso (hidrologia)                                                | categoria e distância  |
| **Vulcanismo** `V`           | campos vulcânicos (pontos quentes) do relevo macro                                           | 0 a 1                  |

A latitude é a mesma que já escolhe a estação real de cada ponto ([estacoes-e-duracao-real.md](estacoes-e-duracao-real.md)). Assim o bioma e a estação concordam: um ponto na faixa polar do mapa tem inverno de meses **e** tundra; um ponto equatorial tem estação chuvosa e seca **e** selva ou savana.

Escala do mapa atual: o eixo norte–sul (~10 km) cobre os 180° de latitude, ou seja, **~56 m por grau**. O equador fica ~1,5 km ao norte da praça (Joinville, −26,3°); o trópico de Capricórnio passa só ~160 m ao norte dela.

### 2. Temperatura

`T = T_lat(φ) − g × h`

| Latitude (módulo) | `T_lat` (média anual real ao nível do mar) | Zona           |
| ----------------: | -----------------------------------------: | :------------- |
|                0° |                                      27 °C | equatorial     |
|               10° |                                      26 °C | tropical       |
|               20° |                                      24 °C | tropical       |
|               30° |                                      19 °C | subtropical    |
|               40° |                                      13 °C | temperada      |
|               50° |                                       6 °C | temperada fria |
|               60° |                                      −1 °C | boreal         |
|               70° |                                     −10 °C | subpolar       |
|               80° |                                     −20 °C | polar          |
|               90° |                                     −27 °C | polar          |

Valores arredondados da média anual por latitude da Terra; entre as linhas, interpolação linear.

- `g` é a queda com a altitude. No mundo real é **6,5 °C a cada 1.000 m**. Com os picos de ~1.100 m do relevo macro atual (doc 37), o valor de jogo é 0,012 °C/m (um pico de 1.100 m esfria 13 °C); volta a 0,0065 quando as serras chegarem a 3 ou 4 km (§12).
- **Linha de árvores** (acima dela não há mata): onde `T < 2 °C`. **Linha de neve permanente:** onde `T < −10 °C`. As duas saem da fórmula, então sobem no equador e descem perto dos polos, como na Terra.

### 3. Umidade

`U = clamp(0; 1; U_ruído + U_faixa(φ) + U_mar + U_relevo + U_água)`

| Parcela    | Regra                                                                                                                                                                                                                                                           | Faixa         |
| :--------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------ |
| `U_ruído`  | ruído periódico de 2 a 4 km (a camada de umidade que já existe)                                                                                                                                                                                                 | 0,25 a 0,75   |
| `U_faixa`  | circulação real da atmosfera: zona de convergência equatorial chuvosa (0° a 10°: +0,25), cinturão seco subtropical (18° a 32°: −0,30, onde ficam Saara, Atacama, Austrália central), ventos de oeste úmidos (40° a 60°: +0,10), polo seco (acima de 70°: −0,20) | −0,30 a +0,25 |
| `U_mar`    | perto do mar é mais úmido: `+0,25 × exp(−d_mar / 600 m)`, dobrado na costa que recebe o vento                                                                                                                                                                   | 0 a +0,5      |
| `U_relevo` | **sombra de chuva:** anda 1,5 km contra o vento dominante; se houver serra mais alta que o ponto no caminho, até −0,40. **Encosta de barlavento** (o vento sobe a serra): até +0,15                                                                             | −0,40 a +0,15 |
| `U_água`   | até 60 m de rio ou lago: +0,30 (vira mata ciliar, várzea ou oásis)                                                                                                                                                                                              | 0 a +0,30     |

**Vento dominante** por faixa de latitude (média do clima, não o vento do momento, que continua vindo do clima real): de leste entre 0° e 30° (alísios), de oeste entre 30° e 60°, de leste acima de 60°. É ele que decide de que lado da serra fica a sombra de chuva.

### 4. Tabela principal: onde cada bioma pode existir

Biomas da fase 1 (já no código) e os novos (★). Os ids do código não mudam. "Nunca" vira teste automático (§9).

| Bioma                                         | Temperatura `T`          | Umidade `U` | Altitude e relevo onde aparece                                                                                                                                  | Nunca aparece                                                                                         |
| :-------------------------------------------- | :----------------------- | :---------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------- |
| `floresta` (temperada e mista)                | 4 a 20 °C                | 0,60 a 1    | planícies, colinas, encostas até a linha de árvores, vales úmidos                                                                                               | acima da linha de árvores; com `U < 0,45`; sobre lava nova; em duna                                   |
| `bosque` (mata aberta)                        | 4 a 22 °C                | 0,55 a 0,80 | colinas, bordas de mata, terraços de rio                                                                                                                        | acima da linha de árvores; `U < 0,35`                                                                 |
| `campo`                                       | 2 a 24 °C                | 0,25 a 0,45 | planícies, colinas, planaltos                                                                                                                                   | inclinação > 40°; `U < 0,2`                                                                           |
| `campoFlorido`                                | 10 a 24 °C               | 0,45 a 0,60 | clareiras e planícies abertas, encostas de sol (entre o campo seco e o bosque)                                                                                  | inclinação > 35°; frio < 10 °C                                                                        |
| `planicie` (estepe)                           | −2 a 22 °C               | 0,15 a 0,40 | planícies e planaltos secos, sotavento de serras                                                                                                                | `U > 0,5`; encosta forte                                                                              |
| `capimAlto` (savana e cerrado)                | 18 a 30 °C               | 0,30 a 0,60 | planaltos, chapadas, planícies tropicais com estação seca                                                                                                       | `T < 16 °C`; neve                                                                                     |
| `pantano`                                     | −2 a 30 °C               | 0,75 a 1    | baixada plana (inclinação < 3°), até 1,5 m acima da água vizinha, várzea, delta, beira de lago                                                                  | encosta; topo de serra; qualquer lugar com `U < 0,6`; vizinho de deserto                              |
| `pedreira` (rochoso)                          | qualquer acima de −10 °C | qualquer    | inclinação > 40° (rocha exposta: acima disso o solo não fica; mata ainda cobre encostas de até ~50°), paredões, cristas, inselbergs, bordas de chapada e cânion | planície plana; dentro de pântano                                                                     |
| `deserto`                                     | 8 a 32 °C                | 0 a 0,18    | cinturão seco subtropical, sotavento de serra, bacias fechadas, interior longe do mar                                                                           | `U > 0,25`; vizinho de pântano, selva ou mangue; acima da linha de neve                               |
| `vulcanico`                                   | qualquer                 | qualquer    | só dentro de campo vulcânico (`V > 0,5`): cone, cratera, caldeira, campo de lava                                                                                | fora de campo vulcânico; floresta densa sobre lava nova (só a lava velha e úmida ganha mata pioneira) |
| ★ `selva` (floresta tropical úmida)           | 21 a 30 °C               | 0,72 a 1    | planícies e encostas tropicais, vales úmidos, barlavento de serras                                                                                              | `T < 18 °C`; acima da linha de árvores; `U < 0,6`                                                     |
| ★ `mataSeca` (caatinga e floresta seca)       | 20 a 32 °C               | 0,20 a 0,40 | planícies e depressões tropicais com longa estação seca                                                                                                         | `T < 16 °C`; `U > 0,5`                                                                                |
| ★ `araucaria` (mata de araucária)             | 11 a 18 °C               | 0,60 a 1    | planaltos e serras subtropicais (a partir de ~300 m reais)                                                                                                      | planície costeira; `T > 20 °C`; trópico quente                                                        |
| ★ `taiga` (floresta boreal de coníferas)      | −6 a 4 °C                | 0,35 a 1    | planícies e encostas frias até a linha de árvores                                                                                                               | `T > 6 °C`; acima da linha de árvores                                                                 |
| ★ `tundra`                                    | −14 a −2 °C              | 0 a 1       | planícies frias, acima da linha de árvores nas serras                                                                                                           | `T > 2 °C`; árvore alta                                                                               |
| ★ `campoAltitude` (campo de altitude, páramo) | −2 a 10 °C               | 0,35 a 1    | topos de serra e planaltos altos acima da linha de árvores, em latitude baixa ou média (só onde a altitude esfriou o ar pelo menos 6 °C)                        | planície baixa; `T > 12 °C`                                                                           |
| ★ `geleira` (neve e gelo)                     | abaixo de −10 °C         | qualquer    | calotas polares, picos acima da linha de neve, vales em U frios, fiordes                                                                                        | `T > −8 °C`; qualquer planta além de líquen                                                           |
| ★ `praia`                                     | acima de −2 °C           | qualquer    | litoral baixo: até 30 m do mar, até 2 m de altitude, inclinação < 8°                                                                                            | longe do mar; costa alta e íngreme (vira costão)                                                      |
| ★ `restinga`                                  | 14 a 30 °C               | 0,30 a 1    | atrás da praia, de 30 a 120 m do mar, até 8 m de altitude, chão de areia                                                                                        | longe do mar; serra                                                                                   |
| ★ `mangue`                                    | 20 a 30 °C               | 0,50 a 1    | costa tropical abrigada (baía, enseada, estuário, delta), 0 a 1,5 m de altitude, água salobra                                                                   | fora dos trópicos; costa exposta e íngreme; água doce longe do mar                                    |

Notas:

- Quando duas linhas valem no mesmo ponto, vence a que tem o ponto mais perto do centro da sua faixa (como o `BIOME_CLIMATE` faz hoje). As faixas se sobrepõem de propósito: é isso que gera transições.
- **Mata ciliar** continua como faixa (10 a 60 m ao longo de rios em qualquer bioma com `T > 2 °C`), não como bioma. No deserto ela vira oásis e galeria de palmeiras.
- **Praça e faixa calma de spawn** continuam `campo` plano, como hoje.

### 5. Chão, rocha, água, fauna e recursos por raridade

Raridades de [raridade-e-qualidade.md](raridade-e-qualidade.md). A fauna e a coleta dos biomas da fase 1 seguem as tabelas de [biomas-e-ecologia.md](biomas-e-ecologia.md) §4 e §6; aqui ficam o resumo e os biomas novos.

| Bioma                    | Solo e rocha                             | Água                          | Fauna (exemplos)                         | Comum                                    | Incomum                                  | Raro                             | Ultra raro / lendário              |
| :----------------------- | :--------------------------------------- | :---------------------------- | :--------------------------------------- | :--------------------------------------- | :--------------------------------------- | :------------------------------- | :--------------------------------- |
| `floresta`               | terra escura, folhas, granito com musgo  | riachos, nascentes            | veado, javali, lobo, urso (raro)         | madeira de carvalho, cogumelo, frutinhas | teixo, flor de sombra                    | tronco antigo, cogumelo luminoso | gigante de 45 m, anel de fadas     |
| `bosque`                 | terra e grama                            | riachos, lagoas               | coelho, raposa, veado                    | ervas, frutinhas                         | ipê em flor, mel                         | erva medicinal rara              | —                                  |
| `campo` e `campoFlorido` | terra, cupinzeiro                        | lagoas rasas                  | coelho, perdiz, cavalo selvagem          | fibra, flores comuns                     | flor rara                                | trevo de quatro folhas           | —                                  |
| `planicie`               | cascalho, terra nua                      | rara                          | manadas, lebre, falcão                   | fibra seca, pedra solta                  | —                                        | ninho de falcão                  | —                                  |
| `capimAlto`              | terra vermelha, laterita                 | veredas com buriti            | ema, lobo-guará, tatu                    | capim, madeira retorcida                 | pequi, buriti                            | ninho de arara                   | —                                  |
| `pantano`                | lama, turfa                              | água parada, canais           | sapo, garça, jacaré, cobra               | junco, taboa                             | ninfeia em flor                          | cogumelo luminoso                | flor de brejo lendária             |
| `pedreira`               | granito, gnaisse, cascalho               | nascente em fenda             | cabra-montesa, águia                     | pedra, cobre                             | ferro, prata                             | cristal de quartzo               | geodo de safira                    |
| `deserto`                | areia, terra rachada, arenito            | oásis, salina, leito seco     | escorpião, cobra, camelo                 | areia, cacto                             | flor de cacto                            | vidro de areia, ouro de aluvião  | rosa do deserto                    |
| `vulcanico`              | basalto, cinza, lava                     | fonte termal                  | salamandra, elemental de fogo            | basalto, enxofre                         | obsidiana                                | minério de fogo                  | coração de magma                   |
| ★ `selva`                | latossolo vermelho, serrapilheira grossa | rios largos, igarapés         | macaco, onça, arara, sapo-flecha         | madeira tropical, fibra de cipó          | cacau, bromélia, orquídea                | madeira de lei                   | sumaúma gigante, orquídea lendária |
| ★ `mataSeca`             | terra rasa, pedra, cacto                 | rios temporários, açudes      | tatu, cutia, gavião                      | madeira de caatinga, cacto               | mandacaru em flor, umbu                  | barriguda velha                  | —                                  |
| ★ `araucaria`            | terra roxa, basalto antigo               | riachos frios, cachoeiras     | gralha-azul, quati, puma                 | pinhão, madeira de araucária             | erva-mate, xaxim                         | araucária milenar                | —                                  |
| ★ `taiga`                | podzol, agulhas, granito                 | lagos de degelo, turfeiras    | alce, urso, lince, lobo                  | madeira de abeto, resina                 | cogumelo de bétula, frutinhas de mirtilo | pele de lince                    | —                                  |
| ★ `tundra`               | permafrost, pedras com líquen            | poças de degelo               | rena, raposa-do-ártico, coruja-das-neves | líquen, musgo                            | flor ártica                              | chifre de rena antigo            | marfim de mamute                   |
| ★ `campoAltitude`        | rocha, solo raso, turfa de altitude      | nascentes, lagoas de altitude | lhama/guanaco, condor                    | capim de altitude                        | sempre-viva                              | flor de altitude rara            | —                                  |
| ★ `geleira`              | gelo, neve, morena                       | degelo, gelo azul             | urso-polar, foca (na costa)              | gelo, neve                               | cristal de gelo                          | pedra presa no gelo milenar      | coração de gelo                    |
| ★ `praia`                | areia, conchas, seixos (no frio)         | mar raso, poças de maré       | caranguejo, gaivota, tartaruga           | areia, concha                            | estrela-do-mar                           | pérola                           | —                                  |
| ★ `restinga`             | areia branca                             | lagoas costeiras              | lagarto, sabiá-da-praia                  | fibra de restinga, pitanga               | bromélia de restinga                     | orquídea de restinga             | —                                  |
| ★ `mangue`               | lama salobra, raízes                     | canais de maré                | caranguejo-uçá, garça, peixe-boi         | madeira de mangue, caranguejo            | ostra                                    | ostra com pérola                 | —                                  |

Os minérios seguem a **geologia do relevo**, não o bioma: granito e gnaisse em montanhas e inselbergs; arenito em chapadas, mesas e cânions; calcário em dolinas e cavernas; basalto só em campo vulcânico (ou planalto de basalto antigo, como o da araucária); ouro e pedras de aluvião só no leito dos rios que descem dessas rochas.

### 6. Vegetação permitida

Cada espécie tem uma faixa de temperatura e umidade e só nasce nos biomas da sua faixa. O que já está modelado ou planejado:

| Peça (origem)                                                                                   | Biomas permitidos                                                                               | Nunca                                 |
| :---------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------- | :------------------------------------ |
| `carvalho`, `bordo-misto`, faia (`floresta-faia`, Tripo)                                        | `floresta`, `bosque`, `campo` (capão)                                                           | selva, deserto, tundra, geleira       |
| `pinheiro`, abeto (`floresta-abeto`, `floresta-pinheiro-jovem`, Tripo)                          | `taiga`, `floresta` fria (`T < 12 °C`), encostas altas                                          | selva, mangue, deserto quente         |
| `betula`                                                                                        | `taiga`, `floresta`, `bosque` frios                                                             | trópicos                              |
| `cerejeira`, `ipe-amarelo`, `ipe-roxo`                                                          | `bosque`, `campo`; ipês também em `capimAlto` e `mataSeca`                                      | tundra, taiga, geleira                |
| `acacia`, `retorcido`                                                                           | `capimAlto`, `mataSeca`, `campo` quente                                                         | floresta fria, taiga                  |
| `salgueiro`                                                                                     | `pantano`, mata ciliar                                                                          | deserto (fora de oásis), geleira      |
| araucária (fase 2)                                                                              | `araucaria`, campo de altitude vizinho                                                          | trópico baixo, deserto                |
| árvores procedurais (tronco + cards, tarefa das árvores)                                        | cada espécie recebe a faixa da sua referência real                                              | —                                     |
| Samambaia, cogumelos, tronco caído, toco com musgo, rocha com musgo, seixos, muda (Tripo 22/12) | biomas úmidos com mata: `floresta`, `selva`, `araucaria`, `taiga` (cogumelos e musgo), `bosque` | deserto, planície seca, geleira       |
| `floresta-samambaia-acu` (samambaia-açu, Tripo)                                                 | `araucaria`, `selva`, `floresta` subtropical                                                    | taiga, tundra                         |
| `floresta-bromelia`, `floresta-heliconia`, `floresta-costela-de-adao` (Tripo)                   | **`selva`** (bromélia também em `restinga`, `araucaria` e `pedreira` tropical)                  | **floresta temperada**, taiga, tundra |
| Arbustos redondos, frutinhas, hortênsia, azaleia (Tripo)                                        | `campo`, `bosque`, borda de `floresta`                                                          | deserto, tundra                       |
| Tufos de flor (tulipa, margarida, lavanda, campânula)                                           | `campoFlorido`, `campo`, `bosque` temperados                                                    | selva fechada, deserto, tundra        |
| Capim, capim fino, capim alto                                                                   | `campo`, `bosque`, `planicie`, `capimAlto`                                                      | geleira, mangue                       |
| Cactos e arbustos espaçados (aprovado em 19/12)                                                 | `deserto`, `mataSeca`, `pedreira` seca                                                          | qualquer bioma úmido                  |
| Taboa, junco, ninfeia                                                                           | `pantano`, beira de lago, mata ciliar                                                           | deserto (fora de oásis)               |

**Achado:** a leva do Tripo de 22/12 marcou como `floresta` peças tropicais (bromélia, helicônia, costela-de-adão, samambaia-açu) ao lado de abeto e faia, que são de clima frio. Pela regra acima elas vão para `selva` (e `araucaria`); o abeto vai para `taiga`. Nenhum modelo precisa ser refeito, só a etiqueta de bioma.

#### 6.1. Altura e densidade da mata (pedido de 2026-12-23)

Nenhuma mata tem árvores todas da mesma altura nem a mesma densidade. Cada bioma com árvores mistura **tipos de mancha**, escolhidos por um ruído largo (centenas de metros a poucos km, crescendo com o planeta), e dentro de cada mancha cada planta tem idade e altura próprias, de **muda de 0,5 m** a **gigante de até ~100 m** (referências reais: angelim-vermelho de 88 m na Amazônia, sequoias de 115 m).

| Tipo de mancha        | Como é                                                                                                                                                                                 | Altura das árvores                    | Densidade                                      |
| :-------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------ | :--------------------------------------------- |
| Mata fechada          | dossel contínuo, sombra, sub-bosque de sombra                                                                                                                                          | dossel 15 a 35 m, emergentes até 50 m | 300 a 800 árvores/ha                           |
| Mata aberta           | copas separadas, luz no chão, arbustos e flores                                                                                                                                        | 8 a 25 m                              | 60 a 200/ha                                    |
| **Mata de gigantes**  | poucas árvores enormes, cujas copas (30 a 60 m de diâmetro) cobrem uma área longa; embaixo, arbustos, mudas, samambaias, relevo, pedras e riachos. O número muda de mancha para mancha | gigantes de 50 a 100 m                | poucas por hectare, quase nada de árvore média |
| Capoeira (mata jovem) | muitas árvores finas e baixas depois de clareira, queda ou fogo                                                                                                                        | 2 a 10 m                              | 800 a 2.000/ha                                 |
| Clareira              | sem árvore alta, mudas de 0,5 a 3 m, flores, tronco caído                                                                                                                              | 0,5 a 3 m                             | —                                              |

| Bioma                   | Mistura de manchas (proposta)                                                   | Árvore mais alta possível             |
| :---------------------- | :------------------------------------------------------------------------------ | :------------------------------------ |
| `selva`                 | fechada 50%, gigantes 15%, capoeira 15%, aberta 10%, clareira 10%               | ~90 m (sumaúma, angelim)              |
| `floresta`              | fechada 45%, aberta 20%, gigantes 10%, capoeira 15%, clareira 10%               | ~60 m (carvalho velho, abeto gigante) |
| `araucaria`             | aberta 40%, fechada 30%, gigantes 15% (araucárias milenares), clareira 15%      | ~45 m                                 |
| `taiga`                 | fechada 55%, aberta 25%, capoeira 15%, clareira 5%                              | ~40 m                                 |
| `bosque`                | aberta 60%, gigantes 10%, capoeira 15%, clareira 15%                            | ~45 m                                 |
| `mangue`                | fechada 70%, aberta 30%                                                         | ~25 m                                 |
| `capimAlto`, `mataSeca` | aberta 70%, capoeira 20%, gigantes 10% (baobá, barriguda, sumaúma isolada)      | ~30 m                                 |
| `campo`, `campoFlorido` | capões (ilhas de árvores) raros, árvores isoladas, 1 gigante solitária às vezes | ~35 m                                 |

- **Mata de morro:** a mata sobe os morros e as serras até a linha de árvores e encostas de ~50°, com árvores altas acompanhando a encosta, de modo que de longe o morro inteiro fica coberto de copas em degraus. Nas encostas úmidas (barlavento, vales) as árvores são as mais altas do bioma; perto do topo e nas cristas secas, mais baixas e abertas.
- Uma árvore gigante faz sombra numa área grande: a sombra que ela grava (gerador §7) é que tira as outras árvores altas debaixo da copa e deixa só as plantas de sombra.
- As formas e as alturas das árvores (copas gigantes incluídas) são da tarefa das árvores procedurais; este doc só diz quantas, de que tamanho e onde.

### 7. Relevo × bioma

Cada forma do relevo (lista enviada em 22/12) com os biomas que combinam com ela. A forma vem do relevo macro; o bioma vem do clima naquele ponto; esta tabela é a checagem cruzada.

| Relevo                                          | Combina com                                                                                                                             | Não combina                                   | Observação                                                          |
| :---------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------- | :------------------------------------------------------------------ |
| Montanha, cordilheira, crista                   | encosta: o bioma da faixa de temperatura; acima da linha de árvores: `campoAltitude` ou `tundra`; pico: `geleira`; paredões: `pedreira` | `pantano`, `praia`, `mangue`                  | uma cordilheira atravessa várias faixas de bioma de baixo para cima |
| Serra, morro, colina                            | quase todos os de terra                                                                                                                 | `praia`, `mangue`, `geleira` (exceto no polo) | —                                                                   |
| Planalto                                        | `campo`, `capimAlto`, `araucaria`, `planicie`, `campoAltitude`                                                                          | `mangue`, `praia`, `restinga`                 | —                                                                   |
| Chapada, mesa                                   | topo: `capimAlto`, `campo`, `mataSeca`, `deserto`; paredão: `pedreira`                                                                  | `pantano` no topo                             | mais comum em clima seco ou de estação seca                         |
| Inselberg                                       | `pedreira` no corpo, o bioma vizinho na base                                                                                            | —                                             | —                                                                   |
| Vulcão (cone, cratera, caldeira, campo de lava) | `vulcanico`; lava velha nas bordas vira o bioma do clima                                                                                | qualquer mata densa sobre lava nova           | cratera antiga pode ter lago                                        |
| Vale em V (de rio)                              | bioma do clima + mata ciliar no fundo                                                                                                   | `deserto` sem rio                             | —                                                                   |
| Vale em U (de geleira)                          | `taiga`, `tundra`, `geleira`, `floresta` fria                                                                                           | `selva`, `capimAlto`, `deserto` quente        | só onde há ou houve gelo (frio)                                     |
| Cânion, garganta                                | paredes: `pedreira`; fundo: rio com mata ciliar; topo: `deserto`, `mataSeca`, `capimAlto`, `planicie`                                   | `pantano` nas paredes                         | em clima úmido o corte vira garganta coberta de mata                |
| Depressão, bacia                                | `pantano` e lago (úmido); `deserto` e salina (seco)                                                                                     | —                                             | bacia fechada no seco vira salina                                   |
| Cratera de meteoro                              | qualquer; fundo com lago no úmido                                                                                                       | —                                             | —                                                                   |
| Dolina, sumidouro                               | `floresta`, `selva`, `bosque` (calcário úmido)                                                                                          | `deserto` de areia                            | entrada de caverna ao lado                                          |
| Caverna, gruta                                  | encostas de `pedreira`, calcário, lava (tubo)                                                                                           | `pantano`, `praia`                            | —                                                                   |
| Fenda, falha                                    | `pedreira`, `vulcanico`, `deserto`                                                                                                      | —                                             | —                                                                   |
| Planície                                        | quase todos de terra                                                                                                                    | `geleira` fora do polo, `campoAltitude`       | —                                                                   |
| Várzea                                          | `pantano`, `floresta`, `selva`, `bosque`                                                                                                | `deserto`, `geleira`                          | alaga na cheia                                                      |
| Terraço fluvial                                 | `bosque`, `campo`, `floresta`                                                                                                           | `pantano`                                     | degraus secos acima da várzea                                       |
| Rio, meandro, corredeira, foz                   | atravessa qualquer bioma com mata ciliar                                                                                                | —                                             | meandros só em planície; corredeiras só em encosta                  |
| Cachoeira                                       | degraus de rio em serra, chapada, cânion                                                                                                | planície plana                                | —                                                                   |
| Lago, lagoa                                     | qualquer depressão com água                                                                                                             | lago de água doce no deserto sem oásis        | lago de cratera, de montanha, de várzea                             |
| Delta, estuário                                 | `pantano`, `mangue` (trópico), `praia`                                                                                                  | `deserto` sem rio                             | só onde um rio encontra o mar                                       |
| Geleira, fiorde                                 | `geleira`, `tundra`, `taiga`                                                                                                            | qualquer bioma quente                         | fiorde = vale em U que chega ao mar no frio                         |
| Praia                                           | `praia`, com `restinga` atrás no quente e dunas costeiras no seco                                                                       | longe do mar                                  | —                                                                   |
| Falésia, costão                                 | `pedreira` costeira, com o bioma do clima no topo                                                                                       | `praia` (só no pé, se houver faixa de areia)  | costa alta e íngreme                                                |
| Baía, enseada                                   | `praia`, `mangue` (trópico), `restinga`                                                                                                 | —                                             | água calma                                                          |
| Península, cabo                                 | bioma do clima, costão na ponta                                                                                                         | —                                             | —                                                                   |
| Ilha, arquipélago                               | bioma do clima, com praia em volta                                                                                                      | —                                             | ilha vulcânica tem `vulcanico` no centro                            |
| Dunas costeiras, restinga                       | `praia`, `restinga`                                                                                                                     | —                                             | —                                                                   |
| Dunas de deserto, mar de areia                  | `deserto`                                                                                                                               | qualquer bioma úmido                          | —                                                                   |
| Badlands                                        | `deserto`, `planicie`, `mataSeca`                                                                                                       | `floresta`, `selva`, `pantano`                | erosão só aparece onde a vegetação é rala                           |
| Arcos e pilares de pedra                        | `deserto`, `pedreira`, costão                                                                                                           | `selva`, `pantano`                            | —                                                                   |
| Recifes e atóis                                 | mar raso tropical (§8)                                                                                                                  | mar frio                                      | —                                                                   |

### 8. Mares, costas, rios e lagos

**Zonas do mar** (pela profundidade e pela temperatura da superfície, `T` do ponto):

| Zona               | Onde                                                                    | Fundo                 | Vida e pesca                                  |
| :----------------- | :---------------------------------------------------------------------- | :-------------------- | :-------------------------------------------- |
| Mar raso costeiro  | 0 a 5 m de profundidade, junto à costa                                  | areia, seixos         | peixes pequenos, caranguejo, concha           |
| Recife de coral    | mar raso com `T ≥ 22 °C`, longe da foz de rio (água turva mata o coral) | coral                 | peixes coloridos, lagosta, pérola (raro)      |
| Atol               | recife em anel em volta de ilha vulcânica afundada, só nos trópicos     | coral e areia         | idem recife                                   |
| Plataforma         | 5 a 30 m                                                                | areia e lama          | cardumes, peixes médios                       |
| Mar aberto e fundo | além da plataforma                                                      | escuro                | peixes grandes, criaturas raras               |
| Estuário           | foz de rio                                                              | lama, água salobra    | camarão, robalo, ostra                        |
| Mar gelado         | `T < −8 °C`                                                             | gelo marinho por cima | foca, peixe de água fria, urso-polar na borda |

Hoje o mar do código tem no máximo 0,75 m de profundidade (`WORLD_TERRAIN_SHAPE.MAX_SEA_DEPTH_M`); as zonas fundas entram quando o relevo macro aprofundar o mar (tarefa de relevos).

**Tipo de costa** (decidido pela inclinação, altitude e temperatura na linha do mar):

| Costa             | Quando                                    | Resultado                                                                 |
| :---------------- | :---------------------------------------- | :------------------------------------------------------------------------ |
| Baixa e plana     | inclinação < 8°, altitude sobe devagar    | `praia`; atrás, `restinga` (quente) ou dunas costeiras (seco e com vento) |
| Alta e íngreme    | inclinação > 30° ou degrau > 5 m          | costão ou falésia (`pedreira` costeira)                                   |
| Abrigada tropical | baía, enseada ou estuário com `T ≥ 20 °C` | `mangue`                                                                  |
| Foz de rio        | rio grande chega ao mar                   | delta ou estuário; `pantano` ou `mangue` nas margens                      |
| Fria e montanhosa | `T < 4 °C` e serra junto ao mar           | fiorde e praia de seixos                                                  |
| Polar             | `T < −8 °C`                               | gelo na costa e mar gelado                                                |

**Rios e lagos** (dependem da hidrologia do [gerador](gerador-procedural-do-mundo.md) §4, que ainda não existe):

- Todo rio nasce em terreno alto e úmido e desce sempre: termina no mar, num lago ou, no seco, numa bacia fechada que vira salina.
- Rio que atravessa deserto (como o Nilo) traz mata ciliar e oásis só na faixa da margem; fora dela continua deserto.
- Meandros só em planície; corredeiras e cachoeiras só onde há degrau ou encosta.
- Lagos só em depressões. Pântano só em baixada plana junto à água, nunca em encosta.
- Praia só onde a terra encontra o mar ou um lago grande.

### 9. Transições entre biomas vizinhos (ecótonos)

A faixa de transição continua de 30 a 120 m ([biomas-e-ecologia.md](biomas-e-ecologia.md) §7). Algumas vizinhanças são impossíveis na Terra porque o clima não muda tão de repente; nelas o gerador **obriga** um bioma intermediário:

| Vizinhos proibidos                     | Caminho obrigatório                                                    |
| :------------------------------------- | :--------------------------------------------------------------------- |
| `deserto` ↔ `pantano`                  | deserto → planície ou mata seca → campo → pântano (só com rio ou lago) |
| `deserto` ↔ `selva`                    | deserto → mata seca → savana (`capimAlto`) → selva                     |
| `deserto` ↔ `floresta`                 | deserto → planície → campo ou bosque → floresta                        |
| `deserto` ↔ `mangue`                   | deserto → praia ou restinga seca → mangue                              |
| `geleira` ↔ qualquer bioma com árvores | geleira → tundra (ou campo de altitude) → taiga ou floresta fria       |
| `selva` ↔ `taiga` ou `tundra`          | impossível: estão a mais de 15 °C de distância                         |
| `capimAlto` ↔ `taiga` ou `tundra`      | impossível pela temperatura                                            |
| `vulcanico` ↔ `floresta` densa         | lava nova → lava velha com musgo e pioneiras → mata                    |
| `mangue` ↔ qualquer bioma longe do mar | mangue só existe na faixa da maré                                      |

A regra geral que gera essa tabela: **dois pontos a menos de 120 m não podem diferir mais que 8 °C nem mais que 0,4 de umidade**, a não ser num degrau de relevo (serra, falésia), onde a altitude explica a diferença.

### 10. Como o gerador decide o bioma

```text
para cada ponto:
  h, s, forma  ← relevo macro (sem bioma)
  se h < nível do mar → zona do mar (§8)
  T ← T_lat(latitude) − g × h
  U ← ruído + faixa de latitude + mar + sombra de chuva + água
  se V > 0,5 (campo vulcânico) → vulcanico (borda: idade da lava decide)
  se T < −10 → geleira
  se faixa costeira e forma permite → praia / restinga / mangue (§8)
  se s > 40° → pedreira
  se baixada plana, junto à água e U ≥ 0,75 → pantano
  senão → bioma de terra mais perto do centro da faixa (T, U) da tabela §4,
          só entre os permitidos para a forma do relevo (§7)
  micro-relevo do bioma (dunas, poças, cone) é aplicado por último
```

O formato de dado proposto (em `@covenant/shared`):

```ts
interface BiomeRule {
  readonly temperatureC: readonly [min: number, max: number];
  readonly moisture: readonly [min: number, max: number];
  readonly maxSlopeDeg: number;
  readonly seaDistanceM?: readonly [min: number, max: number];
  readonly landforms: readonly WorldLandform[]; // onde pode
  readonly forbiddenNeighbors: readonly WorldBiome[]; // §9
}
export const BIOME_RULES: Readonly<Record<WorldBiome, BiomeRule>>;
```

### 11. Biomas fantásticos (reservados)

O mundo é de fantasia: no futuro entram reinos como o dos mortos, o dracônico, o vampírico, o demoníaco, o apocalíptico e o reino de gelo. Eles também seguem leis, só que próprias. As regras de baixo valem para quando entrarem; nenhum existe no código ainda.

- **Onde nascem:** um **campo de reinos** (ruído muito largo, de 1 a 3 reinos por continente) marca as regiões mágicas. Dentro de um reino, o clima do reino substitui o clima real; fora dele, valem as tabelas §4 a §10.
- **Fronteira:** entre o reino e o mundo comum há um anel de transição largo (1 a 3 km na escala proposta em §12) onde a magia vai crescendo: plantas comuns adoecem, a cor muda, aparecem as primeiras peças do reino. Nunca há linha reta nem troca brusca.
- **Coerência própria:** cada reino tem relevo onde pode nascer, clima próprio, vizinhos proibidos e recursos. Os mesmos testes automáticos de §9 valem para eles.

| Reino                              | Onde nasce (relevo)                                          | Clima próprio                                     | Chão e vida                                      | Nunca vizinho de                                                   | Recursos (exemplos)                       |
| :--------------------------------- | :----------------------------------------------------------- | :------------------------------------------------ | :----------------------------------------------- | :----------------------------------------------------------------- | :---------------------------------------- |
| Reino de gelo                      | serras, planaltos, calotas; pode nascer em qualquer latitude | −30 a −10 °C dentro, neve eterna                  | gelo azul, cristais, árvores congeladas          | selva, deserto quente, terras de magma (sempre com anel de tundra) | cristal de gelo eterno, núcleo de inverno |
| Terra dos mortos                   | planícies frias, pântanos, vales fechados                    | −5 a 12 °C, névoa permanente                      | árvores mortas, ossos, lápides, flores pálidas   | prado feérico                                                      | essência espectral, madeira morta antiga  |
| Terras de magma (vulcânico mágico) | campos vulcânicos, fendas, caldeiras                         | 35 a 60 °C dentro                                 | lava viva, obsidiana, cinza                      | reino de gelo, selva, pântano                                      | coração de magma, obsidiana viva          |
| Terra apocalíptica                 | planícies, crateras, cidades em ruína                        | instável (tempestades de cinza)                   | cinza, vidro, árvores carbonizadas, ruínas       | prado feérico, florestas intactas (sempre com anel de cinza)       | sucata antiga, cristal de radiação        |
| Domínio dracônico                  | picos, cordilheiras, vulcões, penhascos                      | segue o relevo (frio no alto, quente nos vulcões) | ninhos em penhascos, rocha queimada, ossadas     | —                                                                  | escama, ovo de dragão (lendário)          |
| Domínio vampírico                  | florestas temperadas e frias escuras, penhascos com castelos | 0 a 14 °C, céu quase sempre nublado               | árvores retorcidas, rosas negras, névoa          | deserto, selva, prado feérico                                      | rosa negra, sangue antigo                 |
| Domínio demoníaco                  | fendas, falhas, cânions, vulcões                             | 30 a 50 °C                                        | rocha negra, rachaduras com fogo, espinhos       | prado feérico, reino de gelo                                       | pedra infernal, chifre de demônio         |
| Floresta de cogumelos gigantes     | vales úmidos e sombreados                                    | 10 a 25 °C, muito úmido                           | cogumelos do tamanho de árvores, esporos         | deserto, terras de magma                                           | esporo luminoso                           |
| Bosque de cristal                  | serras e cavernas                                            | qualquer                                          | árvores e pedras de cristal                      | terra apocalíptica                                                 | cristal puro                              |
| Prado feérico                      | campos floridos temperados                                   | 12 a 22 °C                                        | flores luminosas, anéis de cogumelos, vaga-lumes | mortos, demoníaco, apocalíptico, vampírico                         | pó de fada, flor da lua                   |

No código, cada reino entra como uma linha nova nas regras (`BIOME_RULES`), com a exigência `realm` (só dentro do seu reino) e seus vizinhos proibidos na lista de §9.

### 12. Escala do mundo (decidido em 2026-12-23: 200 × 200 km)

**Medido em 2026-12-22 no código:** o planeta inteiro tem **~10 × 10 km** (2.304 × 2.672 hexágonos de 2,5 m), com 55% de terra (~55 km²). Varrendo o mapa numa grade de 20 m, a mancha de bioma típica onde o jogador está tem **~0,6 km²** (cerca de 900 m de um lado ao outro) e a maior tem 3,3 km²; há muitas faixas estreitas na borda das manchas. Com as leis deste doc, a mancha típica sobe para ~1,3 km, mas o planeta continua pequeno: o terreno distante já aparece até ~17 km (doc 37), então de uma serra se vê o mundo quase todo.

**Proposta:** aumentar o mundo **20 vezes de cada lado**, para **~200 × 200 km**, e escalar junto todo tamanho medido em metros do gerador (ruídos do clima, sombra de chuva, relevo macro). Os continentes já crescem sozinhos, porque são calculados em fração do mapa.

| Opção                 | Planeta          | Mancha de bioma típica | 1° de latitude | Correndo de polo a polo (8,4 m/s) | Precisão de posição no limite (float32) |
| :-------------------- | :--------------- | :--------------------- | :------------- | :-------------------------------- | :-------------------------------------- |
| Hoje                  | 10 × 10 km       | ~0,9 a 1,3 km          | 56 m           | 20 min                            | 0,5 mm                                  |
| ×4                    | 40 × 40 km       | ~5 km                  | 220 m          | 1,3 h                             | 2 mm                                    |
| ×10                   | 100 × 100 km     | ~13 km                 | 560 m          | 3,3 h                             | 4 mm                                    |
| **×20 (recomendada)** | **200 × 200 km** | **~26 km**             | **1,1 km**     | **6,6 h**                         | **8 mm**                                |
| ×40                   | 400 × 400 km     | ~50 km                 | 2,2 km         | 13 h                              | 16 mm                                   |

Com ×20, a faixa tropical tem ~52 km de largura, o cinturão seco ~15 km e cada calota polar ~26 km. Se a curvatura desenhada seguir o tamanho do planeta, do alto de um pico de 1.000 m a curva esconde o chão a partir de ~8 km, então nem do topo se vê o fim de um bioma de 26 km.

**O que custa:**

1. **Origem flutuante no cliente:** com posições até 100 km da origem, o float32 da placa de vídeo e da física começa a tremer (acima de ~20 km). O Babylon e o Havok precisam desenhar e simular perto da câmera, deslocando a origem quando o jogador anda. É a mudança técnica mais importante e precisa de teste na versão local.
2. **Limites do servidor:** `WORLD_HALF_EXTENT_M` passa de 40 km para 100 km; o mapa vira ~46 mil × 53 mil hexágonos (o índice cabe em inteiro de 32 bits), com pedaços do mesmo tamanho de hoje.
3. **Gerador:** os tamanhos em metros sobem ×20 (alcance do mar ~5 a 10 km, sombra de chuva ~30 km, serras mais longas). As serras podem subir para 3 a 4 km e a queda de temperatura volta ao valor real. Praia, restinga e mangue ficam em metros reais.
4. **Grades:** o clima fica com célula de ~1 km (o mesmo número de células de hoje). Os pesos de bioma e a inclinação passam a ser calculados em ladrilhos perto do jogador, sob demanda, em vez de uma grade do mapa inteiro. A hidrologia vira célula de ~250 m (arquivo de alguns MB) ou por região.
5. **Céu e estações:** nada muda no código, a latitude já sai do tamanho do mapa. A hora solar muda ~36 min a cada 5 km para leste ou oeste.
6. **Jogo:** viagens longas pedem montaria, voo ou teleporte entre cidades, e o conteúdo (vilas, pontos de coleta, criaturas) é espalhado pelo gerador.
7. **Mundo novo:** todas as posições mudam. Antes do lançamento isso não custa nada; depois, seria uma migração.

**Feito em 2026-12-24 (passo 5, parte do gerador e do servidor):**

- **Mapa:** 46.192 × 53.328 hexágonos (~200,0 × 200,0 km), `WORLD_HALF_EXTENT_M` = 110 km. A queda de temperatura com a altitude volta ao valor real (0,0065 °C/m).
- **Relevo grande refeito em escala de planeta** (`world-tectonics.ts`, `world-macro-relief*.ts`): placas tectônicas num mosaico periódico com bordas tortas; onde duas placas se chocam nasce uma **cordilheira contínua** ao longo da borda (cume até ~4,2 km), com cristas em várias escalas (cada uma numa grade girada, sem serras retas em xadrez), cristas paralelas à borda e contrafortes descendo até a planície; bordas velhas dão **serras antigas** (~1,5 km, arredondadas); onde as placas se afastam, **vale em fenda** com bordas levantadas. Planaltos e cânions em degraus no seco, vales de rio em V de fundo arredondado cortando as serras, dolinas nos contrafortes. Medido no planeta: ~52% de terra, mais de 40% da terra quase plana (inclinação abaixo de 3°) e menos de 20% acima de 30° (as encostas íngremes ficam nas cordilheiras). Custo: ~1,8 µs por ponto, o mesmo do relevo antigo.
- **Terreno distante:** uma malha a mais, de ladrilhos de ~35 km, leva o chão até ~69 km, o horizonte visto do teto de voo (12 km) somado ao de um pico de 4,2 km com a curvatura de 60 km.
- **Falta:** origem flutuante no cliente (`useLargeWorldRendering`) com teste visual na versão local. Até lá, longe da praça (dezenas de km) a câmera pode tremer alguns milímetros.

## Fórmulas

| Variável | Significado                                | Unidade | Faixa                       |
| :------- | :----------------------------------------- | :------ | :-------------------------- |
| `φ`      | latitude mapeada                           | °       | −90 a 90                    |
| `T_lat`  | temperatura média anual pela latitude (§2) | °C      | −27 a 27                    |
| `g`      | queda com a altitude                       | °C/m    | 0,0065 (real) a 0,02 (jogo) |
| `h`      | altitude acima do mar                      | m       | 0 a ~250 hoje               |
| `d_mar`  | distância até o mar                        | m       | 0 a ~5.000                  |
| `U`      | umidade                                    | razão   | 0 a 1                       |

- **Temperatura:** `T = T_lat(φ) − g × h`
- **Umidade do mar:** `U_mar = 0,25 × exp(−d_mar / 600)`
- **Linha de árvores:** altitude onde `T = 2 °C`, ou seja `h_árvores = (T_lat − 2) / g`
- **Linha de neve:** `h_neve = (T_lat + 10) / g`

**Exemplos:**

- Praça (φ = −26,3°, h = 2 m): `T_lat ≈ 21 °C`, úmida pelo mar → `selva` ou `bosque` na planície, `floresta` e `araucaria` na serra fria, `campo` na praça. Bate com Joinville real (Mata Atlântica na planície e araucária no planalto).
- Ponto a 60° de latitude e h = 0: `T = −1 °C` → `taiga` se úmido, `tundra` se seco.
- Serra no equador com `g = 0,02` e topo a 1.250 m de jogo: `T = 27 − 25 = 2 °C` → linha de árvores no topo: selva embaixo, campo de altitude em cima; a geleira só começaria a 1.850 m.
- Ponto a 25° de latitude, atrás de uma serra, longe do mar: `U = 0,45 − 0,30 − 0,35 ≈ 0` → `deserto`.

## Casos de Borda

- **Ponto onde nenhuma regra fecha** (por exemplo, clima no limite entre faixas): usa o bioma mais próximo do centro e registra no teste estatístico; a fração desses pontos deve ficar abaixo de 1%.
- **Costura dos polos** (a volta norte–sul do mapa): a latitude passa de +90° para −90° de forma contínua; as duas calotas se encontram como uma faixa polar só, sem emenda.
- **Praça:** continua `campo` plano e calmo, mesmo se o clima pedir outra coisa; a transição para o bioma do clima começa na faixa calma (80 a 210 m).
- **Relevo macro ainda baixo:** com montanhas de dezenas de metros, a altitude mexe pouco na temperatura; a latitude e a umidade decidem quase tudo até o relevo crescer.
- **Mudança dos dados:** muda o mundo inteiro; a versão do gerador sobe (gerador, "Mudança de semente ou de dados").

## Dependências

- **Consome:** relevo macro sem bioma e forma do relevo (tarefa de relevos, doc 36), `earthCoordinatesAt` (céu), hidrologia (gerador §4, pendente), ruídos de `world-periodic-noise.ts`.
- **É consumido por:** `sampleBiomeWeights` (escolha do bioma), micro-relevo de `world-relief-field.ts`, ecologia do cliente (`world-biome-catalog`, `world-biome-ecology`, `world-biome-ground`), mapa do mundo, coleta e fauna.

## Ajustes

| Ajuste                               |                                         Valor | Faixa segura  |
| :----------------------------------- | --------------------------------------------: | :------------ |
| Queda com altitude `g`               | 0,0065 °C/m (real, desde o planeta de 200 km) | 0,0065 a 0,03 |
| Alcance do mar na umidade            |                                         600 m | 300 a 1.500 m |
| Busca da sombra de chuva             |                                        1,5 km | 0,8 a 3 km    |
| Força da sombra de chuva             |                                         −0,40 | −0,2 a −0,6   |
| Inclinação mínima da pedreira        |                                           40° | 30° a 45°     |
| Inclinação máxima do pântano         |                                            3° | 1° a 5°       |
| Faixa da praia                       |                                          30 m | 15 a 60 m     |
| Faixa da restinga                    |                             30 a 120 m do mar | até 400 m     |
| Limite de temperatura entre vizinhos |                                 8 °C em 120 m | 5 a 12 °C     |

## Requisitos de Arte/Áudio/UI

- Nenhum modelo novo para as regras em si. Biomas novos ganham listas de modelos no mesmo formato de [biomas-e-ecologia.md](biomas-e-ecologia.md) antes do lote final.
- Corrigir a etiqueta de bioma das peças tropicais da leva do Tripo (§6).
- Mapa do mundo e ferramenta de inspeção: camadas de temperatura, umidade, sombra de chuva e "regra violada" (pinta de vermelho qualquer ponto fora das regras).

## Critérios de Aceite

Testes automáticos em `@covenant/shared`, com semente fixa, varrendo uma grade de pontos do mapa inteiro:

- **Dado** qualquer ponto, **quando** o bioma dominante é calculado, **então** a temperatura e a umidade do ponto estão dentro da faixa daquele bioma em §4 (tolerância da faixa de transição).
- **Dado** um ponto `geleira`, `tundra` ou `taiga`, **então** nenhuma árvore tropical (selva, mangue, palmeira, bromélia, helicônia) tem peso ali.
- **Dado** um ponto `vulcanico` com lava nova, **então** o peso de floresta densa é zero.
- **Dado** dois pontos a 60 m um do outro, **então** nunca um é `deserto` e o outro `pantano`, `selva` ou `mangue`; nunca um é `geleira` e o outro tem árvores; e assim para cada par proibido de §9.
- **Dado** um ponto `praia`, `restinga` ou `mangue`, **então** a distância até o mar está na faixa da regra; **dado** um ponto `mangue`, **então** `T ≥ 20 °C`.
- **Dado** um ponto `pantano`, **então** a inclinação é menor que 3°.
- **Dado** um ponto `deserto`, **então** `U ≤ 0,25`.
- **Dado** uma cordilheira equatorial, **quando** se sobe a encosta, **então** os biomas aparecem na ordem selva → floresta → campo de altitude → geleira (ou param antes, se o topo for baixo).
- **Dado** o mapa inteiro, **então** cada bioma de terra ocupa pelo menos 0,5% da área (nenhum some) e os pontos sem regra fechada ficam abaixo de 1%.

## Questões em Aberto

- **Decidido em 2026-12-22 (responsável):** a faixa polar grande fica. O mundo é de fantasia e um reino de gelo grande não é problema; a latitude continua em linha reta com o norte–sul do mapa. O problema maior é a escala (§12).
- **Decidido em 2026-12-23 (responsável):** planeta de 200 × 200 km (§12).
- A fase de implementação dos biomas novos (★) exige uma entrada em cada tabela do cliente (catálogo, ecologia, chão, cor do mapa). Proposta: entram com as peças que já existem até o lote de modelos.
- Biomas de fantasia (cogumelos gigantes, cristal, terra corrompida, prado feérico) seguem fora; quando entrarem, ganham uma linha em §4 com faixa própria e um "nunca".

## Plano de implementação

1. **Doc** (este).
2. **Campos de clima e regras em `@covenant/shared`, sem mudar o visual:** `world-climate-field.ts` (temperatura, umidade, sombra de chuva), `world-biome-rules.ts` (tabela §4 e pares proibidos §9) e um validador que varre o mapa. Os testes medem quantas violações o gerador atual tem.
3. **Trocar a escolha do bioma** (feito em 2026-12-23): os pesos dos biomas saem das regras (`world-biome-weights.ts`), lidos de ladrilhos calculados perto de quem pergunta (`world-biome-grid.ts`, célula de 32 m no mapa de 10 km e 250 m no de 200 km). Todos os tamanhos horizontais do clima são fração da volta do planeta, então crescem sozinhos quando o mapa crescer; num planeta de 200 km de teste o trecho típico de um bioma ao andar é ~18 km. Até o cliente ganhar chão de gelo, a geleira aparece com o chão da pedreira e a tundra com o da planície; `samplePermanentSnow` já diz onde fica a neve eterna.
4. **Biomas novos (★)** nas tabelas do cliente, com as peças existentes.
5. **Troca do tamanho do mapa para 200 km:** grade do mapa, limites do servidor, relevo macro e terreno distante feitos em 2026-12-24 (§12); falta a origem flutuante do cliente (o Babylon 9 tem `useLargeWorldRendering`).
6. **Costas e mar** quando o relevo macro aprofundar o mar; **rios e lagos** com a hidrologia.
