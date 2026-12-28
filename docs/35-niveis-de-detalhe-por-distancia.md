# 35 — Níveis de detalhe por distância (LOD)

> **Pedido do responsável (2026-12-20):** "Zoom perto, melhor qualidade e mais detalhes, zoom distante, visão ampla e distante e menos detalhes em vegetação, árvores, monstros, players, equipamentos etc, focando mais na quantidade dos objetos na cena do que na qualidade de cada um."
> **Complementa:** [doc 29](29-plano-desempenho-do-mundo-3d.md) (desempenho e tiers de hardware), [doc 30](30-guia-de-estilo-do-mundo.md) (estilo e pipeline do Tripo) e [escala real da natureza](design-de-jogo/escala-real-da-natureza.md).
> **Fora deste doc:** a grama rasteira e os tufos (tarefa própria da grama, que já troca tamanho e densidade pela distância).

---

## 1. Resumo para leigos

- **Sim, a mesma árvore pode ser bonita de perto e leve de longe.** O jogo guarda várias versões do mesmo modelo, com mais ou menos triângulos, e escolhe a versão pela distância até a câmera. De longe ninguém vê a diferença entre 14 mil e 600 triângulos, mas a placa de vídeo sente: com a versão leve cabem dezenas de vezes mais árvores na tela.
- **A regra vale para tudo:** árvores, pedras, arbustos, monstros, outros jogadores e equipamentos. Perto = versão completa; meio = versão média; longe = versão leve; horizonte = só um "cartaz" (imagem da árvore num plano), quando chegar essa fase.
- **O que já está no jogo (2026-12-21):** as árvores usam quatro versões pela distância (§4), com a árvore de fundo `-far` e cartazes até o horizonte feitos pela versão local (§6). Faltam jogadores pela distância e o nível por árvore.

## 2. Como era antes

Medido no código em 2026-12-20:

| Tipo                           | Versões que existem                                                    | Como o jogo escolhia                                                                         |
| :----------------------------- | :--------------------------------------------------------------------- | :------------------------------------------------------------------------------------------- |
| Árvores do Tripo (14)          | `-ultra` (14 mil triângulos), `-balanced` (6,5 mil), `-lite` (2,4 mil) | Só duas por aparelho: a do tier no anel de 1 pedaço em volta do jogador, a de baixo no resto |
| Pedras, arbustos, flores (CC0) | Uma versão só                                                          | Sempre a mesma                                                                               |
| Personagens e equipamentos     | Kit `studio` (detalhado) e `world` (leve)                              | Herói local sempre `studio`; outros jogadores sempre `world`, mesmo colados no herói         |
| Monstros                       | Ainda não existem no mundo                                             | —                                                                                            |

Um pedaço (_chunk_) tem cerca de 69 × 60 m. O raio de natureza é 2 pedaços no `lite`, 3 no `balanced` e 4 no `ultra` ([`worldNatureRadiusChunks`](../apps/web/src/app/features/world-sandbox/services/world-atmosphere.model.ts)). A câmera fica de 2 a 30 m do herói.

## 3. Regra geral

Cada tipo de objeto tem até quatro níveis. Desde 2026-12-22 a distância conta árvore por árvore, em metros até o herói ([`sceneryDetailAt`](../apps/web/src/app/features/world-sandbox/services/world-scenery-detail.model.ts), números em `distanceM` no [`.data.json`](../apps/web/src/app/features/world-sandbox/services/world-scenery-detail.data.json)). Cada árvore tem um sorteio fixo que empurra a troca até 12 m, para a floresta não mudar toda numa linha reta.

| Nível     | Onde                                   | O que muda                                                      |
| :-------- | :------------------------------------- | :-------------------------------------------------------------- |
| Perto     | Até 40 m (+ sorteio)                   | Melhor modelo e textura que o aparelho aguenta; sombra; colisão |
| Meio      | De 40 m até 104 m (+ sorteio)          | Modelo do tier do aparelho; sombra só até o anel 1              |
| Longe     | Do fim do meio até o raio da natureza  | Modelo leve, sem sombra, sem grama e plantas miúdas             |
| Horizonte | Além do raio, sobre o terreno distante | Cartaz (impostor): 2 a 4 triângulos por árvore, em lote         |

Princípios:

1. **Desenho em lote sempre.** Cada nível de cada modelo vira uma malha com _thin instances_ por região ([`world-scenery-batcher.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-scenery-batcher.view.ts)); a região só separa perto/longe da física; quando o herói anda mais de 4 m, só as regiões com árvores ao alcance da troca são remontadas, uma por quadro, sem criar objetos ([`world-scenery-focus.ts`](../apps/web/src/app/features/world-sandbox/services/world-scenery-focus.ts)).
2. **Longe ganha quantidade, não qualidade.** O que o nível longe economiza vira raio maior ou mais árvores, nunca um modelo melhor.
3. **Troca sem salto.** Os níveis vêm do mesmo original do Tripo, então a silhueta é a mesma; a neblina e o dissolve da natureza ([`world-nature-reveal.plugin.ts`](../apps/web/src/app/features/world-sandbox/services/world-nature-reveal.plugin.ts)) escondem a borda.
4. **Arquivos por nível, feitos fora do jogo.** Reduzir malhas no navegador custa tempo de carregamento e estraga a textura pintada; os níveis saem do Blender (`scripts/blender/`), como as árvores de hoje.

## 4. Árvores (atualizado em 2026-12-21)

Arquivo de árvore por nível e por tier ([`world-scenery-detail.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-scenery-detail.model.ts)):

| Tier do aparelho | Perto (≤ 28 m) | Meio (≤ 88 m) | Longe  | Horizonte (`farTiles`) |
| :--------------- | :------------- | :------------ | :----- | :--------------------- |
| `lite`           | `-lite`        | `-far`        | `-far` | impostor (4 tris)      |
| `balanced`       | `-balanced`    | `-lite`       | `-far` | impostor (4 tris)      |
| `ultra`          | `-balanced`    | `-lite`       | `-far` | impostor (4 tris)      |

> **Atualização térmica (2026-12-28):** no modo `WORLD_FULL_DETAIL`, o raio da natureza passou para `4` pedaços (`FULL_DETAIL_NATURE_RADIUS_CHUNKS = 4`, ~260 m), árvores usam `-balanced` até `28 m`, `-lite` até `88 m` (faixa `12 m`) e `-far` além (sem `-ultra.glb` de 4 MB no mundo aberto), pequenas plantas trocam em `14 / 42 m`, e o sub-bosque miúdo sai em `pebbles/litter: 80 m` e `grass/flowers: 140 m`.

- **Concluído em 2026-12-21:** os 14 modelos `-far.glb` (~600 tris, textura 256² WebP, Draco) foram gerados localmente via [`scripts/blender/build-far-trees.py`](../scripts/blender/build-far-trees.py) e registrados no `asset-manifest.json`; [`world-nature-kit.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-nature-kit.view.ts) agora carrega `byDetail.meio` de forma independente do tier do aparelho; `bush` entra em `farSkipKinds` (`fadeRange [68, 104]`); o descarte por distância da folhagem migrou para o _vertex shader_ ([`world-foliage-shaders.data.json`](../apps/web/src/app/features/world-sandbox/services/world-foliage-shaders.data.json)); `REFRESH_RATE.ultra = 2` em [`world-shadows.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-shadows.view.ts); e o atlas RGBA 4×4 [`tex_env_arvores_impostor.webp`](../apps/web/public/assets/game/textures/env/tex_env_arvores_impostor.webp) ([`scripts/blender/build-tree-impostor-atlas.py`](../scripts/blender/build-tree-impostor-atlas.py)) alimenta os impostores cruzados de 4 triângulos em [`world-horizon-forest.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-horizon-forest.model.ts) / [`world-horizon-forest.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-horizon-forest.view.ts) cobrindo até ~2,8 km sem lacunas na transição.

- **Detalhe máximo ligado (2026-12-22, pedido do Rodrigo):** a chave `WORLD_FULL_DETAIL` ([`world-full-detail.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-full-detail.model.ts)) vem ligada. Árvores sempre na versão de perto (`ultra`) em qualquer distância e aparelho, natureza de verdade num raio de 8 pedaços em qualquer aparelho, e terreno distante com células de ~9, ~17 e ~35 m até ~17 km. Além do raio de 8 pedaços, árvores e flores ainda são cartazes, porque não há como carregar milhões de modelos 3D. Com a chave em `false`, volta tudo para os níveis por aparelho desta página.
- **Malha da árvore pelo tamanho na tela (2026-12-22, calibrado em 2026-12-26 com `MEL-89`):** o PerfHUD do Rodrigo mostrou ~489 milhões de triângulos (e depois ~305 milhões na floresta fechada a 210 m de altura, 12 a 14 FPS na Arc B580). Nenhuma árvore some nem vira cartaz por isso. A distância é **medida no chão** (`x, z`; o `MEL-89` tinha passado para 3D e, voando, todas as árvores viravam a versão de fundo, facetada e chata vista de cima, e o capim e as plantas sumiam — relato do Rodrigo de 2026-12-26 a 40, 128 e 172 m): `-ultra.glb` (80 mil) até ~40 m, `-lite.glb` (15 mil) até ~140 m e `-far.glb` (~700) além, todas com cachos de folhas na copa (`world-leaf-shell`, [doc 36](36-arvores-procedurais.md) §9), cada árvore trocando inteira na sua distância (faixa de 12 m) e reavaliada a cada 16 m andados (`FULL_DETAIL_TREE_DISTANCE_M` em [`world-full-detail.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-full-detail.model.ts)). Árvores `-lite`/`-far` compilam com `#define OPAQUE_FAR` (Hardware Early-Z), só o miúdo do chão sai longe, medido no chão (pedrinhas e folhas secas além de ~140 m, capim baixo e flores além de ~200 m, faixa de 16 m; samambaias e arbustos ficam sempre) e as sombras usam proxy `-far.glb` oculto (`layerMask = 0`), pausando acima de 70 m de altitude.
- **Regra do Rodrigo (2026-12-22):** nada da vegetação aparece, some, dissolve ou pontilha pela distância, nem andando nem voando. Cada pedaço perto do herói (anel `NEAR_LEVEL`, ~840 m) tem cartazes no lugar, tamanho e giro exatos de cada árvore de verdade ([`world-horizon-real-trees.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-horizon-real-trees.model.ts)). O cartaz de um pedaço só some no quadro em que a região de verdade daquele pedaço já foi montada (máscara de pedaços desenhados, [`world-horizon-forest.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-horizon-forest.view.ts)); as árvores de verdade não têm mais corte por distância. Mais longe, os cartazes são sorteados por bioma. Campos floridos ganham touceiras leves de pontinhos de cor até o horizonte, e flores e samambaias se afastam quando o herói passa ([`world-plant-bend.plugin.ts`](../apps/web/src/app/features/world-sandbox/services/world-plant-bend.plugin.ts)).

## 5. Os outros tipos

| Tipo                         | Perto                             | Meio                           | Longe / horizonte                                    | O que falta                                                                                                                                       |
| :--------------------------- | :-------------------------------- | :----------------------------- | :--------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ |
| Pedras e rochas              | Modelo atual                      | Modelo atual                   | Modelo atual sem sombra                              | Pedras do Tripo com 3 níveis (lote de vegetação, [doc 32](32-lote-vegetacao-tripo.md))                                                            |
| Arbustos, samambaias, flores | Modelo atual                      | Modelo atual                   | Somem com dissolve (já é assim)                      | Versões do Tripo com 2 níveis                                                                                                                     |
| Outros jogadores             | Kit `studio` até ~15 m            | Kit `world`                    | Kit `world` sem sombra; só a silhueta além de ~120 m | Troca `world` ↔ `studio` pela distância em [`remote-avatars.view.ts`](../apps/web/src/app/features/world-sandbox/services/remote-avatars.view.ts) |
| Monstros e fauna             | Modelo completo, animação a 60 Hz | Modelo médio, animação a 30 Hz | Modelo leve, animação a 10 Hz; nada além do raio     | Cada monstro do Tripo sai com 3 níveis (`character_kit_lod.py` já faz isso para o kit)                                                            |
| Equipamentos                 | Peça própria com detalhe          | Peça do kit `world`            | Fundida no corpo (sem malha própria)                 | Seguir o kit do personagem; nenhuma peça nova sem as duas versões                                                                                 |
| Efeitos (magias, partículas) | Partículas completas              | Metade das partículas          | Só um brilho                                         | Entra junto com o combate em tempo real                                                                                                           |

Orçamento de triângulos por objeto (alvo para assets novos):

| Tipo                  | Perto  | Meio  | Longe | Horizonte |
| :-------------------- | :----- | :---- | :---- | :-------- |
| Árvore grande         | 14.000 | 6.500 | 600   | 4         |
| Pedra / arbusto       | 3.000  | 1.200 | 300   | —         |
| Monstro               | 15.000 | 5.000 | 1.200 | —         |
| Jogador + equipamento | 20.000 | 6.000 | 1.500 | —         |

## 6. Próximas fases

1. **Árvore de fundo (feito em 2026-12-21, versão local, commit `da7c924`).** Os 14 arquivos `-far.glb` estão no jogo e a tabela de [`world-scenery-detail.data.json`](../apps/web/src/app/features/world-sandbox/services/world-scenery-detail.data.json) usa `far` no nível longe.
2. **Cartazes no horizonte (feito em 2026-12-21, versão local, commits `da7c924` e `5663e78`).** Atlas assado no Blender (`scripts/blender/build-tree-impostor-atlas.py`) e cartazes sobre o terreno distante até ~2,8 km ([`world-horizon-forest.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-horizon-forest.view.ts)), com neblina clara e horizonte de 10 km.
3. **Jogadores pela distância.** Outros jogadores trocam para o kit `studio` quando chegam perto do herói e voltam ao `world` quando se afastam, com folga para não ficar trocando na borda.
4. **Nível por árvore (feito em 2026-12-22).** Cada árvore escolhe a versão pela própria distância até o herói, sem esperar a troca de pedaço.

## 7. O que conferir na máquina local

- Andar pela floresta no `balanced` e no `ultra` olhando as árvores perto do herói: devem estar mais nítidas que antes no `balanced`.
- Andar devagar pela floresta e ver se alguma árvore pisca ou some ao trocar de versão (a troca agora acontece árvore por árvore, a cada 4 m de caminhada).
- Comparar FPS antes e depois no laboratório de desempenho (`scripts/perf-world-lab.mjs`) nos dois tiers.

## 8. Detalhe máximo só no Ultra (2026-12-25)

Pedido do responsável: o jogo precisa caber em celular e PC fraco, com o Ultra 100% ligado. A chave `WORLD_FULL_DETAIL` continua ligada, mas [`worldFullDetailFor(tier)`](../apps/web/src/app/features/world-sandbox/services/world-full-detail.model.ts) só a aplica no Ultra. No Lite e no Equilibrado voltam os perfis por aparelho: raio da natureza 2 e 3 pedaços, grama e terreno distante do próprio nível e as versões `-lite`/`-far` dos modelos. O kit da natureza leva `fullDetail` para o agrupador do cenário trocar de versão pela regra certa, e a região guardada em memória ([`world-chunk-prefetch.ts`](../apps/web/src/app/features/world-sandbox/services/world-chunk-prefetch.ts)) vai no máximo ao próprio raio da tela (Ultra 33 × 33 pedaços, Lite 9 × 9).

Medido na nuvem (Chromium com placa por software, 1366 × 768, Lite, 5 min): navegador inteiro ~1,4 GB (processo da aba ~0,5 GB, processo da placa ~0,6 GB), 4,6 M triângulos e 12,7 mil objetos de cenário. Antes, no mesmo perfil, passava de 3,5 GB com 31 M triângulos e 480 mil objetos. A meta para PC de 4 GB e celular é a aba com a placa abaixo de ~1 GB; o próximo corte é a memória dos workers e do terreno distante.

## 9. Leve pela câmera, não pela qualidade (2026-12-26)

Pedido do responsável: "priorize deixar leve aproximando a tela ao invez de piorar a qualidade grafica". No Lite e no Equilibrado a câmera afasta menos ([`WORLD_FOLLOW_MAX_RADIUS_BY_TIER`](../apps/web/src/app/features/world-sandbox/services/chibi-follow-camera.ts): Lite 14 m, Equilibrado 20 m, Ultra 30 m), e o que fica perto volta à qualidade do Ultra: a grama de perto ([`world-ground-cover.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-ground-cover.model.ts)) tem a mesma densidade em todos os níveis e só muda o raio, e o kit da natureza usa em todos os níveis a troca pelo tamanho na tela (`-ultra` até 60 m nas árvores e 12 m nas plantas baixas). O que o Lite e o Equilibrado cortam é o alcance: raio da natureza, grama distante e do horizonte e terreno distante continuam do próprio nível (§8).

Medido na nuvem (Chromium com placa por software, 1366 × 768, Lite, 6 min): navegador ~1,9 GB (processo da aba ~0,7 GB, processo da placa ~1 GB), 8,1 M triângulos, 12,7 mil objetos. Em relação ao §8 o aumento vem quase todo das texturas dos modelos `-ultra` das árvores (~380 MB decodificadas, contra ~75 MB dos `-lite`).

Escolha do responsável (2026-12-26, "Reduzir as texturas"): no Lite os modelos `-ultra` de perto carregam com as texturas pela metade ([`world-texture-shrink.ts`](../apps/web/src/app/features/world-sandbox/services/world-texture-shrink.ts)): depois de carregar o arquivo, cada textura é decodificada de novo em 50% do tamanho a partir da própria imagem do arquivo. Equilibrado e Ultra seguem com a textura inteira. Medido na mesma rodada (Lite, 5 min): texturas de ~480 para ~235 MB e navegador inteiro ~1,65 GB.

- **Atualização visual e LOD Ultra (2026-12-27, `MEL-116`):** no detalhe máximo (`WORLD_FULL_DETAIL`), `FULL_TREE_FILES.meio` passou a usar `-balanced.glb` (evitando pular direto para `-lite.glb`), `FULL_DETAIL_NATURE_RADIUS_CHUNKS` subiu para `7` (~455 m), `FULL_DETAIL_TREE_DISTANCE_M` foi ajustado para `{ perto: 60, meio: 200, band: 16, refocus: 8 }`, `FULL_DETAIL_SMALL_DISTANCE_M` para `{ maxHeightM: 2.5, perto: 28, meio: 80, band: 6, cardBand: 18 }` e `UNDERSTORY_CULL_M` para `{ pebbles: 180, litter: 180, grass: 300, flowers: 300 }`. Cada LOD re-assado no Blender mantém sua própria textura (removida `deduplicateNatureLodTextures`, que corrompia UVs de arbustos, pedras e `tintTexture` das copas), arbustos (`bush`) nunca usam `-far.glb` (114–210 tris ocos), `textureScaleForModel` mantém escala `1` no `ultra` e o boost de cobertura alfa por mipmap em `world-foliage-shaders.data.json` passou a rodar também em WebGPU (sem guarda `defined(WEBGL2)`).
- **Estilo Zelda + corte de triângulos/overdraw (2026-12-28):** a partir do snapshot `PerfHUD` em `P4 / ultra` (`40,7M` triângulos, `407,7k` objetos, `gpu.frameMs 43,08 ms` na Intel Arc B580) e da escolha do responsável pelo estilo Zelda: `FULL_DETAIL_NATURE_RADIUS_CHUNKS` foi ajustado para `6` (~390 m), `FULL_TREE_FILES.meio` voltou para `'lite'`, `FULL_DETAIL_TREE_DISTANCE_M` para `{ perto: 38, meio: 120, band: 14, refocus: 8 }`, `FULL_DETAIL_SMALL_DISTANCE_M` para `{ maxHeightM: 2.5, perto: 18, meio: 56, band: 6, cardBand: 18, cardClimb: 2.5 }`, `UNDERSTORY_CULL_M` para `{ pebbles: 120, litter: 120, grass: 200, flowers: 200 }` (`EXTRA_SWAP_RANGES` sincronizado em `world-scenery-focus.ts`), `FAR_REGION_SPAN_CHUNKS` para `2` (frustum culling 4× mais fino), `world-leaf-shell.data.json` com menos cards e tufos maiores (`ultra: 0.42 / 1.55`, `balanced: 0.3 / 1.75`, `lite: 0.22 / 1.95`, `far: 0.14 / 2.45`), `world-ground-cover.model.ts` com `NEAR_LOOK.blades: 11`, `CLOSE_LOOK.blades: 8`, `FAR_GRASS_PROFILES.ultra: 4.5 / 10` e `HORIZON_GRASS_PROFILES.ultra: 1.8 / 6`, e shading *soft-toon* quente/frio com oclusão de copa/raiz, rim Fresnel e backlight translúcido em `covenantFoliage` e `covenantGrass` (`shadows.DARKNESS: 0.44` em `world-sky.data.json`).

## 10. Enxergar de longe no Lite e no Equilibrado (2026-12-26)

Retorno do responsável depois de testar: o Lite e o Equilibrado ficaram bons, mas de longe faltavam os elementos, e o jogador precisa enxergar árvores, biomas e monstros à distância porque isso é vantagem de jogo. A grama e as flores de longe ([`world-ground-cover.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-ground-cover.model.ts)) passam a ter o mesmo alcance e a mesma parte de flores do Ultra em todos os níveis (anel distante até 320 m, horizonte até 1,2 km); o Lite e o Equilibrado só põem menos tufos por m². A natureza de verdade ganhou um anel ([`worldNatureRadiusChunks`](../apps/web/src/app/features/world-sandbox/services/world-atmosphere.model.ts): Lite e celular 3, Equilibrado 4), e além dele seguem os cartazes do horizonte.

Medido na nuvem (Lite, 1366 × 768, 5 min): navegador ~2 GB (antes ~1,65 GB), 12,4 M triângulos, 49 mil objetos de cenário.
