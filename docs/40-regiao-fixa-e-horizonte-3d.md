# 40 — Região fixa do servidor e horizonte em 3D leve

> **Pedido do responsável (2026-12-27):** "Os objetos precisam estar fixo no servidor naquela posição, independentemente do jogador está conectado ou não" e "um jogador poderia passar aquela coordernada para outro e o outro deve encontrar o mesmo objeto". Foto no lugar da planta não serve para nada de que o jogador se aproxime ("cara não da de fazer foto").
> **Estado:** teste numa região só, desligado por padrão. Liga com `?regiao=fixa` na barra de endereço; sem isso, o jogo segue igual.
> **Complementa:** [doc 35](35-niveis-de-detalhe-por-distancia.md), [doc 37](37-vista-de-longe-e-relevo.md) e [doc 39](39-plano-otimizacao-cpu-memoria-e-streaming-mundo.md).

## 1. Como testar

1. `npm run local` (a migração nova entra sozinha no banco local).
2. Abrir `http://127.0.0.1:4300/mundo/explorar?regiao=fixa`, já com a conta logada (cortar exige conta).
3. Tecla `M` e clicar perto de `x 4700, z 3600`, ~6 km a nordeste da praça. A mata fica ali; o trigo, a oeste (`x 3950, z 3500`).
4. A pé, chegar a 5 m de uma árvore: aparece **Cortar árvore · G**. Ela some para todos e volta em 2 minutos.

## 2. Como funciona

| Parte                           | O que faz                                                                                                                                                                                                                                                     |
| :------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Assar** (`world:bake-region`) | [`scripts/world-region/`](../scripts/world-region/bake-region.mjs) roda o gerador do jogo uma vez e grava árvores, pedras e arbustos em `apps/api/assets/world-regions/`. Rodar de novo dá os mesmos bytes; `WORLD_GENERATOR_VERSION` vai no arquivo.         |
| **Lista**                       | [`world-region-objects.ts`](../packages/shared/src/domain/world-region-objects.ts), 15 bytes por objeto. O número do objeto é o lugar dele (`pedaço:pedaço:cm:cm`), então não muda se um vizinho sair da lista.                                               |
| **Dono**                        | `WorldObjectsModule` na API: `GET /api/v1/world/regions/:id/{objects,carpet,changes}` (público, com `ETag`) e `object:cut` → `object:state` em `/ws/world-sync`. O servidor confere conta, objeto, tipo e distância.                                          |
| **Mudanças**                    | Tabela `WorldObjectChange`: uma linha por objeto cortado (cortado quando, volta quando). O estado sai da data (`worldObjectStageAt`), sem rotina varrendo o mundo. Crescer e mudar de estação entram do mesmo jeito.                                          |
| **De perto**                    | O pedaço montado usa a lista no lugar das árvores calculadas (`chunkSceneryOf`). Capim e flores seguem calculados.                                                                                                                                            |
| **De longe**                    | [`world-region-far.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-region-far.view.ts): cada árvore vira uma casca 3D com 330, 90 ou 20 triângulos, moldada e pintada a partir do modelo dela. A de verdade aparece antes de a leve sair. |

O capim, o trigo e as flores de longe viram um tapete: altura, cor e quanto cobrem, medidos dos modelos de verdade em cada ponto de 8,7 m, somados ao chão que já existe.

## 3. Números medidos

| Medida                               | Região (2,2 × 1,9 km)                     | Mundo de 200 × 200 km (estimativa)                      |
| :----------------------------------- | :---------------------------------------- | :------------------------------------------------------ |
| Objetos fixos                        | 81.778 (4.650 árvores)                    | ~630 milhões (~13 milhões de árvores)                   |
| Arquivos                             | 1,9 MB (1,4 MB comprimidos)               | ~12 GB no servidor; o jogador só baixa as regiões perto |
| Triângulos de longe, todos os níveis | 2,2 milhões enviados, um nível por árvore | depende do alcance: longe, 20 por árvore                |
| Tempo para assar                     | ~36 s com 4 núcleos                       | ~36 h com 4 núcleos, uma vez                            |

A estimativa vem de 313 pedaços sorteados no mundo inteiro (38% têm objeto, 66 objetos por pedaço em média), com erro de uns 10%.

## 4. Achado no jogo de hoje: capim e flores somem de longe

Os cartazes das plantas pequenas soltam a memória ao nascer (`world-plant-cards.view.ts`) e soltam de novo em `releaseNatureKitCpuGeometry`. Na segunda vez o Babylon zera a conta de triângulos (`Geometry.clearCachedData`), e todo lote feito depois desenha zero. Desde `39cda30` (25/12) o trigo, o capim e as flores não aparecem além de ~100 m. A correção é não soltar duas vezes; **por ora vale só com `?regiao=fixa`** (`keepsReleasedCard`), à espera da decisão do responsável de ligar para todos.

## 5. O que falta para o mundo todo

- Carregar as regiões aos poucos conforme o jogador anda (hoje é uma só, inteira).
- Assar por ladrilho em paralelo e guardar no armazenamento de arquivos, fora do repositório.
- Juntar as árvores muito longe em grupos: a 20 km nem 20 triângulos por árvore cabem.
- Conferir FPS e WebGPU num computador com placa de vídeo: aqui só houve imagem sem placa, em WebGL2.
- Cacto ainda não tem versão leve (não há nenhum nesta região).
