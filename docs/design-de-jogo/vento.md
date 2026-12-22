# Vento

> Status: Em implementação (grama ligada em 2026-12-20; árvores, partículas e som pendentes) · Atualizado: 2026-12-21 · Camada: Mundo · Prioridade: P1 · Backlog: `MEL-57`

## Resumo

Um único sistema de vento move tudo o que é leve no mundo: grama, flores, folhas e galhos das árvores, arbustos, partículas, bandeiras e o som do ambiente. Não existe mais balanço próprio, "de enfeite", em cada material. Sem vento, a grama fica parada. Com vento, ela se curva para o mesmo lado e as rajadas passam pelo campo como ondas. A colisão (personagens e criaturas passando pela vegetação) é o outro sistema que move objetos; está em [colisao-e-fisica.md](colisao-e-fisica.md).

## Visão Geral

Pedido do responsável em 2026-12-20: tirar o movimento artificial da grama, porque o vento e a colisão é que vão mover os objetos. O balanço atual vem de senos fixos no shader de cada material (grama em `world-grass.material.ts`, copas em `world-foliage.shader.ts` com `FOLIAGE_WIND`), cada um com seu ritmo, sem direção comum e sem ligação com nada do jogo. Em 2026-12-20 o balanço da grama saiu (commit `a1066f2`): a grama agora fica parada e tem um ponto de entrada para o vento, a função `setGrassWindBend` e o uniform `windBend` em `world-grass.material.ts`, que desloca a ponta das lâminas em metros (mais na ponta, nada na raiz). Este documento define o que entra nesse ponto.

## Fantasia do Jogador

"Vejo a rajada vindo pelo campo antes de ela chegar em mim, ouço as copas lá em cima e sei de onde o vento sopra pela grama e pela fumaça."

## Regras Detalhadas

### 1. Um vento para o mundo todo

- O estado do vento é **global** e **determinístico**: depende só da semente do mapa, do bioma e do relógio do servidor. Dois jogadores lado a lado veem a mesma rajada passar no mesmo instante, sem mandar nada pela rede.
- O relógio é o `serverTimeMs` que o `/ws/world-sync` já manda nos estados. O cliente guarda a diferença entre o seu relógio e o do servidor e usa `tempoVento = (agoraServidor − época do mapa) / 1000`. No modo solo (sessão expirada) usa o relógio local; ninguém percebe a diferença.
- Nada do vento vai para o banco nem para o Redis no MVP.

### 2. Três camadas

| Camada | O que é | Muda a cada | Exemplo |
| :--- | :--- | :--- | :--- |
| **Base** | Direção e força médias do momento | ~10 min (direção) e ~2 min (força) | "brisa de leste" |
| **Rajada** | Manchas de vento mais forte que andam pelo mapa na direção do vento | segundos | a onda clara que corre pelo capim |
| **Tremor** | Vibração rápida das folhas das árvores, só onde já há vento (a grama não treme: decisão de 2026-12-21) | fração de segundo | folhas tremendo |

Sem base, não há rajada nem tremor: **calmaria é calmaria**. Esse é o ponto do pedido.

### 3. Força por bioma e altura

| Lugar | Fator sobre a força base |
| :--- | ---: |
| Campo aberto, pradaria, savana | 1,0 |
| Deserto, praia | 1,2 |
| Montanha (sobe com a altitude, teto 1,8) | 1,4 |
| Pântano | 0,5 |
| Chão de floresta fechada (sob o dossel) | 0,35 |
| Copa das árvores na floresta (acima de ~60% da altura) | 1,0 |
| Praça | 0,8 |

A mistura entre biomas usa os mesmos pesos de bioma que o chão já usa, para não haver degrau na fronteira.

### 4. O que cada coisa faz com o vento

| Objeto | Resposta | Onde roda |
| :--- | :--- | :--- |
| **Grama, flores, ervas** | Curva a lâmina na direção do vento (mais na ponta, nada na raiz), sem tremor próprio: só a força muda com as rajadas. A rigidez muda por espécie (trevo quase não mexe, capim com espiga mexe muito). | shader de vértice da grama, pelo ponto de entrada deixado pela frente da grama |
| **Árvores** | Três movimentos: o tronco inteiro inclina devagar (árvore alta oscila mais devagar), os galhos balançam e as folhas tremem. Amplitude do tronco: no máximo 1,5% da altura no vento forte (uma árvore de 20 m mexe a ponta 30 cm). | shader da folhagem (`world-foliage.shader.ts`) e do tronco, no lugar do `FOLIAGE_WIND` atual |
| **Arbustos e samambaias** | Como a grama, mais rígidos. | mesmo shader da grama ou da folhagem |
| **Partículas** (folhas soltas, pólen, poeira, areia, neve, cinza vulcânica) | Ganham velocidade na direção do vento, com arrasto. | sistema de partículas do Babylon, um emissor por bioma perto da câmera |
| **Fumaça e fogo** | Inclinam na direção do vento. | partículas |
| **Bandeiras, toldos, roupa no varal da praça** | Onda pelo shader, sem física de pano. | shader de vértice |
| **Roupa e cabelo do personagem** | Fora do MVP. Depois, os ossos soltos (capa, cabelo) recebem um empurrão pequeno do vento. Nada de pano simulado. | animação |
| **Água** | Ondinhas e reflexo andam na direção do vento. | shader da água, quando ele ganhar ondas |
| **Som** | Volume e tom do loop de vento sobem com a força no ponto da câmera; copa farfalha mais alto quando a câmera está perto das árvores (já pedido em [escala-real-da-natureza.md](escala-real-da-natureza.md) e [biomas-e-ecologia.md](biomas-e-ecologia.md)). | `GameAudioDirectorStore` |

### 5. Vento no jogo (fora do MVP)

No MVP o vento é **só visual**. Como ele é uma função pura de `(semente, bioma, posição, tempo)` no `@covenant/shared`, o servidor pode calcular exatamente o mesmo valor no dia em que o vento passar a mexer em regras (desvio de flecha, velas de barco, fogo que se espalha, criatura que sente o cheiro do jogador a favor do vento). Nada disso entra sem GDD próprio e OK do responsável.

## Fórmulas

| Variável | Significado | Unidade | Faixa |
| :--- | :--- | :--- | :--- |
| `t` | tempo do vento (relógio do servidor) | s | — |
| `θ0` | direção base do mapa (sorteada pela semente) | rad | 0 a 2π |
| `s0` | força base do clima atual | m/s | 0 a 20 |
| `b` | fator do bioma e da altura (§3) | razão | 0,35 a 1,8 |
| `n1(x)`, `n2(x, z)` | ruído suave periódico (1D e 2D), saída de −1 a 1 | — | — |
| `h` | altura relativa do vértice na planta (0 na raiz, 1 na ponta) | razão | 0 a 1 |
| `k` | rigidez da espécie (maior = mexe menos) | razão | 0,2 a 3 |

- **Direção:** `θ(t) = θ0 + 0,6 × n1(t / 600)` (gira até ~35° em torno da direção do mapa, devagar).
- **Força base:** `s(t) = s0 × (1 + 0,35 × n1(t / 120 + 17))`, nunca abaixo de 0.
- **Rajada no ponto `p = (x, z)`:** `g(p, t) = max(0, n2((p − d × v × t) / L))`, com `d` = vetor da direção, `v = 0,8 × s(t)` (a frente da rajada anda um pouco mais devagar que o vento) e `L = 24 m`.
- **Vento local:** `w(p, t) = s(t) × b(p) × (1 + 0,8 × g(p, t))`.
- **Resposta suave:** `f(w) = w / (w + 6)` (cresce rápido na brisa e satura no vento forte, para a grama nunca deitar de vez).
- **Curvatura da grama:** deslocamento da ponta `= d × 0,35 × h² × f(w) / k` (em metros, vezes a altura da lâmina).
- **Tronco da árvore:** frequência própria `f0 = 0,25 × √(10 / H)` Hz (árvore de 10 m: 0,25 Hz; de 30 m: 0,14 Hz); deslocamento da ponta `= d × 0,015 × H × f(w) × (0,7 + 0,3 × sen(2π × f0 × t + fase))`, aplicado com peso `(y / H)²`.

**Exemplos nos extremos:**

- **Calmaria** (`s0 = 0`): `w = 0`, `f = 0`. Nada se move. Só a colisão mexe a grama.
- **Brisa no campo** (`s0 = 4`, rajada no pico `g = 1`): `w = 7,2`, `f = 0,55`. Capim de 0,6 m com `k = 1` desloca a ponta ~12 cm.
- **Vento forte na montanha** (`s0 = 15`, `b = 1,8`, `g = 1`): `w = 48,6`, `f = 0,89`. A grama curva bem sem deitar; uma araucária de 30 m mexe a ponta ~40 cm, devagar.
- **Chão de floresta** (`s0 = 8`, `b = 0,35`): `w = 2,8` sem rajada, `f = 0,32`. Samambaias mexem pouco; as copas lá em cima mexem com `b = 1`.

## Casos de Borda

- **Volta do mapa:** o mapa é periódico (`wrapPosition`). O ruído das rajadas usa uma textura que repete a cada `128 × L` metros; a largura do mapa deve ser múltipla desse período, ou a rajada dá um salto na emenda. A função do shared escolhe `L` a partir da largura do mapa.
- **Relógio do cliente errado ou aba em segundo plano:** o vento vem do relógio do servidor; ao voltar da suspensão, a grama "pula" para a posição certa em um quadro, sem acumular erro.
- **Perfil `lite`:** sem textura de rajada (só a base e um seno), tremor desligado, árvores só com o movimento do tronco, e grama além de 15 m parada.
- **Voo livre do criador (`MEL-34`) muito alto:** o fator de altura tem teto (1,8); acima das copas não há nada para mexer.
- **Modelo de árvore sem pesos de galho e folha:** usa a altura relativa como peso (comportamento atual), até o modelo passar pelo script do Blender (§Plano, fase 3).
- **Interação com a colisão:** o vento e a dobra pela passagem de personagens somam no mesmo shader; a dobra da colisão vence quando as duas apontam para lados opostos (a lâmina pisada não levanta com a rajada).

## Dependências

- **Consome:** semente e camadas do mapa (`world-map-layout.ts`, pesos de bioma do chão), relógio do servidor (`/ws/world-sync`), [biomas-e-ecologia.md](biomas-e-ecologia.md) (bioma e espécies), [escala-real-da-natureza.md](escala-real-da-natureza.md) (altura das árvores).
- **É consumido por:** grama e cobertura do chão, folhagem e troncos, partículas, água, som do ambiente, futuras regras que usem vento (só com GDD próprio), [colisao-e-fisica.md](colisao-e-fisica.md) (soma no mesmo shader da vegetação).

## Ajustes

Constantes tipadas em `@covenant/shared` (proposta: `WORLD_WIND`).

| Ajuste | Valor | Faixa segura |
| :--- | ---: | :--- |
| Força base padrão (sem clima) | 4 m/s | 0 a 8 |
| Período da direção / da força | 600 s / 120 s | 300 a 1 200 s / 60 a 300 s |
| Giro máximo da direção | ~35° | 15° a 60° |
| Tamanho da rajada `L` | 24 m | 12 a 48 m |
| Ganho da rajada | 0,8 | 0,4 a 1,2 |
| Ponto de meia resposta (`f`) | 6 m/s | 3 a 10 |
| Curvatura máxima da grama | 0,35 | 0,2 a 0,5 |
| Tronco: fração da altura | 1,5% | 0,5% a 3% |
| Frequência do tremor | 2,5 Hz | 1,5 a 4 Hz |
| Distância da grama parada no `lite` | 15 m | 10 a 25 m |

## Requisitos de Arte/Áudio/UI

- **Árvores:** script do Blender que pinta nas cores de vértice dos GLBs de árvore o peso do galho (R), a fase do tremor (G) e a rigidez (B), calculados pela distância ao eixo do tronco e pela altura. Roda no PC do responsável (Blender) e passa pelo `assets:gate`.
- **Grama:** nenhum asset novo; a rigidez por espécie fica numa tabela no código.
- **Partículas:** texturas pequenas de folha, pólen e grão de areia na paleta ATLAS-82 (sem `#000000` nem `#FFFFFF`).
- **Som:** um loop de vento em 3 intensidades e um farfalhar de copa, CC0 ou autoral.
- **UI:** nenhuma no MVP. Um indicador de direção do vento só se uma regra futura usar vento.

## Critérios de Aceite

- **Dado** força base 0, **quando** a cena roda, **então** nenhum vértice de grama ou folha se move por causa do tempo (spec do shader/uniforms).
- **Dado** o mesmo instante do servidor e a mesma posição, **quando** dois clientes calculam o vento, **então** direção e força são iguais (unitário no shared).
- **Dado** uma rajada, **quando** o tempo passa, **então** ela anda na direção do vento à velocidade `v` (unitário no shared).
- **Dado** uma árvore de 30 m e uma de 10 m, **quando** o vento é o mesmo, **então** a de 30 m oscila mais devagar e mexe a ponta mais em metros (unitário das fórmulas).
- **Visual (PC do responsável):** antes e depois em `1440×900` e `375×812`, sem erro de console, e o `PerfHUD` sem piorar o p99 em mais de 0,5 ms no `ultra` e no `balanced`.

## Plano de Implementação

### Custo na GPU

- Um único conjunto de valores por quadro (direção, força, tempo, deslocamento da rajada) calculado na CPU e enviado a todos os materiais de vegetação, no mesmo laço que hoje envia `time`.
- Por vértice: 1 leitura de uma textura de ruído pequena (128×128, um canal, sem mipmap) e cerca de 20 operações. É o mesmo preço do seno atual mais uma leitura de textura.
- Estimativa (a medir no `PerfHUD`): até 0,3 ms por quadro no `ultra` numa GPU média com a grama atual. O `lite` não lê textura.
- Sem física para o vento: nada de corpo Havok, nada no servidor.

### Fases (cada uma um commit direto na `main`)

1. **Funções puras no shared.** `WORLD_WIND`, `windBaseAt(semente, t)`, `windGustAt(p, t)`, `windLocalAt(p, bioma, altura, t)`, gerador da textura de ruído periódica e os schemas, com testes Vitest dos exemplos acima. Sem mexer no cliente.
2. **Cliente: estado e ligação.** `world-wind.model.ts` (estado por quadro a partir do relógio do servidor), textura de rajada e um ajudante único que aplica os uniforms do vento. Liga no ponto de entrada da grama (`windBend` passa a levar a direção e a força base; o shader da grama ganha a leitura da textura de rajada pela posição da raiz e o tremor) e troca o `FOLIAGE_WIND` por esse estado nas copas. Remove o seno solto que sobrar nas copas.
3. **Árvores de verdade.** Script do Blender dos pesos de galho e folha (PC do responsável), shader do tronco com a frequência pela altura, e fallback pela altura para modelos sem pesos.
4. **Partículas e som.** Emissores por bioma perto da câmera, bandeiras da praça, loop de vento e farfalhar ligados à força no ponto da câmera.
5. **Clima real ([ceu-e-clima-real.md](ceu-e-clima-real.md), `MEL-62`).** A direção base `θ0` e a força base `s0` passam a vir do vento real da região (Open-Meteo); chuva e neve usam o mesmo vento. Sem clima recebido, vale o vento procedural atual.

### Estado em 2026-12-20

Decisões do responsável (2026-12-20): vento só visual no MVP e calmaria em cerca de 20% do tempo.

- **Feito no shared:** [`world-wind.ts`](../../packages/shared/src/domain/world-wind.ts) com `WORLD_WIND`, `windBaseAt` (direção e força), `windCalmFactor` (trechos de 5 min, 20% calmos, transição de 20 s) e `windResponse`.
- **Feito na grama:** [`world-wind.model.ts`](../../apps/web/src/app/features/world-sandbox/services/world-wind.model.ts) calcula o vento uma vez por quadro e o aplica em todos os materiais de grama pelo gancho `windBend`, com rajadas por ruído de valor no shader (sem vento, nada se move). Em 2026-12-21, depois da reclamação do responsável (grama agitada, vento parecendo vir de vários lados), saiu o tremor por tufo (cada tufo tremia numa fase própria a 2,5 Hz) e o ruído das rajadas passou a usar um hash sem `sin` e periódico em 64 células, porque o `fract(sin(...))` com coordenadas grandes do mundo virava chiado na GPU. A grama agora só se curva para o lado do vento, com rajadas que andam nessa mesma direção.
- **Diferenças do desenho acima:** o relógio é o do navegador (`Date.now()`), não o do servidor, até o cliente guardar a diferença para o `serverTimeMs`; a base (direção e força) já é igual para todos, mas a posição das rajadas é acumulada por quadro em cada cliente, então dois jogadores podem ver a rajada em lugares um pouco diferentes. O fator por bioma (§3) ainda não entrou: o vento é o mesmo em todo o mapa.
- **Pendente:** copas e troncos (o `FOLIAGE_WIND` continua; não mexer até o responsável decidir sobre o balanço das árvores), pesos de galho no Blender, partículas, bandeiras e som.

## Questões em Aberto

- Clima com tempestades: respondido em 2026-12-22 pelo GDD [ceu-e-clima-real.md](ceu-e-clima-real.md) (clima da vida real).
