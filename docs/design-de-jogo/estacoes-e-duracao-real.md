# Estações e Duração Real do Tempo

> Status: Aprovado (estações no código: shared, backend e cor das plantas) · Atualizado: 2026-12-22 · Camada: Mundo · Prioridade: Alta · Backlog: `MEL-62` (céu e clima reais) e `MEL-45` (gerador v2)

## Resumo

O Covenant é um mundo fictício: continentes, mares, relevo e biomas continuam saindo do gerador procedural. O que é real é o **tempo**: o dia tem 24 horas, a noite dura a noite inteira, a chuva dura as horas que dura de verdade, as nuvens mudam no ritmo do céu real e o inverno dura meses. As coordenadas da Terra de cada ponto do mapa ([ceu-e-clima-real.md](ceu-e-clima-real.md) §1) servem só para escolher a hora, a estação, o céu e o clima, nunca a geografia.

## Visão Geral

Em 2026-12-22 o responsável leu o plano de tirar continentes e biomas da Terra real e decidiu:

> "mar real não vai dar, mas as estações reais sim. Ainda é um mundo ficticio. Eu só quero que seja diferente dos jogos que o dia dura 30 minutos, a chuva dura 15 minutos, a noite dura 5 minutos etc. A ideia é o cara que joga de noite, vai ficar a noite pelo tempo que durar a noite. Se estiver chovendo, a chuva vai durar horas, se tiver no inverno, vão ser meses de neve e de frio, nuvens etc vão durar horas e não minutos."

Este doc substitui o plano anterior ("Biomas pela Terra real", commit `84696c5`), que propunha continentes, relevo e biomas reais. Esse caminho foi descartado.

## Fantasia do Jogador

"Entrei de noite e fiquei a noite toda no escuro, com a lua andando devagar. A chuva de ontem durou a tarde inteira. Em junho, a praça fica fria e cinzenta por semanas; em dezembro, verde e quente."

## Regras Detalhadas

### 1. Regra de ouro: nada acelerado

Nenhum sistema do mundo encurta o tempo para "mostrar mais coisa":

| Fenômeno                         | Duração no Covenant                                                                         | Fonte                                 |
| :------------------------------- | :------------------------------------------------------------------------------------------ | :------------------------------------ |
| Dia e noite                      | 24 horas reais; a noite dura o que dura no lugar e na data                                  | astronomia local (`sky-ephemeris.ts`) |
| Nascer e pôr do sol, crepúsculo  | os minutos reais da latitude e da data                                                      | astronomia local                      |
| Fases da lua                     | 29,5 dias                                                                                   | astronomia local                      |
| Chuva, neve, neblina, tempestade | o tempo que a previsão real mantiver na região                                              | Open-Meteo pelo backend               |
| Nuvens                           | mudam quando a cobertura real muda (a fonte atualiza a cada 15 min); andam com o vento real | Open-Meteo                            |
| Estações                         | o calendário real de cada hemisfério (meses)                                                | data real + latitude mapeada (§2)     |
| Vento                            | direção e força reais da região; as rajadas sim são de segundos, como no real               | Open-Meteo + [vento.md](vento.md)     |

O que pode ser rápido é só o que também é rápido na vida real: rajadas de vento, relâmpagos, gotas caindo, folhas tremendo. As transições de 20 s entre dois estados do clima recebidos do servidor (`WORLD_WEATHER.TRANSITION_SEC`) servem só para a troca não ser brusca; elas não criam clima novo.

### 2. Estações pelo calendário real

Troca o ciclo de 7 dias reais por estação aprovado em 2026-12-19 ([biomas-e-ecologia.md](biomas-e-ecologia.md) §3.1).

- **Fora dos trópicos** (latitude mapeada acima de 23,44° em módulo): quatro estações astronômicas pela data real. No hemisfério sul, verão de 21/12 a 20/03, outono até 20/06, inverno até 22/09 e primavera até 20/12; no norte, o contrário. A data exata de cada equinócio e solstício sai da longitude do sol (`sunEclipticLongitude`: 0° equinócio de março, 90° solstício de junho, 180° equinócio de setembro, 270° solstício de dezembro).
- **Nos trópicos:** duas estações, chuvosa e seca, pela chuva real acumulada nos últimos 30 dias da célula de clima. Sem esse dado, vale a estação astronômica do hemisfério (verão = chuvosa, inverno = seca), que é o padrão do Brasil central.
- **Transição:** a cor das plantas muda aos poucos ao longo de ~2 semanas em volta da troca de estação, como na natureza. Nada muda de um dia para o outro.
- **Neve e frio:** a neve no chão só aparece com neve real caindo ou temperatura real abaixo de 0 °C por vários dias; a estação sozinha não pinta o chão de branco.
- As tabelas de cor do §3.1 de [biomas-e-ecologia.md](biomas-e-ecologia.md) continuam valendo; só muda o relógio que escolhe a coluna.

Como os biomas são fictícios, a estação vem da latitude do ponto, não do bioma: um deserto do jogo na latitude de Joinville tem verão em dezembro, como Joinville.

### 3. Biomas continuam procedurais

O gerador ([gerador-procedural-do-mundo.md](gerador-procedural-do-mundo.md), `MEL-45`) segue como aprovado: terreno, mar raso, rios, biomas, vegetação e pontos de coleta por semente, iguais para todos. Nada de continentes, relevo ou cobertura do solo reais.

Consequência aceita: pode chover num deserto do jogo se estiver chovendo na região real correspondente. A regra de [ceu-e-clima-real.md](ceu-e-clima-real.md) §6 continua: o clima real manda no céu e na precipitação, e o bioma só muda a aparência (chuva rala no deserto, chão que seca rápido).

### 4. Conferência do que já está na `main` (2026-12-22)

Revisão do céu e do clima do `MEL-62` atrás de qualquer ritmo acelerado:

| Item                                                     | Ritmo                                                                           | Situação                                               |
| :------------------------------------------------------- | :------------------------------------------------------------------------------ | :----------------------------------------------------- |
| Sol, lua, estrelas (`world-sky.controller.ts`)           | relógio real (`Date.now()`), recalculado a cada 1 s                             | real                                                   |
| Atalho `?ceuHora=`                                       | só desloca o relógio para conferir; o céu anda em velocidade real a partir dali | real                                                   |
| Clima no cliente (`world-weather.client.ts`)             | pede ao servidor a cada 5 min ou ao trocar de célula                            | real (a fonte muda a cada 15 min)                      |
| Transição entre climas (`world-sky-weather.state.ts`)    | 20 s entre dois estados recebidos                                               | suaviza, não acelera                                   |
| Nuvens andando                                           | vento real × 2,5 (o vento em altitude é mais forte que a 10 m)                  | real                                                   |
| Relâmpagos                                               | sorteio por segundo em tempestade real                                          | real                                                   |
| Clima de reserva sem internet (`fallbackWeatherSample`)  | fixo pela latitude e pela estação; não muda ao longo do dia                     | real (sem ciclos inventados)                           |
| Vento procedural (`windBaseAt`), usado só sem clima real | direção gira em ~10 min, força em ~2 min, calmaria em trechos de 5 min          | aceitável como reserva; some quando o clima real chega |

Nada a corrigir no código já entregue.

## Fórmulas

| Variável | Significado                                         | Unidade |
| :------- | :-------------------------------------------------- | :------ |
| `λ☉`     | longitude eclíptica do sol (`sunEclipticLongitude`) | °       |
| `φ`      | latitude mapeada do ponto                           | °       |
| `P30`    | chuva real somada nos últimos 30 dias na célula     | mm      |

- **Estação astronômica (fora dos trópicos):** índice `k = floor(λ☉ / 90)` (0 primavera do norte, 1 verão do norte, 2 outono do norte, 3 inverno do norte); no hemisfério sul, `k_sul = (k + 2) mod 4`.
- **Avanço dentro da estação:** `t = (λ☉ mod 90) / 90`, de 0 a 1, usado para a transição de cor nas duas semanas das pontas.
- **Estação tropical:** chuvosa se `P30 ≥ 100 mm`, seca se `P30 < 60 mm`, com histerese entre os dois.

**Exemplos:**

- Praça (26,3° S) em 2026-12-22: `λ☉ ≈ 270°`, `k = 3` (inverno do norte), `k_sul = 1` → **verão** no sul, começando (`t ≈ 0`).
- Ponto a 40° N no mesmo dia: inverno.
- Ponto a 5° S com 180 mm nos últimos 30 dias: estação chuvosa.

## Casos de Borda

- **Costura dos polos** (`MEL-62` §1): um lado está no verão e o outro no inverno; aceito, como o salto do céu na costura.
- **Faixa de 23,44°:** entre 20° e 27° a cor mistura as regras tropical e temperada para não haver degrau.
- **Sem histórico de chuva** (servidor novo): estação tropical pelo calendário até juntar 30 dias.
- **Jogador que fica online a noite toda:** vê a noite inteira; nenhuma regra encurta a noite. O piso de luz noturna (`SKY_LIGHT.NIGHT_FLOOR`) garante que ele enxerga o chão.

## Dependências

- **Consome:** [ceu-e-clima-real.md](ceu-e-clima-real.md) (mapa ↔ Terra, astronomia, clima), `sunEclipticLongitude` em `sky-ephemeris.ts`.
- **É consumido por:** cor das plantas e do chão em [biomas-e-ecologia.md](biomas-e-ecologia.md) §3.1, regras futuras de frio e calor, floração e colheita sazonal em [lifeskills-e-coleta.md](lifeskills-e-coleta.md), "flor da lua" de [raridade-e-qualidade.md](raridade-e-qualidade.md) (abre à noite real).

## Ajustes

| Ajuste                                |     Valor | Faixa segura          |
| :------------------------------------ | --------: | :-------------------- |
| Limite tropical                       |    23,44° | fixo (trópicos reais) |
| Faixa de mistura tropical/temperada   | 20° a 27° | 18° a 30°             |
| Transição de cor entre estações       |   14 dias | 7 a 30 dias           |
| Chuva para estação chuvosa (`P30`)    |    100 mm | 60 a 150 mm           |
| Chuva para estação seca (`P30`)       |     60 mm | 30 a 90 mm            |
| Dias abaixo de 0 °C para neve no chão |         3 | 1 a 7                 |

## Requisitos de Arte/Áudio/UI

- **Arte:** nenhum modelo novo; as cores por estação já estão nas tabelas de [biomas-e-ecologia.md](biomas-e-ecologia.md) §3.1.
- **UI (depois):** o HUD pode mostrar a estação e a hora local junto com a fase da lua.

## Critérios de Aceite

- **Dado** a praça em 2026-12-22, **quando** a estação é calculada, **então** é verão (unitário no shared).
- **Dado** 40° N na mesma data, **quando** a estação é calculada, **então** é inverno (unitário).
- **Dado** um ponto tropical com 180 mm em 30 dias, **quando** a estação é calculada, **então** é chuvosa (unitário).
- **Dado** qualquer sistema do céu e do clima, **quando** se mede a duração da noite, da chuva ou das nuvens, **então** ela segue o relógio e a previsão reais (revisão de código, §4).

## Plano de Implementação

1. **Este doc** e os ajustes nos docs ligados (feito em 2026-12-22).
2. **Shared:** `worldSeasonAt(φ, utcMs, chuva30d?, previousTropical?)` implementado em [`packages/shared/src/domain/world-season.ts`](../../packages/shared/src/domain/world-season.ts) com a estação, o avanço `t`, a mistura tropical e regra de reserva do calendário tropical (primavera/verão = chuvosa, outono/inverno = seca), coberto por 5 testes Vitest (feito em 2026-12-22).
   Depois ganhou `colorWeights` (pesos das quatro estações para a cor, com a troca de ~2 semanas e a faixa tropical; chuvosa pinta como verão e seca como inverno), `seasonTransitionWeights` e `groundSnowFromClimate`.
3. **Backend (feito em 2026-12-22):** em vez de juntar 30 dias de chuva no Redis, o `WeatherModule` pede o histórico pronto à Open-Meteo ([`open-meteo.climate-source.ts`](../../apps/api/src/modules/weather/open-meteo.climate-source.ts), `past_days=30`, peso ~2,2) e guarda 6 h por célula ([`weather-climate.resolver.ts`](../../apps/api/src/modules/weather/weather-climate.resolver.ts)). Funciona desde o primeiro dia, sem esperar 30 dias de histórico. A resposta de `GET /api/v1/world/weather` ganhou `climate` (chuva de 30 dias e dias seguidos de geada), nulo sem fonte.
4. **Cliente (feito em 2026-12-22, versão leve):** [`world-season-tint.model.ts`](../../apps/web/src/app/features/world-sandbox/services/world-season-tint.model.ts) calcula a estação do ponto da câmera a cada minuto e dá um tom por grupo de planta (caducifólias, ipês, coníferas, gramíneas e a mata do horizonte), que multiplica o `skyTint` já enviado aos shaders próprios. Sem shader novo e sem custo por quadro. Ainda não há galhos nus no inverno nem floração por estação; isso entra com a vegetação por estação do `MEL-45`. A neve no chão espera um sistema de chão próprio (`groundSnowFromClimate` já decide quando).

## Questões em Aberto

- Nenhuma para este doc. A neve acumulada no chão e o frio como regra de jogo (roupa, fogueira) ficam para GDDs próprios.
