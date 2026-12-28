# 42 — Modo vista: a paisagem de quem voa

> **Pedido do responsável (2026-12-28):** "Eu queria voar no jogo e ter uma visão mais ou menos assim", com dois prints de referência (um vale verde visto de cima, com serras azuis em camadas, e um vale com vulcão e nuvens rosadas).
> **Estado:** desligado por padrão. Liga com `?visual=vista`; `?visual=normal` desliga, e a aba lembra da escolha. Só no WebGL2, o motor padrão (com a vista ligada o jogo não tenta o WebGPU).
> **Complementa:** [doc 37](37-vista-de-longe-e-relevo.md) e [doc 38](38-ceu-atmosfera-nuvens-e-agua.md).

As referências valem para qualidade, luz, cor e composição. Nenhum personagem, lugar, símbolo ou arte delas foi copiado.

## 1. O que estava errado na vista de hoje

No mesmo enquadramento, de dia, em ordem de peso: chão verde-limão de uma cor só; árvores em roxo, laranja, vermelho e cinza misturadas como confete; montanha longe com o mesmo contraste do chão perto (sem ar no meio); nenhuma sombra no chão; montanha branca lisa como gesso; céu vazio.

## 2. O que o modo muda

| Parte | Como |
| --- | --- |
| Ar azul em camadas | `fogTerms` substitui `atmoFogTerms` em todos os materiais, sem passada extra. O azul some mais devagar que o vermelho e a conta parte da altura do vale (`vista-valley-floor.ts`), não do nível do mar. |
| Chão | Três verdes em manchas grandes, terra clara nas quebras do relevo, sem a grama granulada de longe (`carpetField`, `extraDiffuse`). |
| Montanha | Rocha fria e quente, musgo no plano, relevo de fendas na luz (`vistaCrag`) e neve só no alto. |
| Copas de longe | Malha leve (tronco e copa, menos de 80 triângulos) no lugar dos cartazes cruzados, com a mesma posição, tamanho e espécie (`vista-canopy.*`). Capim, arbustos e flores de longe não mudam. |
| Cores das árvores | Uma paleta curta de verdes (`vista-palette.data.json`), igual de perto e de longe, para nada mudar de cor ao chegar. |
| Sombra das árvores | Um mapa visto de cima, 2048 × 2048 para 4 km, refeito aos poucos (3 ms por quadro) quando o herói anda 512 m ou o sol muda; chão e grama leem o mesmo mapa (`vista-tree-shade.*`). |
| Luz | De dia, sol 12% mais forte e luz do céu 22% mais fraca e azulada (`vista-light.model.ts`). |
| Céu | Azul claro que chega creme ao horizonte, com nuvens pintadas no domo. |

Os shaders moram em `vista/vista-shaders.data.json` e entram por troca de função (`replaceGlslFunction`). Se o shader do jogo mudar e o encaixe sumir, a troca falha com aviso e o teste `vista-shaders.spec.ts` pega antes.

## 3. Defeito achado no caminho

A 700 m de altura a pintura do chão, a sombra das nuvens e o relevo da montanha sumiam. O material do chão só religa a textura de ruído quando troca de shader, e lá no alto outra malha ocupava a vaga dela. Na vista o plugin do chão religa a textura sempre. O visual padrão ficou como estava.

## 4. Peso

Medido no mesmo ponto (`x -95000, z -23000`, 160 m acima do chão, Ultra), num computador sem placa de vídeo, a 640 × 360:

| | Hoje | Vista |
| --- | --- | --- |
| Triângulos por quadro | 1,43 milhão | 2,56 milhões |
| Malhas na tela | 169 | 211 |
| Tempo do quadro sem placa | 3,02 s | 3,43 s |

O tempo sem placa só serve para comparar um com o outro (13% a mais). FPS e tempo na placa de vídeo só dá para medir no computador do jogador, com o PerfHUD (`P`).

## 5. Onde ver

Entrar com `?visual=vista&clima=clear&ceuHora=2026-12-29T00:10:00Z` (nesta longitude é dia nessa hora), ligar o voo (`F`) e ir para `X -95000`, `Z -23000`, a ~566 m de altura, olhando para nordeste. Outro ponto bom é `X 9000`, `Z -31000`, a ~326 m, olhando para oeste, com `ceuHora=2026-12-28T17:30:00Z`.

## 6. O que ainda falta para chegar na referência

- **Relevo:** a referência tem barrancos, degraus e pedras em todo canto. O nosso vale é liso, e o relevo é do servidor.
- **Forma das árvores e rochas de perto:** as peças são as mesmas de hoje, só com outra cor e luz.
- **Praça e arredores:** é uma planície de trigo; não há serra perto para compor a vista.
- **Rios e lagos no vale**, que dão os claros da composição.
