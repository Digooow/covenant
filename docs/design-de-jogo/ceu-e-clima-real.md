# Céu e Clima Reais

> Status: Implementado (fases 1 a 4 na `main` em 2026-12-22; fase 2 do doc e conferência no navegador pendentes) · Atualizado: 2026-12-22 · Camada: Mundo · Prioridade: P1 · Backlog: `MEL-62` (absorve a parte de sol e nuvens do `MEL-60`)

## Resumo

O céu do Covenant segue o céu de verdade. O dia tem 24 horas reais, o sol e a lua ficam onde estariam no céu daquele ponto da Terra, a lua tem a fase real, as estrelas formam as constelações reais e os eventos astronômicos (chuvas de meteoros, eclipses, solstícios) acontecem nos mesmos dias. As nuvens, a chuva, a neve, as tempestades e o vento vêm da previsão do tempo real. O mapa do jogo é uma **miniatura da Terra**: cada ponto do mapa corresponde a uma latitude e longitude, então um tornado no leste dos Estados Unidos aparece na região correspondente do mundo do jogo.

## Visão Geral

Pedido do responsável em 2026-12-22: "Quero que seja em tempo real, o dia terá 24 horas e o clima obedecerá a previsão do tempo. [...] O mundo do jogo será uma versão em miniatura da vida real, então caso esteja acontecendo um tornado na região leste do mundo, no jogo também deverá estar acontecendo. Caso seja lua cheia na vida real, também será no jogo. As estrelas também obedecerão as constelações e os eventos astronômicos."

Hoje o céu é um domo pintado com três cores fixas (`world-sky.view.ts` e `world-sky.data.json`), o sol é uma luz direcional parada e não há noite, nuvens nem clima. Este documento troca isso por três peças:

1. **Astronomia local** (função pura em `@covenant/shared`): sol, lua, fase da lua e estrelas calculados no próprio navegador a partir do relógio e da latitude e longitude do ponto. Não depende de internet.
2. **Clima real** (backend NestJS): o servidor busca a previsão numa API pública gratuita, guarda em cache por região e entrega ao cliente. O cliente nunca fala direto com a API de clima e não há chave no frontend.
3. **Céu visual** (Babylon.js): domo com dispersão atmosférica, disco do sol, lua com fase, estrelas, nuvens guiadas pela cobertura real, chuva, neve, relâmpagos e vento ligados ao clima.

## Fantasia do Jogador

"Olho pela janela e está chovendo em Joinville; entro no jogo e está chovendo na praça. À noite reconheço o Cruzeiro do Sul. Se eu viajar para o norte do mapa, o inverno de lá é mais frio e o dia é mais curto."

## Regras Detalhadas

### 1. O mapa como miniatura da Terra

O mapa atual (`Terras de Porto Alvor`) tem ~9.976 m de leste a oeste e ~10.020 m de norte a sul e dá a volta nas duas direções (`wrapPosition`). O eixo `+x` é o leste e o `+z` é o norte (convenção que o terreno e o atlas já usam).

**Padrão escolhido (equirretangular com âncora):**

- `+x` (leste) vira longitude: o mapa inteiro, de uma borda à outra, cobre os 360° de longitude. 1 m no jogo ≈ 0,036° ≈ 4 km no equador.
- `+z` (norte) vira latitude: o mapa inteiro cobre os 180° de latitude, do polo sul ao polo norte. 1 m no jogo ≈ 0,018° ≈ 2 km.
- **Âncora:** a praça de nascimento (origem `x = 0, z = 0`) fica em **Joinville (26,30° S, 48,85° O)**. Assim o céu e o clima da praça são os mesmos que o responsável vê na janela. A âncora é uma constante por mapa (`WORLD_EARTH_ANCHORS`), fácil de trocar.
- **Costura dos polos:** como o mapa dá a volta no eixo norte–sul, quem anda para o norte além do polo norte reaparece no polo sul. A costura fica numa linha do mapa (com a âncora em Joinville, em `z ≈ −3.546 m`, a ~3,5 km ao sul da praça) e lá o céu dá um salto. É o preço de manter o mapa periódico; os polos são gelo e quase ninguém para ali.
- A distorção (norte–sul esticado 2× em relação a leste–oeste) é aceita: o objetivo é que "leste do mundo" seja "leste da Terra", não um globo exato.

Alternativas avaliadas e descartadas:

| Alternativa                              | Por que não                                                                                                                                           |
| :--------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Escala igual nos dois eixos (1 m = 4 km) | Metade do mapa norte–sul ficaria sem Terra, ou a Terra apareceria duas vezes (uma espelhada) para fechar a volta. Confunde "o tornado está no leste". |
| Origem em 0° de latitude e longitude     | A praça cairia no meio do oceano, no golfo da Guiné.                                                                                                  |
| Mapear só o Brasil ou um continente      | O pedido é "miniatura da vida real", com tornados de qualquer região.                                                                                 |

### 2. Relógio e dia de 24 horas

- O instante vale para todos: **UTC do servidor** (`serverTimeMs` do `/ws/world-sync`). O cliente guarda a diferença entre o relógio dele e o do servidor; sem sessão, usa o relógio local.
- A posição do sol e da lua sai direto de `(UTC, latitude, longitude)`, então não existe fuso horário de jogo para o céu: cada ponto do mapa tem o dia e a noite da sua longitude, o verão e o inverno da sua latitude.
- A **hora mostrada** num relógio da interface (quando existir) é a hora solar média local: `UTC + longitude / 15` horas. Não segue horário de verão nem fronteira política.
- O ano é real: solstícios, equinócios, estações e duração do dia batem com a Terra.

### 3. Astronomia (sem internet)

Calculada no cliente, por função pura em `@covenant/shared/domain/sky-ephemeris.ts`, com algoritmos de baixa precisão do Almanaque Astronômico e de Jean Meeus (_Astronomical Algorithms_). Precisão alvo: sol e lua a menos de 0,5° (meio disco), fase da lua a menos de 1%, o bastante para o olho.

| Item                                                         | Como                                                                                                                                                                                                                                            | Atualiza                      |
| :----------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------- |
| Sol                                                          | longitude eclíptica e declinação pelo dia juliano, depois altura e azimute pelo tempo sideral local                                                                                                                                             | a cada segundo (barato)       |
| Lua                                                          | longitude, latitude e distância com os termos principais da teoria lunar; fase pelo ângulo sol–lua; fração iluminada e idade em dias                                                                                                            | a cada segundo                |
| Estrelas                                                     | catálogo embutido (~5.000 estrelas até magnitude 6, ascensão reta, declinação, magnitude e cor B−V); a esfera celeste gira pelo tempo sideral local e inclina pela latitude                                                                     | a cada quadro (só uma matriz) |
| Constelações                                                 | ficam certas por consequência (as estrelas estão no lugar real). Linhas e nomes das constelações (88) ficam para um mapa do céu na interface, fora deste lote                                                                                   | —                             |
| Planetas visíveis (Vênus, Marte, Júpiter, Saturno, Mercúrio) | elementos orbitais aproximados do JPL (válidos de 1800 a 2050)                                                                                                                                                                                  | fase 2 deste doc              |
| Chuvas de meteoros                                           | tabela fixa das principais (Quadrântidas, Líridas, Eta Aquáridas, Delta Aquáridas, Perseidas, Oriônidas, Leônidas, Gemínidas), com pico, janela e taxa por hora; o céu ganha meteoros na janela, mais perto do pico, só à noite e com céu limpo | por dia                       |
| Eclipses do sol e da lua                                     | saem do próprio cálculo (lua na frente do sol; lua na sombra da Terra). O eclipse total do sol escurece o céu e mostra estrelas                                                                                                                 | fase 2                        |
| Solstícios, equinócios, superlua, lua azul                   | consequência do cálculo; a interface pode avisar depois                                                                                                                                                                                         | —                             |

Fonte do catálogo de estrelas: dados do `d3-celestial` (Olaf Frohn, licença BSD-3, derivados do catálogo Hipparcos/HYG), compactados em `packages/shared/src/domain/data/sky-stars.data.json` com o aviso de licença ao lado.

#### 3.1 Sol, lua, estrelas e Via Láctea como camadas próprias (pedido do responsável, 2026-12-26)

O responsável pediu um céu "mais carregado de estrelas", com sol e lua "mais bonitos e proeminentes", o sol "no espaço, distante e gigantesco", andando pelo céu com a hora real e servindo de fonte de luz, junto com a lua e as estrelas. Cada astro virou uma camada com a sua estrutura (como já existe para o vento), montadas juntas em `world-sky-layers.ts`:

| Camada        | Arquivo                                                           | Como                                                                                                                                                                                                                                                                                                                     |
| :------------ | :---------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sol           | `world-sky-sun.view.ts` (`SKY_SUN_LOOK`)                          | disco de 4° (7,5× o real) com borda escurecida e granulação, coroa com raios e halo largo; a cor vem da transmitância do ar (dourado e vermelho perto do horizonte); a curva do planeta tapa o disco pixel a pixel; o halo encolhe no voo alto, onde o ar acaba. Sai do domo, que antes desenhava um disco de 1°         |
| Lua           | `world-sky-moon.view.ts`                                          | disco de 2,4° (4,5× o real), fase pela direção real do sol, mares e crateras claras (Tycho, Copérnico) no lugar da face visível, norte da lua apontado para o polo celeste (no hemisfério sul ela aparece "de cabeça para baixo"), luz cinzenta da Terra no lado escuro; grava profundidade para tapar as estrelas atrás |
| Brilho da lua | `world-sky-sun.view.ts` (`SKY_MOON_GLOW_LOOK`)                    | o mesmo quadro do sol, só com coroa e halo em volta do disco, pela fração iluminada                                                                                                                                                                                                                                      |
| Estrelas      | `world-sky-stars.view.ts` + `@covenant/shared` `sky-milky-way.ts` | as ~5.000 do catálogo mais 45.000 (Ultra), 26.000 (Equilibrado) ou 12.000 (Lite) estrelas fracas (magnitude 6,5 a 9) geradas sempre iguais, concentradas no plano real da galáxia e perto do centro (Sagitário)                                                                                                          |
| Via Láctea    | `world-sky-milkyway.view.ts`                                      | esfera no referencial das estrelas; o fragmento acha a latitude galáctica (polo J2000) e pinta a faixa, o bojo dourado e as faixas escuras de poeira                                                                                                                                                                     |

Regras novas:

- As estrelas e a Via Láctea descem até a curva do planeta vista da altura da câmera (`horizonY`), e no voo alto aparecem também de dia: a partir de 5 km, cheias a 12 km, onde o céu fica preto (`starsVisibility`).
- Luz: o sol continua a luz direcional de dia; à noite a lua assume com força pela fração iluminada (`MOON_KEY` 0,36, `MOON_GAIN` 0,26). O piso da noite é a luz das estrelas e da Via Láctea, que perde até 30% com o céu encoberto (`STARLIGHT_CLOUD_DIM`).
- Brilho na água (`glintColor`): o sol inteiro; a lua só com a força do luar e azulada; nada com os dois abaixo do horizonte. Antes a lua acendia no mar um brilho do tamanho e da força do sol: era o "sol baixo" que aparecia visto do voo alto em 26/12.
- Correção na conta do ar (`atmoRaySphere` em `world-atmosphere-shaders.data.json`): um raio que errava a esfera voltava como acerto. A tabela de transmitância apagava a luz do alto do ar sempre que o sol estava baixo (crepúsculo escuro) e, no voo alto, a tabela do céu tratava como chão os raios quase horizontais. Agora o erro volta como erro.
- Ordem das camadas transparentes (`alphaIndex`): lua (0), Via Láctea (1), estrelas (2), sol (3), brilho da lua (4); nuvens, água e chuva vêm depois. Distâncias em fração do diâmetro do domo: brilho 0,34 < lua 0,44 < estrelas 0,46 < domo 0,5, para nenhum quadro ficar atrás do domo.

### 4. Clima real (backend)

#### 4.1 Fontes

| Fonte                                             | Uso                                                                                                                                                                            | Chave                                             | Custo e limites                                                                                                                                                                                                                                                      |
| :------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Open-Meteo** (`api.open-meteo.com/v1/forecast`) | condição atual por ponto: cobertura de nuvens (total, baixa, média, alta), código de tempo WMO, chuva, neve, temperatura, vento a 10 m (força, direção e rajada), visibilidade | não precisa                                       | grátis **só para uso não comercial**: 600 chamadas/min, 5.000/h, 10.000/dia, 300.000/mês por IP. Uma chamada pode levar até 1.000 pontos, mas o peso é `pontos × (variáveis / 10)`. Dados em CC-BY 4.0: crédito "Dados de clima: Open-Meteo.com" na tela de créditos |
| **NWS** (`api.weather.gov/alerts/active`)         | alertas oficiais de tornado e tempestade severa nos Estados Unidos, com área (polígono) e validade                                                                             | não precisa (pede só um `User-Agent` com contato) | grátis, domínio público                                                                                                                                                                                                                                              |
| **GDACS** (`gdacs.org`)                           | ciclones tropicais (furacões e tufões) no mundo todo, com posição e categoria                                                                                                  | não precisa                                       | grátis; fase 2                                                                                                                                                                                                                                                       |

Observações:

- A Open-Meteo não informa tornados. Tornado no jogo vem só de alerta oficial (hoje, só nos Estados Unidos, onde há aviso público em tempo real). Tempestade com raios vem do código WMO 95–99 em qualquer lugar.
- **Se o Covenant passar a ter assinatura ou anúncio**, o uso deixa de ser não comercial e a Open-Meteo pede plano pago. Decisão do responsável quando chegar lá; está na lista "Para a versão local".
- O `User-Agent` da NWS usa o nome do projeto e um contato que vem do ambiente (`WEATHER_CONTACT`); sem contato, vai só o nome do projeto.

#### 4.2 Regiões (células de clima)

- A Terra é dividida em células de **2,5° × 2,5°** (144 × 72 = 10.368 células). Uma célula tem ~280 km no equador, o que no mapa dá ~69 m de leste a oeste e ~139 m de norte a sul: mais ou menos um pedaço de streaming. O clima muda de uma célula para outra com uma mistura suave (§5.5), sem degrau.
- O id da célula é estável: `c{linha}_{coluna}` contando do polo sul e do meridiano 180° O.
- O servidor só busca células que alguém está vendo: a do jogador e as 8 vizinhas (3 × 3), numa única chamada com vários pontos.
- Para as nuvens do horizonte distante (o mapa inteiro cabe no horizonte de 10 km), há uma grade grossa global de **20° × 20°** (18 × 9 = 162 pontos), buscada de hora em hora numa chamada só. O cliente usa essa grade para as nuvens longe e a célula fina para o céu acima dele.

#### 4.3 Cache e orçamento de chamadas

| Dado                         | Validade no cache                                             | Onde                                                |
| :--------------------------- | :------------------------------------------------------------ | :-------------------------------------------------- |
| Célula fina (condição atual) | 15 min (a Open-Meteo atualiza a condição atual a cada 15 min) | Redis quando ligado, memória do processo quando não |
| Grade global grossa          | 60 min                                                        | idem                                                |
| Alertas NWS                  | 5 min                                                         | idem                                                |
| Resposta ao cliente          | `Cache-Control: public, max-age=300`                          | navegador e borda da Cloudflare                     |

- **Orçamento diário:** o servidor conta o peso das chamadas do dia (contador atômico `INCR` + `EXPIRE` no Redis, ou em memória). Passou de 8.000 (80% do limite grátis), deixa de buscar e serve o que tiver no cache, marcado como `stale`. Zera à meia-noite UTC.
- Pedidos iguais ao mesmo tempo para a mesma célula esperam a mesma busca (sem "estouro de manada").
- Estimativa: a grade global custa ~162 × 1,2 × 24 ≈ 4.700 de peso por dia; cada região ativa com gente parada custa 9 × 1,2 × 96 ≈ 1.040 por dia. Com até 3 regiões ocupadas ao mesmo tempo fica dentro do grátis. Com mais jogadores espalhados, o orçamento segura a conta e o clima fica um pouco mais velho (até o próximo dia), nunca quebra.

#### 4.4 Sem internet ou sem resposta

1. **API fora do ar ou orçamento estourado:** serve a última resposta guardada, marcada `stale: true`, até 24 h.
2. **Nada guardado:** gera um **clima de reserva** determinístico pela latitude, estação e hora (céu mais limpo nos trópicos secos, nublado em latitudes médias no inverno, sem chuva forte, sem tempestade), marcado `source: 'fallback'`.
3. **Cliente sem conexão com o servidor:** o céu continua certo (a astronomia é local) e o clima fica no último estado recebido, ou "céu parcialmente nublado" se nunca recebeu.

#### 4.5 Contrato

`GET /api/v1/world/weather?mapId={mapa}&x={m}&z={m}` (público, com limite de taxa padrão por IP) devolve:

```ts
// @covenant/shared, schemas/world-weather.schemas.ts
interface WorldWeatherReport {
  readonly cell: { id: string; latDeg: number; lonDeg: number }; // célula fina do ponto
  readonly observedAt: string; // ISO, hora da observação da fonte
  readonly source: "open-meteo" | "fallback";
  readonly stale: boolean;
  readonly current: WorldWeatherSample; // célula do ponto
  readonly neighbors: readonly WorldWeatherSample[]; // as 8 vizinhas, para misturar
  readonly alerts: readonly WorldWeatherAlert[]; // tornado, tempestade severa, ciclone
  readonly climate: WorldWeatherClimate | null; // últimos 30 dias da célula, para as estações
}
interface WorldWeatherClimate {
  readonly rain30dMm: number; // chuva somada nos 30 dias completos
  readonly freezingStreakDays: number; // dias seguidos abaixo de 0 °C até ontem
  readonly days: number; // dias com dado
  readonly observedAt: string;
}
interface WorldWeatherSample {
  readonly latDeg: number;
  lonDeg: number;
  readonly condition:
    | "clear"
    | "partly"
    | "overcast"
    | "fog"
    | "drizzle"
    | "rain"
    | "snow"
    | "thunderstorm";
  readonly weatherCode: number; // WMO 4677
  readonly cloudCover: number; // 0..1 total
  readonly cloudLow: number;
  cloudMid: number;
  cloudHigh: number; // 0..1
  readonly precipitationMmH: number;
  snowfallCmH: number;
  readonly temperatureC: number;
  readonly windSpeedMps: number;
  windGustMps: number;
  windFromDeg: number; // de onde vem, 0 = norte
  readonly visibilityM: number;
}
interface WorldWeatherAlert {
  readonly kind: "tornado" | "severe-thunderstorm" | "tropical-cyclone";
  readonly latDeg: number;
  lonDeg: number;
  radiusKm: number; // centro e raio da área
  readonly expiresAt: string;
  readonly headline: string; // texto curto da fonte, só para depuração
}
```

O `climate` vem da mesma Open-Meteo (`daily=precipitation_sum,temperature_2m_min&past_days=30&forecast_days=1`, peso ~2,2 por célula), guardado 6 h por célula; sem fonte ou sem orçamento vem nulo e a estação tropical segue o calendário ([estacoes-e-duracao-real.md](estacoes-e-duracao-real.md) §2).

A grade global grossa vem em `GET /api/v1/world/weather/global` (mesmo formato de amostra, sem alertas, 162 pontos).

O cliente pede o clima ao entrar no mundo e a cada 5 minutos, ou quando o jogador muda de célula fina. Nada de clima vai para o Postgres.

### 5. O que cada condição faz no mundo

#### 5.1 Céu e luz

| Estado                                       | Céu                                                               | Luz do sol (direcional)                                              | Luz ambiente                                                |
| :------------------------------------------- | :---------------------------------------------------------------- | :------------------------------------------------------------------- | :---------------------------------------------------------- |
| Dia, céu limpo                               | azul pela dispersão de Rayleigh, horizonte claro                  | branca-quente, sombras nítidas                                       | azul do céu                                                 |
| Nascer e pôr do sol                          | laranja e rosa perto do sol, o resto vai escurecendo              | dourada e baixa, sombras longas                                      | quente                                                      |
| Crepúsculo (sol até 18° abaixo do horizonte) | azul-escuro com brilho no lado do sol; estrelas surgem aos poucos | some quando o sol passa do horizonte                                 | cai devagar                                                 |
| Noite                                        | quase preta, estrelas e Via Láctea fraca; lua com fase            | luar azulado com força pela fração iluminada da lua (lua nova: nada) | muito baixa, nunca zero (o jogador precisa enxergar o chão) |
| Nublado                                      | nuvens cobrem o céu na fração `cloudCover`                        | sol filtrado: força × (1 − 0,75 × cobertura baixa e média)           | mais cinza                                                  |
| Neblina (WMO 45, 48) ou visibilidade baixa   | névoa no chão com alcance pela visibilidade                       | difusa                                                               | cinza                                                       |

A noite não é escura a ponto de atrapalhar: há um piso de luz (`SKY_LIGHT.NIGHT_FLOOR`) e a lua cheia ilumina bem mais que a lua nova. Os shaders próprios (grama, copas, floresta do horizonte) recebem a cor da luz do céu (`skyTint`); os materiais padrão recebem pela luz direcional e hemisférica.

#### 5.2 Nuvens

> **2026-12-23:** o responsável pediu que as nuvens deixem o domo e virem elementos do mundo; a proposta está no [doc 38](../38-ceu-atmosfera-nuvens-e-agua.md) §8 (`MEL-71`). O céu também passa para uma atmosfera redonda (`MEL-68`). Até lá vale o texto abaixo.

- Uma camada de nuvens desenhada no próprio domo do céu (sem malha nova): a altura sobe de 1.500 m (nuvens baixas) a 8.000 m (cirros), com ruído que se repete e anda com o **vento real**.
- A fração do céu coberta é a `cloudCover` da célula; baixas, médias e altas mudam a espessura e o tipo (baixa = cúmulos cheios, média = camadas, alta = cirros finos).
- Iluminação: o lado voltado para o sol clareia, o de baixo escurece; no pôr do sol pegam a cor do céu.
- Leves de propósito: poucos passos por pixel no `ultra` e no `balanced`, e um passo só no `lite`. Nada some com a distância (diretriz de 2026-12-21 de não esconder efeito para ganhar FPS).

##### 5.2.1 Estrutura de nuvens: nuvens soltas, camadas grossas e véu (pedido do responsável, 2026-12-26)

O responsável disse que as nuvens estavam numa altura boa, mas que não eram vistas do chão e eram feias, e pediu camadas grossas: por dentro não se enxerga nada e, por cima, as nuvens tapam o chão, o que também deixa o voo mais leve. A estrutura ficou em três partes:

| Parte                   | Arquivos                                                                                                                                 | Como                                                                                                                                                                                                                                                                                                                                                                                                                               |
| :---------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nuvens soltas (cúmulos) | `world-clouds.view.ts`, `world-cloud-puffs.model.ts`, `@covenant/shared` `world-cloud-field.ts`                                          | as caixas de antes, com forma mais rasgada (ruído maior e "couve-flor"), luz da lua à noite (`keyLight`) e cinza embaixo do céu fechado (`deckShade`). O cirro alto deixou de ser caixa esticada (virava faixa dura) e, com o céu fechando (cobertura a partir de 0,75), a camada contínua toma o lugar das soltas                                                                                                                 |
| Camadas grossas         | `world-cloud-deck.view.ts`, `world-cloud-deck.shader.ts`, `world-cloud-deck-shaders.data.json`, `@covenant/shared` `world-cloud-deck.ts` | baixa (base 1.500 m, 0,7 a 2,2 km de espessura, a partir de 0,6 de cobertura), média (3.700 m) e o cirro fino (7.800 m, meia opacidade). A forma vem de um ruído 2D sem seno, igual na CPU e no shader, no referencial que anda com o vento de altitude; a cobertura real decide os buracos. De baixo, a base cinza (escura na chuva) só aparece com o céu quase fechado (0,8); de cima, o topo branco aparece sempre, com buracos |
| Véu de dentro           | `world-cloud-veil.view.ts`                                                                                                               | quadro na frente da câmera, logo além do herói, com a luz de dentro da nuvem; opaco quando a nuvem é cheia, transparente na borda e nos buracos                                                                                                                                                                                                                                                                                    |

Regras:

- Corte do que a nuvem esconde: o miolo cheio das camadas e o véu opaco são desenhados antes de todos os opacos (`markWorldOccluder` em `world-render-order.model.ts`). A GPU descarta pelo teste de profundidade o chão escondido atrás deles, sem rodar o shader do terreno. As bordas macias vão numa segunda passada transparente.
- A névoa do ar conta só 22% da distância até as nuvens (`CLOUD_DECK_SHADER.FOG_REACH`). Com a conta inteira, as nuvens a poucos quilômetros ficavam da cor do céu: era por isso que não apareciam do chão.
- Sol, lua e brilho deles ficam velados pelas camadas acima da câmera (`coverAbove`), e não mais pela cobertura baixa da célula: acima das nuvens o sol aparece inteiro.
- Forma e textura das nuvens soltas (pedido de 26/12, "formato de algodão"): cada nuvem tem até três lobos sorteados pela semente, a forma é torcida pelo próprio ruído (`CLOUD_WARP`), as pontas se desfiam com um ruído fino (`CLOUD_FRAY`), o miolo fica até 1,5× mais denso que a borda e cada nuvem tem densidade própria (de 0,35 a 1,35): umas finas e transparentes, outras cheias. As paredes da caixa apagam a densidade antes da borda, para nenhuma nuvem ficar com corte reto.
- Nuvens que se juntam e viram chuva: com a cobertura subindo, o raio de cada nuvem vai de 0,55× a 1,6× (`world-cloud-field.ts`), então elas encostam e fecham o céu antes da camada contínua tomar o lugar. A nuvem fica carregada (`cloudCharge`) conforme a espessura (de 400 m a 1.200 m) e a idade: só embaixo das carregadas cai chuva, e com chuva real a base delas escurece (`rainShade`), enquanto as finas continuam brancas.
- Volume das camadas (pedido de 26/12: "as nuvens são finas, possuem largura e comprimento, mas não possuem profundidade"): o plano de cada camada é só onde o raio entra. O shader anda pela faixa da camada (de 12 passos no Lite a 28 no Ultra, mais 4 de busca binária para achar a superfície e passos de até 70 m dentro da nuvem) e cada coluna é uma lente (`deckColumnAt` na CPU, `deckColumn` no shader): fina na borda da mancha e cheia no miolo, base quase reta a 30% da faixa e topo em rolos de couve-flor (`deckBillowAt`, três oitavas de `|2·ruído − 1|` a partir de 1,1 km). As paredes estufam com a altura (`deckWarpedFrame`) em vez de cair retas. A luz tem relevo (normal da altura do topo e a sombra de um rolo no vizinho com o sol baixo) e escurece conforme o raio desce pela nuvem; por baixo, a base fica cinza. Com a câmera na altura da camada aparecem as paredes em volta (dois planos: base e topo). A conta de "estou dentro da nuvem" (véu e névoa) usa a mesma lente: voando acima do topo de um rolo, mesmo dentro da faixa, não se está dentro. O cirro ficou com 350 a 900 m de espessura.
- Para conferir na cópia local: `?clima=overcast` (céu fechado), `?clima=rain` e `?clima=thunderstorm` (base escura), `?clima=partly` (cúmulos soltos).

#### 5.3 Chuva, neve e granizo

- **Chuva e garoa:** gotas na GPU em volta da câmera, densidade pela `precipitationMmH` (garoa < 0,5 mm/h, chuva cheia a partir de 8 mm/h), inclinadas pelo vento. O chão molhado (mais escuro e brilhante) fica para a fase 2.
- **Neve:** flocos lentos que derivam com o vento, pela `snowfallCmH`.
- **Névoa e neblina (revisto em 26/12, [`world-weather-fog.model.ts`](../../apps/web/src/app/features/world-sandbox/services/world-weather-fog.model.ts)):** a visibilidade real vira dois fenômenos. Abaixo de ~800 m (ou `?clima=fog`) é **neblina**: densidade `−ln(0,02) / visibilidade`, rente ao chão (cai a 1/e a cada 150 m), então quem voa por cima vê um mar branco com os morros furando, e vales e beira d'água, mais baixos, ficam mais fechados. De ~2 a 10 km é **névoa úmida**: só um véu leve, com a visibilidade esticada 4× (a dos modelos de previsão é conservadora e o planeta é pequeno) e escala de 450 m, sumindo de vez entre 6 e 10 km. Com tempo limpo não há névoa do clima.
- **Granizo (fase 2):** só em tempestade com granizo (WMO 96, 99): grãos rápidos, curtos. Por enquanto vira chuva forte.
- As partículas não somem de longe: o volume em volta da câmera acompanha o voo livre.

#### 5.4 Tempestades, tornados e ciclones

- **Tempestade com raios (WMO 95–99):** relâmpagos aleatórios a cada 4 a 20 s, com clarão no céu e na luz, e trovão atrasado pela distância (som, fase 2).
- **Tornado:** quando há alerta oficial de tornado numa área, o mundo mostra um funil na posição mapeada do centro do alerta, com nuvem escura em volta e vento forte nas células próximas. No MVP é **só visual**: não arrasta nem fere ninguém. Regras de dano ficam para um GDD próprio.
- **Ciclone tropical (fase 2, GDACS):** espiral de nuvens grande na posição mapeada, chuva e vento forte nas células atingidas.

#### 5.5 Mistura entre células

O cliente mistura as 9 amostras (célula + vizinhas) pelo peso da distância ao centro de cada célula, para nuvem, chuva e vento mudarem aos poucos quando o jogador anda.

#### 5.6 Vento

O vento global do jogo ([vento.md](vento.md), `MEL-57`) passa a usar o vento real: direção base `θ0` = direção de onde o vento sopra na célula (convertida para "para onde"), força base `s0` = velocidade real a 10 m. As rajadas, o tremor e o fator por bioma continuam como no doc do vento. Sem clima recebido, vale o vento procedural atual.

### 6. Coerência com os biomas procedurais

Os biomas do mapa vêm do gerador procedural (umidade, aspereza e calor por ruído), não da Terra. Então pode chover num deserto do jogo porque está chovendo na região real correspondente. Regra para não ficar estranho:

- O **clima real manda no céu e na precipitação**. O bioma só muda a aparência: chuva em deserto vira chuva rala e o chão seca rápido; neve só cai se a temperatura real for ≤ 1 °C, em qualquer bioma.
- A temperatura do jogo (para regras futuras como frio e calor) usa a temperatura real da célula **mais** a correção por altitude do gerador (`T = Treal − g × h`).
- **Decidido em 2026-12-22:** os biomas continuam fictícios e procedurais; a Terra real só escolhe hora, estação, céu e clima ([estacoes-e-duracao-real.md](estacoes-e-duracao-real.md)). Nada no céu ou no clima é acelerado: noite, chuva, nuvens e estações duram o tempo real.

## Fórmulas

| Variável       | Significado                              | Unidade | Faixa             |
| :------------- | :--------------------------------------- | :------ | :---------------- |
| `Px`, `Pz`     | largura e altura do mapa (`worldPeriod`) | m       | ~9.976, ~10.020   |
| `lat0`, `lon0` | âncora da praça (Joinville)              | °       | −26,30; −48,85    |
| `JD`           | dia juliano do instante UTC              | dias    | —                 |
| `θ`            | tempo sideral local                      | °       | 0 a 360           |
| `δ`, `α`       | declinação e ascensão reta               | °       | —                 |
| `h`, `A`       | altura e azimute no céu                  | °       | −90 a 90; 0 a 360 |

- **Ponto do mapa para a Terra:** `lon = wrap180(lon0 + 360 × x / Px)`, `lat = wrap90(lat0 + 180 × z / Pz)`, onde `wrap90` leva o valor para `[−90, 90)` com a volta no polo.
- **Terra para o ponto do mapa (imagem mais próxima da praça):** `x = Px × wrap180(lon − lon0) / 360`, `z = Pz × wrap90(lat − lat0) / 180`.
- **Hora solar local:** `horaLocal = (horaUTC + lon / 15) mod 24`.
- **Dia juliano:** `JD = ms / 86.400.000 + 2.440.587,5`; `d = JD − 2.451.545,0`.
- **Sol:** `g = 357,529 + 0,98560028 × d`; `q = 280,459 + 0,98564736 × d`; `λ = q + 1,915 × sen g + 0,020 × sen 2g`; `ε = 23,439 − 0,00000036 × d`; daí `α` e `δ`.
- **Tempo sideral:** `GMST = 280,46061837 + 360,98564736629 × d` (graus); `θ = GMST + lon`.
- **Altura no céu:** `sen h = sen lat × sen δ + cos lat × cos δ × cos(θ − α)`.
- **Fase da lua:** `k = (1 − cos ψ) / 2`, com `ψ` o ângulo de elongação sol–lua visto da Terra; `k = 0` lua nova, `k = 1` cheia.
- **Célula fina:** `linha = floor((lat + 90) / 2,5)`, `coluna = floor((lon + 180) / 2,5)`.
- **Peso das chamadas Open-Meteo:** `peso = pontos × max(1, variáveis / 10)`.
- **Luz do sol pelas nuvens:** `força = base(h) × (1 − 0,75 × max(cloudLow, cloudMid))`.

**Exemplos nos extremos:**

- Praça (`x = 0, z = 0`): 26,30° S, 48,85° O (Joinville). Em 21/12 às 15:00 UTC (12:00 de Brasília), o sol está quase a pino (altura ~87°, solstício de verão no hemisfério sul).
- `x = +2.500 m` (um quarto do mapa a leste): longitude `−48,85 + 90 = 41,15°` (leste da África). Lá já é noite quando a praça tem fim de tarde.
- `z = +3.500 m`: latitude `−26,30 + 62,9 = 36,6° N`, latitude do Oklahoma, no "corredor dos tornados".
- `z ≈ −3.546 m` (ou `+6.474 m`, a mesma linha pela volta do mapa): costura dos polos, onde `lat0 + 180 × z / Pz` passa por ±90°.

## Casos de Borda

- **Costura dos polos:** o céu salta de polo para polo ao cruzar a linha. O clima também (gelo dos dois lados). Aceito.
- **Sol da meia-noite e noite polar:** saem do cálculo; não há regra especial.
- **Mudança brusca de célula:** a mistura de §5.5 evita degrau; a resposta nova do servidor entra numa transição de 20 s.
- **Relógio do cliente errado:** usa a diferença para o relógio do servidor; o céu fica certo mesmo com o relógio do PC errado.
- **Aba em segundo plano:** ao voltar, o céu pula para a posição certa em um quadro (é função do tempo).
- **Alerta que expira:** o tornado some numa transição de 60 s quando o alerta sai da lista.
- **Mapa de outro tamanho no futuro:** a fórmula usa `worldPeriod`, então serve para qualquer mapa; cada mapa escolhe a sua âncora.
- **Voo livre muito alto:** a camada de nuvens fica abaixo da câmera e passa a ser vista de cima.
- **Jogador no `lite` ou celular:** mesmo céu, com menos passos no shader das nuvens e menos partículas, mas nada desligado.

## Dependências

- **Consome:** mapa e período (`world-map-layout.ts`), relógio do servidor (`/ws/world-sync`), [vento.md](vento.md), [biomas-e-ecologia.md](biomas-e-ecologia.md) (aparência por bioma), [35-niveis-de-detalhe-por-distancia.md](../35-niveis-de-detalhe-por-distancia.md) (sem esconder efeito por distância).
- **É consumido por:** iluminação e sombras do mundo, vento, som ambiente (chuva, trovão), futuras regras de clima (frio, calor, pesca e colheita por clima, criaturas noturnas, "flor da lua" que só abre à noite em [raridade-e-qualidade.md](raridade-e-qualidade.md)).

## Ajustes

| Ajuste                                        |              Valor | Faixa segura               |
| :-------------------------------------------- | -----------------: | :------------------------- |
| Âncora da praça                               | 26,30° S; 48,85° O | qualquer ponto da Terra    |
| Tamanho da célula fina                        |               2,5° | 1° a 5°                    |
| Tamanho da célula global                      |                20° | 10° a 30°                  |
| Validade da célula fina / global / alertas    |    15 / 60 / 5 min | 10–30 / 30–180 / 2–15 min  |
| Orçamento diário de peso                      |              8.000 | até 10.000 (limite grátis) |
| Validade máxima de dado velho                 |               24 h | 6 a 48 h                   |
| Intervalo de pedido do cliente                |              5 min | 2 a 15 min                 |
| Magnitude limite das estrelas                 |                6,0 | 4,5 a 6,5                  |
| Piso de luz à noite (`SKY_LIGHT.NIGHT_FLOOR`) |               0,08 | 0,04 a 0,15                |
| Transição de clima novo                       |               20 s | 5 a 60 s                   |

## Requisitos de Arte/Áudio/UI

- **Arte:** nenhum modelo novo. Lua desenhada por shader (esfera iluminada pelo sol, com manchas de mares por ruído), com disco de 0,9° (1,7× o real, para ler na tela). Partículas de chuva e neve geradas por código, na paleta ATLAS-82.
- **Áudio (fase 2):** loop de chuva em 3 intensidades, trovão perto e longe, vento forte, CC0 ou autoral.
- **UI (fase 2):** créditos "Dados de clima: Open-Meteo.com (CC-BY 4.0)" e "Catálogo de estrelas: d3-celestial (BSD-3)"; mais tarde, relógio local e fase da lua no HUD e um mapa do céu com as constelações.

## Critérios de Aceite

- **Dado** a praça e 2026-12-21 15:00 UTC, **quando** o céu calcula o sol, **então** a altura fica entre 85° e 89° (unitário no shared).
- **Dado** 2026-12-24 (lua cheia real em 24/12/2026), **quando** a fase é calculada, **então** a fração iluminada passa de 0,97 (unitário).
- **Dado** um ponto do mapa, **quando** converte para latitude e longitude e volta, **então** cai no mesmo ponto (unitário).
- **Dado** a API de clima fora do ar e nada no cache, **quando** o cliente pede o clima, **então** recebe `source: 'fallback'` com código 200 (unitário da API).
- **Dado** o orçamento diário estourado, **quando** chega um pedido de célula nova, **então** nenhuma chamada externa sai (unitário da API).
- **Visual (PC do responsável):** dia, pôr do sol, noite com lua e estrelas, céu nublado e chuva, em `1440×900` e `375×812`, sem erro de console; o Cruzeiro do Sul aparece ao sul à noite na praça; `PerfHUD` sem piorar o p99 em mais de 1 ms no `ultra`.

## Plano de Implementação

Cada fase é um commit direto na `main`.

1. **Doc e funções puras** (este lote): este doc, `world-earth-map.ts` (mapa ↔ Terra, hora local), `sky-ephemeris.ts` (sol, lua, fase, tempo sideral, chuvas de meteoros), `world-weather-cells.ts` (células), schemas do clima e o catálogo de estrelas, com testes Vitest.
2. **Backend (feito em 2026-12-22):** módulo [`weather`](../../apps/api/src/modules/weather/weather.module.ts) na API (controller fino, serviço, porta `WeatherSource` com adaptadores Open-Meteo e NWS, cache com Redis opcional, orçamento diário, clima de reserva), variáveis de ambiente e testes Jest.
3. **Céu visual (feito em 2026-12-22, ver [doc 03 §5](../03-motores-graficos-babylon-e-havok.md#5-céu-real-do-mundo-mel-62)):** domo com dispersão atmosférica, sol, lua com fase, estrelas girando pelo tempo sideral, luz e sombras seguindo o sol, exposição de dia e de noite.
4. **Clima visual (feito em 2026-12-22):** nuvens pela cobertura real, chuva, neve, granizo, relâmpagos, neblina, vento real no `MEL-57`, funil de tornado por alerta.
5. **Fase 2:** planetas, eclipses, ciclones (GDACS), sons de chuva e trovão, créditos e HUD.

### Para a versão local (PC do responsável)

- Conferir no navegador: dia, pôr do sol, noite (lua, estrelas, Cruzeiro do Sul ao sul), nublado, chuva e neve, forçando com `?ceuHora=2026-12-21T23:00:00Z` e `?clima=rain` na URL de `/mundo/explorar`, em `1440×900` e `375×812`, sem erro de console; medir no `PerfHUD` (o domo faz até 12 × 6 passos de dispersão por pixel no `ultra`).
- Conferir de noite se a grama, as copas e a floresta do horizonte escurecem junto com o chão (`skyTint`) e se os raios de luz da grama (`light shaft`) não brilham à noite; se brilharem, desligá-los à noite é o próximo ajuste.
- Conferir que o servidor em produção alcança `api.open-meteo.com` e `api.weather.gov` (a nuvem de desenvolvimento não alcança esses endereços).
- Definir `WEATHER_CONTACT` (e-mail ou site do projeto) nas variáveis do Azure para o `User-Agent` da NWS, se quiser.
- Decidir o plano pago da Open-Meteo se o jogo ganhar assinatura ou anúncio.

## Questões em Aberto

- **Biomas pela Terra:** descartado em 2026-12-22 pelo responsável ("mar real não vai dar, mas as estações reais sim"). O mundo é fictício; só o tempo é real.
- **Âncora:** Joinville na praça está bom, ou prefere outro ponto?
- **Tornado com dano:** fica só visual no MVP. Quando virar regra (arrastar, ferir, destruir construções), precisa de GDD próprio.
