# 33 — Níveis de detalhe por distância (LOD)

> **Pedido do responsável (2026-12-20):** "Zoom perto, melhor qualidade e mais detalhes, zoom distante, visão ampla e distante e menos detalhes em vegetação, árvores, monstros, players, equipamentos etc, focando mais na quantidade dos objetos na cena do que na qualidade de cada um."
> **Complementa:** [doc 29](29-plano-desempenho-do-mundo-3d.md) (desempenho e tiers de hardware), [doc 30](30-guia-de-estilo-do-mundo.md) (estilo e pipeline do Tripo) e [escala real da natureza](design-de-jogo/escala-real-da-natureza.md).
> **Fora deste doc:** a grama rasteira e os tufos (tarefa própria da grama, que já troca tamanho e densidade pela distância).

---

## 1. Resumo para leigos

- **Sim, a mesma árvore pode ser bonita de perto e leve de longe.** O jogo guarda várias versões do mesmo modelo, com mais ou menos triângulos, e escolhe a versão pela distância até a câmera. De longe ninguém vê a diferença entre 14 mil e 600 triângulos, mas a placa de vídeo sente: com a versão leve cabem dezenas de vezes mais árvores na tela.
- **A regra vale para tudo:** árvores, pedras, arbustos, monstros, outros jogadores e equipamentos. Perto = versão completa; meio = versão média; longe = versão leve; horizonte = só um "cartaz" (imagem da árvore num plano), quando chegar essa fase.
- **O que já está no jogo (2026-12-20):** as árvores usam três versões pela distância (§4). As próximas fases (§6) dependem de arquivos novos feitos no Blender, na máquina local.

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

Cada tipo de objeto tem até quatro níveis. A distância conta em anéis de pedaços a partir do pedaço do herói (anel 0), que é onde a câmera está.

| Nível     | Onde                                   | O que muda                                                      |
| :-------- | :------------------------------------- | :-------------------------------------------------------------- |
| Perto     | Anel 0 (o pedaço do herói)             | Melhor modelo e textura que o aparelho aguenta; sombra; colisão |
| Meio      | Anéis 1 a 2 (conforme o tier)          | Modelo do tier do aparelho; sombra só até o anel 1              |
| Longe     | Do fim do meio até o raio da natureza  | Modelo leve, sem sombra, sem grama e plantas miúdas             |
| Horizonte | Além do raio, sobre o terreno distante | Cartaz (impostor): 2 a 4 triângulos por árvore, em lote         |

Princípios:

1. **Desenho em lote sempre.** Cada nível de cada modelo vira uma malha com _thin instances_ por região ([`world-scenery-batcher.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-scenery-batcher.view.ts)); trocar de nível é mudar a região do pedaço, não criar objetos.
2. **Longe ganha quantidade, não qualidade.** O que o nível longe economiza vira raio maior ou mais árvores, nunca um modelo melhor.
3. **Troca sem salto.** Os níveis vêm do mesmo original do Tripo, então a silhueta é a mesma; a neblina e o dissolve da natureza ([`world-nature-reveal.plugin.ts`](../apps/web/src/app/features/world-sandbox/services/world-nature-reveal.plugin.ts)) escondem a borda.
4. **Arquivos por nível, feitos fora do jogo.** Reduzir malhas no navegador custa tempo de carregamento e estraga a textura pintada; os níveis saem do Blender (`scripts/blender/`), como as árvores de hoje.

## 4. Árvores (feito em 2026-12-20)

Arquivo de árvore por nível e por tier ([`world-scenery-detail.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-scenery-detail.model.ts)):

| Tier do aparelho | Perto (anel 0) | Meio                 | Longe   |
| :--------------- | :------------- | :------------------- | :------ |
| `lite`           | `-lite`        | `-lite` (anéis 1–2)  | `-lite` |
| `balanced`       | `-ultra`       | `-balanced` (anel 1) | `-lite` |
| `ultra`          | `-ultra`       | `-ultra` (anéis 1–2) | `-lite` |

- O kit de natureza carrega um conjunto de modelos por nível ([`world-nature-kit.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-nature-kit.view.ts)): o do tier é o meio, `close` é o perto e `lod` é o longe. Pedras e plantas CC0 têm um arquivo só e repetem o mesmo modelo nos três.
- O agrupador recebe o pedaço do herói a cada quadro (`setFocus`) e move cada pedaço para a região do seu nível. Ao trocar, a região nova é montada antes de a velha ser esvaziada, para a árvore não sumir por um quadro.
- Conta aproximada (cerca de 12 árvores por pedaço): no `balanced`, o anel 0 passa de 78 mil para 170 mil triângulos; o resto fica como antes. No `ultra`, o total cai de ~7,2 milhões para ~5,8 milhões, porque os anéis 3 e 4 trocam `-balanced` por `-lite`.
- Custo de download: o `balanced` passa a baixar também as versões `-ultra` (cerca de 5 MB a mais); o `ultra` troca as `-balanced` pelas `-lite` (cerca de 3 MB a menos).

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

1. **Árvore de fundo com 600 triângulos (escolhida em 2026-12-20).** O código já aceita o tier `far` (`TreeFileTier` em [`world-scenery-detail.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-scenery-detail.model.ts)), e o script [`rebuild-tripo-trees.mjs`](../scripts/blender/rebuild-tripo-trees.mjs) gera só esse nível com `--tier=far` (600 triângulos, textura 256), sem refazer os outros arquivos. Falta a máquina local, que tem o Blender e os originais em `art-source/tripo-arvores/v1/`: gerar os 14 arquivos `-far.glb`, registrá-los no `asset-manifest.json` e trocar `"longe": "lite"` por `"longe": "far"` nos três tiers de [`world-scenery-detail.data.json`](../apps/web/src/app/features/world-sandbox/services/world-scenery-detail.data.json). Com isso o longe fica ~4 vezes mais leve e o raio de natureza pode crescer.
2. **Cartazes no horizonte.** Árvores além do raio, em cima do terreno distante, desenhadas como cartazes (imagem da árvore assada de vários ângulos). Precisa assar as imagens (Blender, local) e gerar posições de árvores para os blocos distantes, onde o terreno é mais grosso; a altura da árvore tem de seguir esse terreno e isso só se confere vendo na tela.
3. **Jogadores pela distância.** Outros jogadores trocam para o kit `studio` quando chegam perto do herói e voltam ao `world` quando se afastam, com folga para não ficar trocando na borda.
4. **Nível por árvore em vez de por pedaço.** Hoje o nível muda quando o herói troca de pedaço. Uma etapa futura separa as árvores de cada região pela distância real até a câmera.

## 7. O que conferir na máquina local

- Andar pela floresta no `balanced` e no `ultra` olhando as árvores perto do herói: devem estar mais nítidas que antes no `balanced`.
- Cruzar a borda de um pedaço e ver se alguma árvore pisca ou some por um instante.
- Comparar FPS antes e depois no laboratório de desempenho (`scripts/perf-world-lab.mjs`) nos dois tiers.
