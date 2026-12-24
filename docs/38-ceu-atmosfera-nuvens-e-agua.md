# 38 — Céu realista, atmosfera redonda, nuvens e água do planeta

> **Pedido do responsável (2026-12-22, com print a 686 m de altura em voo livre):** "eu não consegui entender como funciona o dia/noite no jogo. Conforme fui andando foi clareando a noite. Eu não tinha pensado nisso mas achei genial. Como o mundo é redondo, parte dele deve ser clareado pelo sol e outra parte pela lua. Agora esse céu está medonho. Eu não sei o que é essa nevoa. mas eu acredito que o planeta é redondo e o céu é plano e isso que causa esse efeito no horizonte. Pense que o planeta no jogo tem a terra, mas fora da terra tem a estratosfera que deve ser redonda também. E que também poderia ser o limite de altura até onde o personagem consegue voar. Mas eu quero um ceu mais realista. O sol bate na camada de gas e reflete a luz igual na vida real. Conforme vc fica mais alto mais escuro fica por conta do ar ser rarefeito. Acredito que com essa mudança o horizonte fique mais bonito. Também não quero que nuvens façam parte do céu, mas que sejam elementos separados que irão compor esse planeta."
> **Complemento (mesmo dia):** "também precisa melhorar a qualidade da agua e dos oceanos, coloque isso na lista de coisas para gerar um planeta realista e descente".
> **Estado (2026-12-23):** o responsável aprovou as cinco sugestões do §11 ("pode seguir", 02:03 UTC). Em implementação: `MEL-70`, `MEL-68` e `MEL-69` no 1º lote (§13); `MEL-72`, `MEL-71` e `MEL-73` em seguida. Itens em [`00-fila`](00-fila-prioritaria-melhorias.md).
> **Complementa:** [céu e clima real](design-de-jogo/ceu-e-clima-real.md) (`MEL-62`), [estações e duração real](design-de-jogo/estacoes-e-duracao-real.md), [doc 37](37-vista-de-longe-e-relevo.md) (vista de longe, névoa §4, fases C, E e F), [coerência bioma, relevo, clima e mares](design-de-jogo/coerencia-bioma-relevo-clima.md) §8 e §12 (escala do planeta, ainda sem escolha) e [doc 29](29-plano-desempenho-do-mundo-3d.md).
> **Regras do responsável que valem aqui:** nada some ou perde detalhe pela distância (2026-12-22); "sempre melhorar os gráficos e melhorar o desempenho, nunca fazer um prejudicando o outro" (2026-12-22); tempo real sem aceleração (noite, chuva, nuvens e estações); mundo fictício e procedural.

---

## 1. Resumo para leigos

1. **O dia e a noite já seguem um planeta redondo, e isso fica.** Cada ponto do mapa é um ponto da Terra (leste = longitude, norte = latitude). Andar para leste é andar para outro fuso: o sol nasce para quem está mais a leste antes. No print você estava a ~4,4 km a leste da praça, o que no jogo equivale ao outro lado do mundo, onde já eram ~8h50 da manhã enquanto em Joinville eram 22h27 (§2).
2. **A "névoa" do print é uma emenda.** O planeta é desenhado curvo, mas o céu é calculado como se você estivesse sempre a 2 m do chão e com o horizonte reto na altura dos olhos. Lá no alto, o chão curvo some uns 9° abaixo desse horizonte reto, e o jogo pinta esse buraco com a cor da névoa. Por cima disso, a névoa do ar é igual em todo lugar e da mesma cor, então montanhas e buraco viram uma parede clara (§3). Seu palpite estava certo.
3. **A proposta é uma atmosfera redonda de verdade** em volta do planeta, calculada como na vida real (a luz do sol espalhada pelo ar), que escurece quando você sobe e cujo topo vira o teto do voo. O horizonte passa a ser a curva do planeta com a borda azul da atmosfera, sem emenda (§4 a §7).
4. **Nuvens saem do céu** e viram objetos do mundo: cada nuvem tem lugar, altura e tamanho, anda com o vento real, faz sombra no chão, chove de baixo dela e dá para voar por dentro e por cima (§8).
5. **Água e oceanos** ganham fundo de verdade, cor pela profundidade, ondas pelo vento real, reflexo do céu novo, espuma na costa, rios e lagos com água, e visão debaixo d'água (§9).
6. **Desempenho:** a técnica proposta para o céu custa menos que a de hoje (hoje cada pixel de céu faz ~72 contas de ar por quadro; a nova lê tabelas prontas). O que pesa mais são as nuvens e o reflexo da água; o plano de custo está no §10.
7. **Decisões que são suas** estão no §11 (escala do planeta, teto de voo, quanto o ar é "comprimido" para o efeito aparecer, fundo do mar e mergulho, reflexo da água).

## 2. Como funciona o dia e a noite hoje

- **Onde:** [`world-sky.controller.ts`](../apps/web/src/app/features/world-sandbox/services/world-sky.controller.ts) (`computeAstro`, uma vez por segundo) chama `earthCoordinatesAt` ([`world-earth-map.ts`](../packages/shared/src/domain/world-earth-map.ts)) com a posição **da câmera** e calcula o sol, a lua e as estrelas para aquele ponto da Terra, no horário real (`skySnapshotAt`).
- **Conta:** o mapa tem ~9.976 m de leste a oeste e cobre 360° de longitude; ~10.020 m de norte a sul cobrem 180° de latitude. Então **1 km para leste = 36° de longitude = 2,4 horas de diferença no sol**, e 1 km para norte = ~18° de latitude.
- **O print:** posição `x 4427, z 1877` → longitude ~110,9° L e latitude ~7,4° N (a âncora da praça é Joinville, 26,3° S e 48,85° O). Às 01h27 UTC (22h27 em Joinville) a hora solar ali era ~08h50. Por isso clareou enquanto você andava: correndo a 8,4 m/s, o sol "anda" 2,4 horas a cada ~2 minutos.
- **O que fica:** a regra continua igual em qualquer escala. Se o planeta crescer para 200 × 200 km (proposta do doc de coerência §12), 1 km para leste passa a ser ~7 minutos de sol, que é bem mais natural ao andar e ainda dá o efeito "cada lado do planeta numa hora".
- **Uma incoerência pequena que hoje existe:** o chão é curvado com raio de 60 km ([`world-curvature.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-curvature.model.ts)), mas o sol muda 36° por km, como se o planeta tivesse 1,6 km de raio. Ninguém percebe andando, mas de muito alto daria para ver a linha entre dia e noite no lugar errado da curva. Com o planeta de 200 km a diferença cai para ~2× e some na prática (decisão D1, §11).
- **Detalhe a corrigir junto:** o mapa dá a volta (é periódico) a cada ~10 km, mas o terreno distante é desenhado até ~17 km. De muito alto dá para ver a mesma serra duas vezes. Com o planeta maior isso também some.

## 3. Por que o céu do print está feio (causa real)

| #   | O que acontece                                                                                                                                                                                                               | Onde                                                                                                                              | Efeito no print                                                              |
| :-- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------- |
| 1   | O céu é um domo preso na câmera (`infiniteDistance`). O horizonte do céu fica sempre a 0°, na altura dos olhos, em qualquer altitude.                                                                                        | [`world-sky-dome.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-sky-dome.view.ts)                            | Céu "plano"                                                                  |
| 2   | O chão é curvado no vertex shader com raio de 60 km. A 686 m de altura, o horizonte real do planeta fica a ~9 km de distância e **8,7° abaixo** do horizonte do céu.                                                         | `PlanetCurvaturePlugin`                                                                                                           | Sobra uma faixa entre o fim do chão e o começo do céu                        |
| 3   | O shader do domo pinta tudo abaixo de ~4° com a cor da névoa (`hazeColor`), e trava a direção do céu em `rd.y ≥ 0,004` (abaixo do horizonte o céu repete a cor do horizonte).                                                | `skyFragment` em [`world-sky-shaders.data.json`](../apps/web/src/app/features/world-sandbox/services/world-sky-shaders.data.json) | A faixa de 0° a −8,7° vira uma parede azul-acinzentada clara                 |
| 4   | A névoa do ar é exponencial e igual em todo o espaço: ~22 km de visibilidade no chão, afinando com a altitude até um piso de 40%, sempre na mesma cor da faixa. A 686 m ela apaga ~35% de uma montanha a 3 km e ~72% a 9 km. | [`world-aerial-haze.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-aerial-haze.model.ts)                    | As montanhas somem na mesma cor da faixa                                     |
| 5   | O espalhamento de Rayleigh e Mie já existe no shader, mas com a Terra de verdade (6.360 km) e com a câmera **fixa a 2 m do chão**. A altura do voo não entra na conta.                                                       | `scatter()` no mesmo shader                                                                                                       | O céu não escurece quando você sobe; a 686 m ou a 9 km é o mesmo azul        |
| 6   | As nuvens são desenhadas no domo como duas camadas planas (1,6 km e 8 km).                                                                                                                                                   | mesmo shader                                                                                                                      | Ao voar acima de 1,6 km, as nuvens continuam "lá em cima", projetadas errado |
| 7   | A água reflete o céu com uma cor fixa pelo ângulo (fresnel), sem reflexo do céu de verdade.                                                                                                                                  | [`world-terrain.mesh.ts`](../apps/web/src/app/features/world-sandbox/services/world-terrain.mesh.ts)                              | Mar e lagos chapados (ciano no print)                                        |

Resumo: **planeta redondo com céu plano** (itens 1 a 3) e **ar sem altura** (itens 4 e 5). O conserto é um só: a atmosfera precisa ser uma casca redonda em volta do mesmo planeta que o chão usa, e tanto o céu quanto a névoa precisam sair dela.

## 4. Requisitos

### 4.1 Céu e atmosfera (`MEL-68`)

| ID     | Requisito                                                                                                                                                                                                                                            |
| :----- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CEU-01 | A atmosfera é uma casca esférica em volta do planeta, com o **mesmo centro e raio** da curvatura do chão. Não existe mais domo preso na câmera nem horizonte fixo em 0°.                                                                             |
| CEU-02 | A cor do céu vem do espalhamento da luz do sol (Rayleigh: azul de dia, laranja e vermelho no nascer e pôr do sol) e da névoa fina do ar (Mie: brilho branco em volta do sol), calculados **a partir da posição real da câmera** (altitude incluída). |
| CEU-03 | Quanto mais alto, mais escuro: o azul fica mais fundo com a altitude, o brilho em volta do sol diminui e, perto do teto, o céu fica quase preto **de dia**, com o sol branco e estrelas fracas visíveis.                                             |
| CEU-04 | O horizonte do céu desce junto com o do planeta. Do alto se vê a curva do chão com uma borda azul brilhante (o "limbo" da atmosfera) e o espaço escuro acima. Nunca aparece faixa de cor chapada entre o chão e o céu.                               |
| CEU-05 | O dia e a noite continuam pela posição no planeta (§2). Na linha entre dia e noite, o céu fica no tom de crepúsculo do lado do sol e escuro do outro, como visto do alto na vida real.                                                               |
| CEU-06 | A lua ilumina o céu e o chão pela fase real (já existe, `moonLight`); as estrelas, a Via Láctea e a lua são vistas **através** da atmosfera (somem de dia perto do chão, aparecem no alto).                                                          |
| CEU-07 | Nuvens não fazem parte do céu (§8).                                                                                                                                                                                                                  |
| CEU-08 | Sem cor de horizonte inventada: o fundo do terreno se mistura com o céu pela mesma conta de ar, não por uma cor escolhida à mão (`hazeColor` some).                                                                                                  |

### 4.2 Perspectiva aérea, a "névoa" de verdade (`MEL-69`)

| ID     | Requisito                                                                                                                                                                                                                                   |
| :----- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AER-01 | A névoa de distância de todos os materiais (terreno, grama, copas, cartazes do horizonte, pedras, avatares, água) sai da mesma atmosfera do céu: quanto ar existe **entre a câmera e o ponto**, e de que cor esse ar está naquele instante. |
| AER-02 | O ar é mais denso perto do chão e mais fino no alto: olhando de cima para baixo há menos névoa que olhando reto num vale; montanhas altas ficam mais nítidas que o fundo de um vale à mesma distância.                                      |
| AER-03 | Com tempo limpo, o horizonte fica nítido e azulado, sem parede branca. Com neblina, chuva ou neve reais, a visibilidade real do clima (`MEL-62`) continua valendo e fica mais densa perto do chão.                                          |
| AER-04 | No pôr do sol, o ar distante fica quente do lado do sol; à noite, escuro e azulado.                                                                                                                                                         |
| AER-05 | Substitui a névoa exponencial uniforme do [doc 37 §4](37-vista-de-longe-e-relevo.md#4-atmosfera-fase-a) e fecha a parte de névoa que ainda estava no `MEL-60`.                                                                              |

### 4.3 Teto de voo e ar rarefeito (`MEL-70`)

| ID     | Requisito                                                                                                                                                                     |
| :----- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| VOO-01 | O voo é mecânica do jogo e tem um teto: a camada alta da atmosfera. A altitude máxima vale no cliente e no servidor (`WORLD_SYNC_LIMITS.WORLD_MAX_ALTITUDE_M`, hoje 9.000 m). |
| VOO-02 | Chegar ao teto não é uma parede seca: no último trecho o personagem perde força de subida até parar (resistência suave), com o céu já quase preto avisando.                   |
| VOO-03 | Ar rarefeito também tem efeito de jogo (proposta): o fôlego cai mais rápido acima de uma altitude, para dar sentido a subir. Valores no `MEL-70`, sem mudar o combate.        |
| VOO-04 | O teto acompanha a curva do planeta (altitude medida do nível do mar, não de um plano).                                                                                       |

### 4.4 Nuvens como elementos do planeta (`MEL-71`)

| ID     | Requisito                                                                                                                                                                                          |
| :----- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NUV-01 | Cada nuvem é um elemento do mundo com posição, altura da base, espessura, tipo (cúmulo, estrato, cúmulo-nimbo, cirro) e vida (nasce, cresce, chove, se desfaz), no tempo real.                     |
| NUV-02 | As nuvens seguem a cobertura e o vento **reais** da célula de clima (`MEL-62`): a fração do céu coberta, as camadas baixa, média e alta e a direção do vento continuam vindo da previsão.          |
| NUV-03 | Todos os jogadores veem as mesmas nuvens no mesmo lugar (determinístico pelo relógio do servidor e pela previsão, como o vento do `MEL-57`).                                                       |
| NUV-04 | Dá para voar por baixo, por dentro (fica tudo branco e úmido) e por cima (mar de nuvens com o sol batendo). A altura das nuvens segue a curva do planeta.                                          |
| NUV-05 | Nuvem faz sombra no chão (fase F do doc 37) e a chuva e a neve caem de debaixo da nuvem que está chovendo, não do céu inteiro. Relâmpago sai do cúmulo-nimbo; o funil de tornado sai da base dele. |
| NUV-06 | As nuvens recebem a luz do sol e da lua pela mesma atmosfera (douradas no pôr do sol, escuras por baixo quando grossas) e também ficam azuladas pela distância.                                    |
| NUV-07 | Nada some pela distância: uma nuvem a 40 km continua lá, desenhada com menos passos de cálculo, mas com a mesma forma.                                                                             |

### 4.5 Água e oceanos (`MEL-72` superfície, `MEL-73` fundo, rios e lagos)

| ID     | Requisito                                                                                                                                                                                                                                                   |
| :----- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AGU-01 | Mar com fundo de verdade: praia rasa, plataforma, talude e mar aberto fundo, gerados no pacote compartilhado (hoje o mar tem no máximo 0,75 m de fundo em [`world-terrain-field.ts`](../packages/shared/src/domain/world-terrain-field.ts)).                |
| AGU-02 | Cor pela profundidade: transparente na beira, turquesa no raso, azul fundo e escuro no mar aberto. A luz vermelha some primeiro com a profundidade, como na vida real.                                                                                      |
| AGU-03 | Ondas que dependem do vento real da região: mar calmo com vento fraco, ondulação longa e cristas com espuma em tempestade. Rios correm na direção da descida; lagos quase parados.                                                                          |
| AGU-04 | Reflexo do céu **novo** (o mesmo da atmosfera do §5): pôr do sol refletido no mar, céu escuro refletido à noite, brilho do sol e da lua na água. Montanhas e árvores refletidas onde der (§9.4).                                                            |
| AGU-05 | Espuma na arrebentação da costa, nas pedras, nas cristas de onda e nas cachoeiras.                                                                                                                                                                          |
| AGU-06 | Rios nos vales e lagos nas dolinas com água de verdade (nível próprio, não o nível do mar), ligados à hidrologia do gerador (`MEL-45`).                                                                                                                     |
| AGU-07 | Debaixo d'água: cor e névoa da água, raios de luz e cáusticas no fundo raso, linha d'água na câmera ao atravessar a superfície.                                                                                                                             |
| AGU-08 | A água segue a curvatura do planeta (já segue) e recebe a perspectiva aérea do `MEL-69` como todo o resto.                                                                                                                                                  |
| AGU-09 | Estações reais: lagos e rios rasos congelam em inverno frio de verdade (pela geada seguida da célula, já calculada no `WeatherModule`); chuva marca a superfície.                                                                                           |
| AGU-10 | Os discos cinzentos que apareciam sobre o mar já foram corrigidos à parte (`cdea785`: a água tinha ~580 m entre vértices e descia abaixo da curva, deixando o fundo raso aparecer; agora tem no máximo 120 m). A malha radial do §9.3 mantém essa garantia. |

## 5. Proposta técnica do céu (`MEL-68`)

### 5.1 Técnica

A técnica proposta é a de tabelas pré-calculadas (LUTs) de Sébastien Hillaire, a mesma família usada nos motores comerciais atuais ([artigo, EGSR 2020](https://diglib7.eg.org/bitstream/handle/10.1111/cgf14050/v39i4pp013-022.pdf); referência de céu e nuvens físicos do [Frostbite](https://media.contentapi.ea.com/content/dam/eacom/frostbite/files/s2016_pbs_frostbite_sky_clouds.pdf)). Em vez de cada pixel do céu fazer dezenas de passos pelo ar a cada quadro, quatro texturas pequenas guardam a conta pronta:

| Tabela                      | Tamanho                              | O que guarda                                                                          | Quando recalcula                                                                                                                                    |
| :-------------------------- | :----------------------------------- | :------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------- |
| Transmitância               | 256 × 64                             | Quanto da luz atravessa o ar de cada altura em cada direção                           | Só quando mudam raio, espessura ou densidade do ar (praticamente nunca)                                                                             |
| Espalhamento múltiplo       | 32 × 32                              | A luz que quica várias vezes no ar (deixa o céu mais claro e o crepúsculo mais longo) | Idem                                                                                                                                                |
| Vista do céu                | ~192 × 108                           | A cor do céu em todas as direções a partir da câmera                                  | Quando a câmera sobe, desce ou anda o bastante, ou o sol muda (o sol anda 0,25° por minuto no tempo real); na prática uma vez a cada poucos quadros |
| Volume de perspectiva aérea | 32 × 32 × 32 (WebGL2 tem textura 3D) | A névoa e a luz do ar entre a câmera e cada distância, por direção na tela            | A cada quadro (custo baixo), usado pelo `MEL-69`                                                                                                    |

### 5.2 Planeta e ar

- **Centro e raio:** o centro do planeta fica embaixo da câmera, à distância do raio da curvatura (`PLANET_CURVATURE.RADIUS_M`), e o mesmo número alimenta chão, água, atmosfera e nuvens. Uma única constante, para nunca mais haver emenda.
- **Ar:** densidade exponencial com a altura (Rayleigh e Mie) e camada de ozônio (dá o azul mais puro no crepúsculo). A espessura e as escalas de altura são ajustáveis; a decisão D3 diz se ficam reais (8 km e 1,2 km) ou comprimidas para o efeito aparecer no voo do jogo (proposta 2,5 km e 0,6 km, topo a ~15 km).
- **Desenho:** o céu vira um passo de tela cheia que lê a tabela de vista do céu (sem domo preso na câmera). O sol é um disco com a cor depois de atravessar o ar (vermelho baixo no horizonte); lua, estrelas e Via Láctea passam pela transmitância e somem de dia perto do chão, aparecendo no alto.
- **O que sai:** `hazeColor`, a mistura abaixo de 4°, a trava `rd.y ≥ 0,004`, a conta com a Terra real e a câmera fixa a 2 m, e o `clearColor` usado como fundo.
- **O que fica:** relógio, astronomia, `skyLightState` (luz direcional e ambiente), `skyTint` dos shaders próprios, estrelas reais, lua com fase, clima real. A luz ambiente e a do sol passam a sair também da transmitância (sol mais vermelho e mais fraco quando baixo, por conta e não por tabela de cores).
- **Exposição:** com o céu escuro no alto e claro no chão, a exposição da câmera passa a seguir a luminância do céu, devagar, como o olho.

### 5.3 Arquivos tocados (previsão)

`world-sky-dome.view.ts` (vira o passo do céu), `world-sky-shaders.data.json`, `world-sky.controller.ts`, `world-sky-light.model.ts`, `world-sky-stars.view.ts`, `world-sky-moon.view.ts`, `world-curvature.model.ts` (constante única do planeta), `world-view-profile.model.ts` (o diâmetro do domo deixa de existir). Novo modelo puro com as constantes do ar e testes de valores conhecidos (céu azul ao meio-dia, avermelhado no pôr do sol, quase preto no teto).

## 6. Proposta técnica da perspectiva aérea (`MEL-69`)

- Um plugin de material no mesmo padrão do `PlanetCurvaturePlugin` (`AtmospherePerspective`) troca a névoa padrão do Babylon (`FOGMODE_EXP`) por uma leitura do volume 3D do §5.1: `cor final = cor do objeto × transmitância + luz do ar`. Os shaders próprios (grama, copas, cartazes do horizonte, terreno, água) recebem o mesmo trecho de GLSL.
- A neblina do clima (visibilidade real abaixo de 10 km) entra como densidade extra **perto do chão** dentro da mesma conta, em vez de uma segunda névoa.
- `world-aerial-haze.model.ts`, `applyWorldHaze` e `tintWaterHorizon` são substituídos; o doc 37 §4 recebe nota apontando para cá.
- Fecha a névoa do `MEL-60`. Sol e nuvens do `MEL-60` já tinham ido para o `MEL-62`, e a água vai para o `MEL-72`; com isso o `MEL-60` fica todo coberto.

## 7. Teto de voo (`MEL-70`)

- Teto proposto: **12 km** de altitude, com o topo da atmosfera a ~15 km (decisão D2). Hoje o limite do servidor é 9 km.
- No último 1 km a velocidade de subida cai até zero (VOO-02). O servidor confere a mesma regra em [`world-movement-rules.ts`](../packages/shared/src/domain/world-movement-rules.ts) e no schema de `world-sync`.
- Fôlego: acima de uma altitude (proposta 6 km) o gasto aumenta aos poucos. Fica atrás de uma constante, para ajustar jogando.
- Precisão: com o mapa de 10 km nada muda; com 200 km a origem flutuante do doc de coerência §12 já resolve o tremor de posição.

## 8. Proposta técnica das nuvens (`MEL-71`)

### 8.1 Como uma nuvem vira elemento do mundo

- **Modelo (pacote compartilhado, puro):** um "campo de nuvens" determinístico por célula de clima e por hora: dado o relógio do servidor, a cobertura baixa, média e alta da previsão e o vento, ele devolve a lista de nuvens da região (centro, base, topo, raio, tipo, idade). Mesmo resultado no cliente e no servidor, como o vento do `MEL-57`.
- **Vida:** uma nuvem nasce pequena, cresce, pode chover (se a célula tem chuva e ela é do tipo certo), e se desfaz ao longo de dezenas de minutos a horas, no tempo real. A chuva do `MEL-62` passa a cair só embaixo das nuvens que chovem.
- **Uso no jogo:** o servidor pode perguntar "tem nuvem aqui?" (sombra, chuva, raio caindo, visibilidade dentro da nuvem).

### 8.2 Desenho

| Opção                              | Como é                                                                                                                                                                                                | Custo no `ultra` (estimado) | Voar por dentro              |
| :--------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------- | :--------------------------- |
| **A. Volumétrica (recomendada)**   | Raymarch numa casca em volta do planeta, guiado por um mapa de cobertura montado a partir da lista de nuvens do §8.1, com ruído 3D para a forma. Meia resolução e reaproveitamento do quadro anterior | ~1,5 a 2,5 ms               | Sim, de verdade              |
| B. Grupos de cartazes (impostores) | Cada nuvem é um punhado de cartazes com luz pré-calculada                                                                                                                                             | ~0,5 ms                     | Parece papelão ao atravessar |
| C. Malha com ruído                 | Cada nuvem é uma malha arredondada                                                                                                                                                                    | ~0,5 a 1 ms                 | Não                          |

A opção A é a única que cumpre NUV-04 e NUV-06 sem truque. Para não pesar no desempenho: meia resolução com reprojeção (cada pixel calcula 1 de 4 quadros e reaproveita os outros), passos menores de longe (a forma continua igual na tela), parada quando a nuvem já ficou opaca, e o custo atual das nuvens no domo sai junto.

- **Luz:** a luz que chega na nuvem vem da transmitância do §5.1 (dourada no fim da tarde); a nuvem escurece pela espessura (lei de Beer) e ganha o brilho de borda contra o sol.
- **Sombra no chão:** a mesma cobertura vira uma textura de sombra projetada pelo sol no terreno, grama e água (fase F do doc 37).
- **Ordem:** desenhadas depois do terreno e antes da perspectiva aérea, para ficarem azuladas pela distância como o resto.

## 9. Proposta técnica da água (`MEL-72` e `MEL-73`)

### 9.1 Como está hoje

- Um plano único que segue o jogador ([`createFollowingWater`](../apps/web/src/app/features/world-sandbox/services/world-terrain.mesh.ts)), do tamanho do terreno visível × 2,7 (~47 km), hoje com até 512 divisões (no máximo 120 m entre vértices, desde `cdea785`), `StandardMaterial` com uma cor (`0x1f8197`), 82% de opacidade, brilho especular e reflexo falso do céu pelo ângulo com a cor da névoa.
- Sem ondas, sem cor por profundidade, sem espuma, sem rios ou lagos com água própria, e o fundo do mar tem no máximo 0,75 m (a fase E do doc 37 ainda não foi feita).

### 9.2 Fundo do mar, rios e lagos (`MEL-73`, gerador)

- **Mar:** praia de poucos metros, plataforma rasa (proposta até ~−40 m nos primeiros quilômetros), talude e mar aberto (proposta até ~−300 m; decisão D4). Medidas que crescem junto se o planeta for para 200 km. Recifes e bancos de areia no raso tropical, pedra no frio.
- **Rios e lagos:** a hidrologia do `MEL-45` (arquivo versionado de rios, lagos e nascentes) passa a gerar a malha da água de cada rio (com direção e velocidade da corrente) e de cada lago (com nível próprio). Cachoeiras onde o rio cai de um paredão.
- Fica no pacote compartilhado (API e navegador com a mesma conta), junto com a fase E do doc 37.

### 9.3 Superfície (`MEL-72`, cliente)

| Parte                 | Como                                                                                                                                                                                                                                    | Custo no `ultra` (estimado)         |
| :-------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------- |
| Malha                 | Grade radial centrada na câmera (cada célula com o mesmo tamanho na tela), no lugar do plano quadrado de grade uniforme. Nada some: a malha fica mais espaçada onde cada célula já é menor que um pixel.                                | ~0,1 ms                             |
| Ondas                 | Soma de 6 a 8 ondas de Gerstner no vértice, com tamanho e direção pelo vento real (`setRealWind` já existe) + dois mapas de normal rolando para o detalhe fino. No `ultra`, opção de oceano por FFT numa fase posterior.                | ~0,2 ms                             |
| Cor pela profundidade | Lê a profundidade da cena embaixo da água e aplica absorção por cor (vermelho some primeiro) e turbidez por bioma (rio barrento, lago escuro, mar tropical claro).                                                                      | ~0,1 ms                             |
| Refração              | O fundo visto pela água fica ondulado pela normal das ondas.                                                                                                                                                                            | ~0,1 ms                             |
| Reflexo               | Fresnel físico; o céu refletido vem da tabela de vista do céu do §5.1 (pôr do sol, noite, lua); brilho do sol pela rugosidade das ondas. Montanhas, árvores e nuvens refletidas pelo reflexo em espaço de tela do Babylon (decisão D5). | céu ~0,05 ms; reflexo de tela ~1 ms |
| Espuma                | Na costa pela diferença entre a água e o fundo, nas cristas pela inclinação da onda, nas pedras e cachoeiras; ondas que quebram na praia usando a distância até a costa que o gerador já calcula.                                       | ~0,1 ms                             |
| Debaixo d'água        | Névoa e cor da água pela profundidade, cáusticas animadas no fundo raso, raios de sol, linha d'água ao atravessar a superfície.                                                                                                         | só quando a câmera está dentro      |
| Estações              | Gelo por cima de lago e rio raso no inverno frio real; marcas de chuva.                                                                                                                                                                 | ~0                                  |

## 10. Desempenho

| Item        | Hoje                                                                                                                   | Depois (estimado no `ultra`)                                       | Observação                                    |
| :---------- | :--------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------- | :-------------------------------------------- |
| Céu         | Domo com 12 × 6 passos de ar por pixel, duas vezes com lua (`SKY_STEPS`/`SKY_LIGHT_STEPS` do `ultra`) + nuvens no domo | ~0,2 a 0,4 ms com as tabelas                                       | Melhora a imagem e alivia a placa             |
| Névoa       | Exponencial por material (quase grátis)                                                                                | 1 leitura de textura 3D por pixel + 32³ por quadro (~0,1 a 0,2 ms) | Custo pequeno, ganho grande no horizonte      |
| Nuvens      | Dentro do domo                                                                                                         | ~1,5 a 2,5 ms (volumétricas)                                       | O item mais caro; meia resolução e reprojeção |
| Água        | Material simples                                                                                                       | ~0,6 ms sem reflexo de tela; ~1,6 ms com                           | O reflexo de tela é o que pesa (D5)           |
| Teto de voo | —                                                                                                                      | ~0                                                                 | Regra de movimento                            |

- Referência do print (`ultra`, Arc B580): GPU 7,48 ms por quadro, 68 FPS. Somando tudo, a meta é ficar **dentro de +2,5 ms de GPU** no `ultra`, compensando com o que sai (céu antigo, névoa dupla, nuvens do domo) e com otimizações em paralelo do `MEL-29`/doc 29.
- Gate de cada item: p99 do `PerfHUD` sem piorar mais de 1 ms no `ultra` em `1440×900` (o mesmo critério do `MEL-62`), conferido no navegador pela versão local.
- `balanced` e `lite`: as mesmas coisas, todas visíveis, com tabelas menores e menos passos nas nuvens. Nada é desligado.

## 11. Decisões do responsável (aprovadas em 2026-12-23)

O responsável aceitou as cinco sugestões da última coluna. A escala de 200 × 200 km é feita pela tarefa de coerência dos biomas (origem flutuante, limites do servidor e gerador); o céu, a névoa e as nuvens leem o raio da curva (60 km) de `PLANET_CURVATURE` e não dependem do tamanho do mapa.

| #   | Decisão                                                                      | Opções                                                                                         | Sugestão                                                                                                                                                                                                          |
| :-- | :--------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **Escala do planeta** (doc de coerência §12, ainda aberta) e o raio da curva | Ficar com 10 × 10 km; ou ×4, ×10, ×20 (200 × 200 km)                                           | **200 × 200 km com a curva de 60 km**: o sol muda ~7 min por km, o horizonte do alto fica coerente com o dia/noite (§2) e não se vê o mesmo lugar duas vezes. A atmosfera segue o mesmo raio em qualquer escolha. |
| D2  | **Teto de voo**                                                              | 9 km (hoje), 12 km, 15 km ou outro                                                             | **12 km**, com topo da atmosfera a ~15 km e resistência no último 1 km                                                                                                                                            |
| D3  | **Quão "real" é o ar**                                                       | Escala real (o céu mal muda até 9 km, só escurece de verdade acima de 20 km); ou ar comprimido | **Comprimido** (escala de altura 2,5 km): no voo do jogo dá para ver o azul ficar fundo e o céu escurecer perto do teto                                                                                           |
| D4  | **Profundidade do mar e mergulho**                                           | Mar raso só visual; ou fundo real (até ~−300 m) com nado e mergulho no futuro                  | **Fundo real**; nado e mergulho como mecânica futura, fora deste lote                                                                                                                                             |
| D5  | **Reflexo de montanhas e árvores na água**                                   | Só o céu refletido (barato); reflexo em espaço de tela em todos os perfis; só no `ultra`       | **Em todos os perfis**, com menos resolução no `lite` (segue a regra de nada sumir)                                                                                                                               |

## 12. Itens na fila

| ID       | O quê                                                                          | Depende de                                             | Ordem                   |
| :------- | :----------------------------------------------------------------------------- | :----------------------------------------------------- | :---------------------- |
| `MEL-68` | Atmosfera esférica e céu físico (§5)                                           | D1 (o raio; dá para começar com 60 km)                 | 1º                      |
| `MEL-69` | Perspectiva aérea pela atmosfera em todos os materiais (§6)                    | `MEL-68` (volume 3D)                                   | 2º                      |
| `MEL-70` | Teto de voo e ar rarefeito (§7)                                                | D2                                                     | Em paralelo, pequeno    |
| `MEL-71` | Nuvens como elementos do mundo (§8)                                            | `MEL-68` (luz), `MEL-62` (cobertura), `MEL-57` (vento) | 3º                      |
| `MEL-72` | Água e oceanos: superfície, ondas, cor, reflexo, espuma, debaixo d'água (§9.3) | `MEL-68` (reflexo do céu), D5                          | Em paralelo ao `MEL-69` |
| `MEL-73` | Fundo do mar, rios e lagos com água (§9.2)                                     | `MEL-45` (hidrologia), D1, D4                          | Junto com o gerador     |

Cada item vira uma tarefa própria (uma conversa por item, como o responsável pediu para trabalhar em paralelo). Os que mexem nos mesmos arquivos (`MEL-68`, `MEL-69` e o reflexo do céu do `MEL-72`) não rodam ao mesmo tempo.

### Para a versão local (PC do responsável)

- Conferir cada item no navegador em `1440×900` e `375×812`, sem erro de console, com o `PerfHUD` antes e depois no `ultra`, `balanced` e `lite`.
- Fotos de referência no voo: chão, 700 m, 3 km, 9 km e no teto, de dia, no pôr do sol e de noite, para comparar com este dossiê.

## 13. Como ficou no código (1º e 2º lotes, 2026-12-23)

- **Teto de voo (`MEL-70`):** `WORLD_SYNC_LIMITS.WORLD_MAX_ALTITUDE_M = 12.000` e `ceilingLimitedClimb` em [`world-flight-ceiling.ts`](../packages/shared/src/domain/world-flight-ceiling.ts): a subida cai em curva suave no último 1 km e para no teto; descer é sempre livre. O voo livre (`fly` em `chibi-character.controller.ts`) usa a regra e o servidor recusa posição acima do teto pelo schema. O gasto de fôlego no ar rarefeito fica para quando o voo chegar aos jogadores (hoje só o modo criador voa).
- **Ar (`MEL-68`):** [`world-atmosphere-air.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-atmosphere-air.model.ts) guarda o planeta (raio da curva), o topo do ar a 15 km, as escalas concentradas (2,5 km e 0,6 km), Rayleigh, Mie, ozônio e a mesma conta do céu na CPU (para testes e para as cores da névoa). Os shaders recebem as mesmas constantes ([`world-atmosphere.shaders.ts`](../apps/web/src/app/features/world-sandbox/services/world-atmosphere.shaders.ts)).
- **Crepúsculo:** com o planeta pequeno do desenho, o alto do ar ficaria aceso até o sol estar ~37° abaixo do horizonte (a noite quase não chegaria). A sombra do planeta na luz usa um raio próprio (`LIGHT_RADIUS_M`, 250 km) e a luz é medida pelo "para cima" da câmera, onde o sol e a lua são calculados: o brilho do pôr do sol vai sumindo até ~19° abaixo do horizonte, como o crepúsculo de verdade.
- **Tabelas:** transmitância 256 × 64 (feita uma vez) e vista do céu 256 × 128 no `ultra` (224 × 112 e 192 × 96 nos outros), refeita só quando a câmera sobe ou desce 4 m ou o sol e a lua giram ([`world-atmosphere-luts.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-atmosphere-luts.view.ts)). O domo só lê a tabela, o disco do sol pela transmitância e as nuvens atuais (que só aparecem quando a câmera está abaixo da camada, até o `MEL-71`).
- **Névoa (`MEL-69`):** em vez do volume 3D do §5.1, cada material calcula na hora a densidade média do ar entre a câmera e o ponto (a densidade cai com a altura; a conta é exata para ar exponencial) com extinção por cor, e mistura com a cor do ar logo acima da curva do planeta no lado do sol e no oposto. As duas cores saem da conta da CPU a cada 0,5 s. Fica mais barato que o volume (sem textura) e cumpre AER-01 a AER-04. Materiais padrão e PBR recebem o plugin [`world-atmosphere-fog.plugin.ts`](../apps/web/src/app/features/world-sandbox/services/world-atmosphere-fog.plugin.ts) na criação; grama, copas e cartazes do horizonte usam o mesmo GLSL. A névoa padrão do Babylon fica desligada e `world-aerial-haze.model.ts` saiu. A neblina do clima entra como densidade perto do chão (escala de 400 m).
- **Água (`MEL-72`, 1ª parte):** [`world-water.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-water.view.ts) troca o material padrão de cor única por um shader próprio ([`world-water-shaders.data.json`](../apps/web/src/app/features/world-sandbox/services/world-water-shaders.data.json)): oito ondas calculadas por pixel com tamanho, força e direção pelo vento real da região (as menores que um pixel se juntam ao brilho em vez de piscar); cor e transparência pela profundidade (o vermelho some primeiro, turquesa no raso e azul-marinho no fundo); reflexo de Fresnel com o céu da tabela da atmosfera redonda (pôr do sol e noite refletidos); brilho do sol (e da lua à noite) pela transmitância; espuma na arrebentação da costa e nas cristas com vento forte; e a névoa da atmosfera. A profundidade vem do mesmo fundo do terreno (`sampleSurfaceHeight`), amostrada num worker próprio em duas grades que seguem o jogador: 128 × 128 células de 12 m perto (praia e espuma) e de 300 m até o horizonte ([`world-water-depth.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-water-depth.model.ts)). A malha segue com no máximo 120 m entre vértices (sem os discos de `cdea785`). Falta: reflexo de montanhas e árvores (D5), visão debaixo d'água, gelo no inverno e rios e lagos (dependem do `MEL-73`).
- **Reflexo das montanhas (`MEL-72`, D5, todos os perfis):** em vez do reflexo de tela (SSR) do §9, que precisaria de cópias da tela e de profundidade e não pegaria o que está fora dela, a grade larga da profundidade (128 × 300 m) guarda na mesma passada do worker a altura do chão acima da água ([`world-water-depth.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-water-depth.model.ts), 8 bits até 4,5 km, acima dos picos de ~4,2 km do planeta de 200 km, mais tons embaixo). O shader da água anda pelo raio refletido em 16 passos que crescem de 40 m até ~19 km, descontando a curva do planeta; ao bater no relevo usa mata, rocha e neve pela altura (neve acima de ~820 m, como a linha da Vista), com a luz do céu e a mesma névoa. O brilho do sol some onde a montanha tapa. Custa uma leitura de textura por passo e só roda quando o reflexo olha para perto do horizonte; vale igual em `lite`, `balanced` e `ultra`.
- **Gelo no inverno (`MEL-72`):** [`world-water-ice.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-water-ice.model.ts) decide quanto gelo há pelos dias seguidos abaixo de zero da célula (`freezingStreakDays`, clima real dos últimos 30 dias): começa com 2 dias, fica cheio com 12 e derrete acima de 1 °C a 6 °C. Sem histórico, só o frio forte de agora dá no máximo metade do gelo. No shader, a água rasa congela primeiro e o gelo avança até 12 m de fundo, com borda irregular; o gelo é opaco, claro e reflete pouco.
- **Nuvens (`MEL-71`, 2º lote):** saíram do domo. [`world-cloud-field.ts`](../packages/shared/src/domain/world-cloud-field.ts) é o campo determinístico: três camadas (base baixa a 1,2–1,9 km com até 1,6 km de altura, média a 3–4,2 km e alta a 7,5–9 km) em células com sorteio por hash, cada nuvem com base, topo, raios, semente e vida (nasce, cresce e se desfaz em ciclos de dezenas de minutos), e a cobertura real baixa, média e alta decidindo quantas células acendem. O vento de altitude é uma conta fechada no tempo (9 m/s girando devagar), igual para todos os clientes, então dois jogadores veem as mesmas nuvens no mesmo lugar. No cliente, [`world-clouds.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-clouds.view.ts) desenha cada nuvem como uma caixa instanciada (até 900 num raio de 30 km, lista refeita a cada segundo, da mais longe para a mais perto) que o shader percorre por dentro com ruído 3D, luz do sol pela transmitância da atmosfera, céu em volta, clarão de relâmpago e a mesma névoa dos outros materiais ([`world-clouds-shaders.data.json`](../apps/web/src/app/features/world-sandbox/services/world-clouds-shaders.data.json); 28, 20 ou 14 passos por perfil). Em vez da casca em meia resolução do §8.2 A, só os pixels que caem numa caixa de nuvem fazem a conta, então céu limpo não custa nada. Dá para voar por baixo, por dentro e por cima. Cada camada tem a sua cota do teto (55% baixas, 28% médias, 17% altas) e guarda as nuvens mais perto, para nenhum lado ficar vazio. A chuva e a neve reais só caem em volta de quem está embaixo de uma nuvem baixa ou média, abaixo da base dela, mais fortes no miolo e no meio da vida da nuvem (`precipitationShareAt`); voando acima da base, não chove em volta. Ainda falta a sombra das nuvens no chão (shader do chão é da Vista).
- **Conferência:** GLSL conferido com `glslangValidator`; cores conferidas em panoramas renderizados com a conta da CPU (meio-dia, pôr do sol, crepúsculo, 700 m, 5 km e 12 km). Falta a conferência no navegador pela versão local, voando do chão ao teto, de perto, de longe, com zoom mínimo e máximo.
