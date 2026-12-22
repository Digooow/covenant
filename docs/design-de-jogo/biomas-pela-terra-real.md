# Biomas pela Terra Real

> Status: Plano (aguarda o OK do responsável nas decisões do fim) · Atualizado: 2026-12-22 · Camada: Mundo · Prioridade: Alta · Backlog: `MEL-45` (gerador v2) e `MEL-62` (céu e clima reais)

## Resumo

Desde o `MEL-62`, o mapa do Covenant é uma miniatura da Terra: cada ponto tem uma latitude e uma longitude reais, e o céu e o clima seguem esse ponto ([ceu-e-clima-real.md](ceu-e-clima-real.md)). Os biomas, porém, ainda saem de ruído procedural, então pode chover num deserto do jogo porque está chovendo na floresta real correspondente. Este plano faz o grande do mundo vir da Terra real (continentes, mares, relevo, rios e biomas) e deixa o pequeno com o gerador procedural (colinas, manchas, clareiras, posição de cada planta). A regra é **real no grande, procedural no pequeno**.

## Visão Geral

Pedido do responsável em 2026-12-22 ("Sim, planeje os biomas"), depois da pergunta: "Quer que eu planeje os biomas pelo clima real da Terra, para o Saara do jogo cair onde está o Saara?".

Hoje o gerador ([gerador-procedural-do-mundo.md](gerador-procedural-do-mundo.md)) tira umidade, aspereza e calor de três ruídos de ~1 km (`sampleClimate` em `world-biome-field.ts`) e escolhe o bioma pelo nicho de cada um (`BIOME_CLIMATE`). O plano troca a **fonte** desses campos: em vez de ruído, dados reais da Terra no ponto mapeado. O resto do desenho aprovado continua: as tabelas de [biomas-e-ecologia.md](biomas-e-ecologia.md), a vegetação por camadas, os pontos de coleta e a raridade de [raridade-e-qualidade.md](raridade-e-qualidade.md), as lifeskills de [lifeskills-e-coleta.md](lifeskills-e-coleta.md) e o vento de [vento.md](vento.md).

## Fantasia do Jogador

"Saio da praça em Joinville, ando para o oeste e passo pela mata, pelo planalto de araucária e chego ao cerrado. Se eu for longe para o norte, acho a Amazônia; para o leste, atravesso o mar até a África e o Saara. E a chuva no jogo bate com a chuva de cada lugar."

## Regras Detalhadas

### 1. O que vem da Terra e o que continua procedural

| Peça                                                      | Fonte depois deste plano                                                                             | Por quê                                                                       |
| :-------------------------------------------------------- | :--------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------- |
| Terra e mar (litoral)                                     | **Real:** relevo e batimetria (ETOPO 2022)                                                           | O tornado do leste dos EUA precisa cair em terra que pareça os EUA            |
| Altura de base (montanhas, planaltos, bacias)             | **Real**, comprimida (§3)                                                                            | Andes, Himalaia e planalto brasileiro no lugar certo                          |
| Rios grandes e lagos                                      | **Real:** escoamento calculado sobre o relevo real (a hidrologia do gerador §4, agora com dado real) | O Amazonas e o Paraná aparecem sozinhos                                       |
| Bioma do ponto                                            | **Real:** cobertura do solo (MODIS) + clima (Köppen) (§4)                                            | O Saara no lugar do Saara                                                     |
| Vulcânico                                                 | **Real:** vulcões ativos do Holoceno (§4.4)                                                          | Havaí, Etna, Islândia e Andes                                                 |
| Colinas, ravinas, dunas e terraços de perto               | Procedural, com força pela aspereza real                                                             | O dado real tem células de ~7 × 14 m no jogo; o detalhe de perto vem do ruído |
| Manchas, clareiras, idade da mata, posição de cada planta | Procedural (gerador §6 e §7)                                                                         | Igual ao aprovado                                                             |
| Pontos de coleta e raridade                               | Procedural, com raridade sorteada no servidor                                                        | Igual ao aprovado                                                             |
| Praça de nascimento                                       | Fixa em Joinville, plana e calma                                                                     | Regra do catálogo e âncora do `MEL-62`                                        |

### 2. Escala e consequências

O mapa (`Terras de Porto Alvor`, ~9.976 × 10.020 m, dá a volta nas duas direções) cobre a Terra toda pelo padrão do `MEL-62`: 1 m do jogo ≈ 4 km de leste a oeste e ≈ 2 km de norte a sul, no equador.

| Lugar real                                  | Tamanho real      | No jogo                        |
| :------------------------------------------ | :---------------- | :----------------------------- |
| Brasil (leste–oeste)                        | ~4.300 km         | ~1.070 m                       |
| Saara                                       | ~4.800 × 1.800 km | ~1.200 × 900 m                 |
| Oceano Atlântico na altura do Brasil–África | ~3.000 km         | ~750 m                         |
| Ilha de Santa Catarina                      | ~55 × 18 km       | ~27 × 4,5 m (poucos hexágonos) |

Consequências que o responsável precisa aceitar (decisões no fim):

- **Cerca de 71% do mapa vira mar**, como na Terra. Sobram ~29 km² de terra jogável, ainda uma área grande para andar. Atravessar oceanos pede barco ou outra travessia (GDD futuro).
- **Objetos ficam em escala real, a geografia não.** Uma árvore de 20 m continua com 20 m; o Brasil tem ~1 km. É o que "miniatura da vida real" quer dizer no `MEL-62`: o mapa é miniatura, as coisas não.
- **Ilhas pequenas somem ou viram rochedos.** Qualquer ilha com menos de ~10 a 20 km reais fica do tamanho de um hexágono ou menos. O plano mantém as ilhas com mais de 20 km² reais como pelo menos um rochedo (§5).

### 3. Relevo: real comprimido mais detalhe procedural

A distância horizontal é reduzida ~4.000 vezes, mas a altura não pode ser (o Everest teria 2 m). O relevo real entra comprimido, e o detalhe de perto vem do gerador:

- **Terra:** `h_base = H_TERRA × (elev / 4.000 m)^0,7`, com teto em `H_MAX`.
- **Mar:** `profundidade = P_MAR × (−elev / 4.000 m)^0,5`, com teto em `P_MAX`.
- **Detalhe:** `h = h_base + relevo_procedural(bioma) × aspereza_real`, onde a aspereza real é o desvio padrão da elevação dentro da célula, normalizado de 0 a 1. Uma planície real (Pampa) fica lisa; uma serra real (Serra do Mar) ganha colinas e ravinas do `world-relief-field.ts`.
- **Litoral:** a linha de costa é a isolinha de elevação 0 interpolada, deformada por ruído de 3 a 8 m para não ficar com degraus de célula.

### 4. Bioma do ponto

#### 4.1. Fontes

| Dado                                            | O que diz                                                                                   | Grade usada                                             | Licença                                                                |
| :---------------------------------------------- | :------------------------------------------------------------------------------------------ | :------------------------------------------------------ | :--------------------------------------------------------------------- |
| **ETOPO 2022** (NOAA NCEI)                      | elevação da terra e do fundo do mar                                                         | 60″ reduzida para 0,25°                                 | CC0 (domínio público), conferido no catálogo data.gov                  |
| **MODIS MCD12C1** (NASA LP DAAC), classes IGBP  | o que cobre o chão: floresta, savana, campo, arbusto, deserto, brejo, gelo, cultivo, cidade | 0,05° reduzida para 0,25° (classe mais comum + frações) | dados da NASA sem restrição de uso, com citação (conferir no download) |
| **Köppen-Geiger 1991–2020** (Beck et al., 2023) | tipo de clima: tropical, árido, temperado, continental, polar                               | 0,5° ou 0,1° reduzida para 0,25°                        | artigo em CC BY 4.0; licença do arquivo a conferir no download         |
| **Vulcões do Holoceno** (Smithsonian GVP)       | posição dos vulcões ativos nos últimos 12 mil anos                                          | lista de pontos                                         | uso livre com citação (conferir no download)                           |

Uma célula de 0,25° vale ~7 m de leste a oeste e ~14 m de norte a sul no jogo. O gerador interpola entre células e o ruído procedural cuida do detalhe.

#### 4.2. Cobertura do solo (MODIS) para bioma do jogo

A cobertura do solo diz o que existe no lugar; o Köppen desempata e escolhe espécies e estações.

| Classe IGBP                         | Bioma do jogo hoje                                      | Bioma da fase 2 (quando existir)                       |
| :---------------------------------- | :------------------------------------------------------ | :----------------------------------------------------- |
| 1 Floresta de coníferas perene      | `floresta` (com `pinheiro` e abeto)                     | taiga                                                  |
| 2 Floresta latifoliada perene       | `floresta`                                              | selva tropical (se Köppen A)                           |
| 3 Floresta de coníferas caducifólia | `floresta`                                              | taiga                                                  |
| 4 Floresta latifoliada caducifólia  | `floresta` (caducifólias)                               | —                                                      |
| 5 Floresta mista                    | `floresta`                                              | mata de araucária (se Köppen Cfb/Cwb no Sul do Brasil) |
| 6 Arbustos fechados                 | `bosque`                                                | —                                                      |
| 7 Arbustos abertos                  | `planicie` (Köppen B) ou `capimAlto`                    | —                                                      |
| 8 Savana arborizada                 | `capimAlto`                                             | —                                                      |
| 9 Savana                            | `capimAlto`                                             | —                                                      |
| 10 Campo                            | `campo`, com manchas de `campoFlorido` em clima C       | —                                                      |
| 11 Área úmida permanente            | `pantano`                                               | mangue (se costa tropical)                             |
| 12 Cultivo                          | vegetação natural pelo Köppen (§4.3)                    | —                                                      |
| 13 Cidade                           | vegetação natural pelo Köppen (§4.3)                    | —                                                      |
| 14 Mosaico de cultivo e vegetação   | vegetação natural pelo Köppen (§4.3)                    | —                                                      |
| 15 Neve e gelo                      | `pedreira` com neve                                     | gelo                                                   |
| 16 Solo exposto                     | `deserto` (Köppen BWh) ou `pedreira` (frio ou montanha) | tundra (se Köppen ET)                                  |
| 0 Água                              | mar ou lago                                             | —                                                      |

O jogo não tem cidades nem lavouras reais: onde a Terra tem cultivo ou cidade, entra a **vegetação natural** que o clima daria ali.

#### 4.3. Vegetação natural pelo clima (Köppen)

| Köppen                       | Clima                                     | Bioma natural no jogo                                |
| :--------------------------- | :---------------------------------------- | :--------------------------------------------------- |
| Af, Am                       | tropical úmido e de monção                | `floresta` (selva na fase 2)                         |
| Aw, As                       | savana tropical                           | `capimAlto`                                          |
| BWh                          | deserto quente                            | `deserto`                                            |
| BWk                          | deserto frio                              | `planicie` (deserto frio na fase 2)                  |
| BSh                          | estepe quente                             | `capimAlto` ralo                                     |
| BSk                          | estepe fria                               | `planicie`                                           |
| Csa, Csb, Csc                | mediterrâneo                              | `bosque` com manchas de `campoFlorido`               |
| Cwa, Cwb, Cwc                | subtropical de inverno seco e de altitude | `bosque` e `campo` (araucária na fase 2 em Cwb)      |
| Cfa                          | subtropical úmido (Joinville)             | `floresta` (mata atlântica e de araucária na fase 2) |
| Cfb, Cfc                     | oceânico                                  | `floresta` e `bosque`                                |
| Dfa, Dfb, Dwa, Dwb, Dsa, Dsb | continental                               | `floresta` mista e `bosque`                          |
| Dfc, Dfd, Dwc, Dwd, Dsc, Dsd | subártico                                 | `floresta` de coníferas (taiga na fase 2)            |
| ET                           | tundra                                    | `pedreira` e `planicie` (tundra na fase 2)           |
| EF                           | gelo permanente                           | `pedreira` com neve (gelo na fase 2)                 |

#### 4.4. Biomas que não saem do dado direto

- **`pantano`:** além da classe 11, nasce onde o relevo real é muito plano (inclinação abaixo de 0,5%), baixo, de clima úmido (A, Cfa, Dfb) e com muito escoamento da hidrologia (o Pantanal, a Amazônia de várzea, o Okavango).
- **`pedreira`:** onde a aspereza real é alta e a elevação real passa de ~2.000 m, em qualquer clima (Andes, Alpes, Himalaia, Rochosas), e na classe 16 fria.
- **`vulcanico`:** um disco de 1 a 3 hexágonos em volta de cada vulcão ativo do Holoceno, mais largo nos que entraram em erupção nos últimos 100 anos. Fora deles, o bioma vulcânico some (hoje ele aparece por ruído em qualquer lugar).
- **`campoFlorido`:** continua procedural, em manchas dentro de `campo` e `bosque` de clima C e D, porque nenhum mapa global marca prados floridos.

#### 4.5. Transições

As fronteiras entre biomas saem da interpolação dos pesos entre células de 0,25°, com a mesma deformação de borda que o código já usa (`BIOME_FIELD.WARP`, ~110 m) e a faixa de 60 m de [biomas-e-ecologia.md](biomas-e-ecologia.md) §7. Assim a borda do Saara não vira uma linha reta.

### 5. Arquivo da Terra (dado versionado)

Seguindo a decisão do gerador §4 (arquivo pequeno gerado por script e versionado, lido pelo cliente e pelo servidor):

- **Script:** `scripts/world/build-earth-atlas.py`, roda uma vez por mapa (no PC do responsável, porque a nuvem de desenvolvimento não alcança os servidores da NOAA e da NASA). Baixa os quatro dados, reduz para 0,25° e grava `world-earth.<mapa>.bin`.
- **Conteúdo por célula** (1.440 × 720 = ~1,04 milhão de células): elevação (int16), aspereza (uint8), classe IGBP dominante (uint8), fração de floresta (uint8), Köppen (uint8) e distância ao vulcão mais próximo (uint8). ~7 MB cru, ~1,5 a 2 MB comprimido.
- **Hidrologia:** o mesmo script roda o _priority-flood_ do gerador §4 sobre a elevação real e grava os rios e lagos no arquivo de hidrologia já decidido.
- **Ilhas:** células de terra com área real acima de 20 km² nunca ficam abaixo do nível do mar depois da redução (vira um rochedo de pelo menos um hexágono).
- **Leitura:** o shared ganha uma interface pura `EarthAtlas.sample(lat, lon)`; o worker do cliente carrega o arquivo antes de gerar o terreno, e a API carrega no boot para validar coleta e combate com os mesmos números.

### 6. Estações pelo calendário real

[biomas-e-ecologia.md](biomas-e-ecologia.md) §3.1 aprovou em 2026-12-19 um ciclo de estações de 7 dias reais cada, igual para todos. Com o céu e o clima reais, isso fica incoerente: o jogo mostraria inverno com o sol de verão de Joinville. A proposta é trocar pelo **calendário real por hemisfério**:

- A estação de cada ponto sai da latitude mapeada e da data real (verão de dezembro a fevereiro no hemisfério sul, de junho a agosto no norte).
- Nos trópicos (latitude abaixo de ~23°), a estação é seca ou chuvosa, pela chuva real dos últimos dias da célula, e não muda a cor das folhas como no clima temperado.
- As tabelas de cor do §3.1 continuam valendo, só muda o relógio que escolhe a coluna.

### 7. Raridade, coleta e fauna

- **Raridade** ([raridade-e-qualidade.md](raridade-e-qualidade.md)): os fatores de local continuam. A afinidade com o bioma passa a ser com o bioma real, e a idade da mata ganha um bônus onde a Terra ainda tem floresta primária (fração de floresta alta). O perigo continua pela distância da praça.
- **Coleta** ([lifeskills-e-coleta.md](lifeskills-e-coleta.md)): pesca ganha peso, porque o mar e os rios reais ocupam a maior parte do mapa. Minérios continuam procedurais; uma ideia para depois é seguir a geologia real (ferro em Carajás, cobre no Atacama), com GDD próprio.
- **Fauna** ([biomas-e-ecologia.md](biomas-e-ecologia.md) §6): sem mudança de regra; cada bioma real usa a tabela do bioma do jogo.

## Fórmulas

| Variável  | Significado                                    | Unidade | Valor proposto  |
| :-------- | :--------------------------------------------- | :------ | :-------------- |
| `elev`    | elevação real (ETOPO)                          | m       | −10.900 a 8.850 |
| `H_TERRA` | altura de jogo de uma montanha real de 4.000 m | m       | 220             |
| `H_MAX`   | teto da altura de jogo                         | m       | 400             |
| `P_MAR`   | profundidade de jogo de um mar real de 4.000 m | m       | 30              |
| `P_MAX`   | teto da profundidade                           | m       | 60              |
| `a`       | aspereza real normalizada                      | razão   | 0 a 1           |

- **Terra:** `h_base = min(H_MAX; H_TERRA × (elev / 4.000)^0,7)`
- **Mar:** `profundidade = min(P_MAX; P_MAR × (−elev / 4.000)^0,5)`
- **Altura final:** `h = h_base + relevo_procedural × (0,25 + 0,75 × a)`

**Exemplos:**

- Joinville (~5 m reais): `h_base = 220 × (5 / 4.000)^0,7 ≈ 2 m`, plano, praça calma.
- Planalto de Curitiba (~930 m): `220 × 0,2325^0,7 ≈ 79 m`.
- Everest (8.850 m): `220 × 2,21^0,7 ≈ 384 m`, abaixo do teto de 400 m.
- Atlântico a 4.000 m de fundo: 30 m de água no jogo; plataforma continental a 100 m: `30 × 0,025^0,5 ≈ 4,7 m`.

## Casos de Borda

- **Costura dos polos** (`MEL-62`): os dois lados são gelo e mar, sem degrau de bioma.
- **Antimeridiano (180°):** o arquivo é periódico em longitude, igual ao mapa.
- **Praça:** a área calma em volta da praça vence o dado real (Joinville fica plana e com `campo` perto da praça, como hoje).
- **Célula de cultivo em clima que daria floresta:** vira floresta natural. Quem quiser ver lavoura terá de plantar (`MEL-35`).
- **Ilha menor que um hexágono e sem os 20 km²:** some no mar.
- **Mapa sem arquivo da Terra** (teste ou erro de carga): cai no gerador procedural atual, para nada quebrar.

## Dependências

- **Consome:** [ceu-e-clima-real.md](ceu-e-clima-real.md) (mapa ↔ Terra), [gerador-procedural-do-mundo.md](gerador-procedural-do-mundo.md) (pipeline, hidrologia, detalhe), [biomas-e-ecologia.md](biomas-e-ecologia.md) (tabelas e estações), [catalogo-de-relevo-e-estruturas.md](catalogo-de-relevo-e-estruturas.md) (relevo por bioma).
- **É consumido por:** terreno e vegetação no cliente, validação de coleta e combate na API, [raridade-e-qualidade.md](raridade-e-qualidade.md), [lifeskills-e-coleta.md](lifeskills-e-coleta.md), mapa do mundo (`world-atlas-map.ts`), clima visual (a chuva cai no bioma real).

## Ajustes

| Ajuste                         |           Valor | Faixa segura |
| :----------------------------- | --------------: | :----------- |
| Grade do arquivo da Terra      |           0,25° | 0,1° a 0,5°  |
| `H_TERRA`                      |           220 m | 150 a 300 m  |
| Expoente da terra              |             0,7 | 0,5 a 0,9    |
| `P_MAR`                        |            30 m | 15 a 50 m    |
| Ruído do litoral               |         3 a 8 m | 2 a 12 m     |
| Área mínima de ilha mantida    |    20 km² reais | 5 a 100 km²  |
| Raio do bioma vulcânico        | 1 a 3 hexágonos | 1 a 5        |
| Limite de "plano" para pântano |            0,5% | 0,2% a 1%    |

## Requisitos de Arte/Áudio/UI

- **Arte:** nenhum modelo novo neste plano. Os biomas da fase 2 (selva, taiga, tundra, gelo, costa, araucária) passam a fazer falta, porque a Terra tem todos; entram no lote único de modelos do fim.
- **UI:** o mapa do mundo mostra os continentes reais; os créditos ganham NOAA, NASA, Beck et al. e Smithsonian.

## Critérios de Aceite

- **Dado** o ponto do mapa de Joinville, **quando** o gerador roda, **então** o bioma é `floresta` ou `campo` da praça e a altura fica abaixo de 5 m (unitário com um arquivo de teste).
- **Dado** o ponto mapeado do Saara central (23° N, 13° L), **quando** o gerador roda, **então** o bioma é `deserto` (unitário).
- **Dado** o ponto mapeado do meio do Atlântico, **quando** o gerador roda, **então** é mar com profundidade acima de 20 m (unitário).
- **Dado** a ilha da Islândia, **quando** o gerador roda, **então** há `vulcanico` em volta dos vulcões ativos (unitário).
- **Dado** a mesma posição, **quando** o cliente e a API amostram, **então** bioma e altura são iguais (unitário no shared).
- **Visual (PC do responsável):** contornos dos continentes reconhecíveis no mapa do mundo e transições sem linha reta, em `1440×900` e `375×812`.

## Plano de Implementação

Cada fase é um lote com um push direto na `main`, depois das checagens na nuvem.

1. **Este doc** e os ajustes nos docs ligados (gerador, biomas, índice, backlog).
2. **Shared, sem dado real ainda:** interface `EarthAtlas`, tabelas IGBP → bioma e Köppen → bioma, fórmulas do relevo e um arquivo de teste pequeno (alguns pontos conhecidos), com testes Vitest. O gerador atual segue como reserva quando não há arquivo.
3. **Script do arquivo da Terra** (`scripts/world/build-earth-atlas.py`) com testes do que roda sem internet; o download e a geração do arquivo real ficam na lista "Para a versão local".
4. **Gerador lendo o arquivo:** `sampleBiomeWeights` e a altura natural passam a usar o arquivo quando ele existe; carga no worker do cliente e no boot da API.
5. **Hidrologia real** (gerador §4 com a elevação real) e **estações pelo calendário real** (§6, se aprovado).
6. **Biomas da fase 2** conforme os modelos ficarem prontos.

### Para a versão local (PC do responsável)

- Rodar `scripts/world/build-earth-atlas.py` (baixa ETOPO, MODIS, Köppen e GVP) e conferir as licenças dos três últimos na página de download.
- Conferir no navegador os continentes no mapa do mundo, a praça em Joinville e as transições.

## Questões em Aberto

- **Terra e mar reais:** aceitar que ~71% do mapa vire mar, como na Terra? Recomendação: sim, porque é o único jeito de o tornado do leste dos EUA cair nos EUA e de o Saara ficar na África.
- **Estações pelo calendário real** no lugar do ciclo de 7 dias aprovado em 2026-12-19? Recomendação: sim, pela coerência com o céu e o clima reais.
- **Minérios pela geologia real:** fica para um GDD próprio, se o responsável quiser.
