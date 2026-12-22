# 36 — Árvores procedurais: tronco em malha e folhas em cards

Decisão do responsável em 2026-12-22 ("caminho 1"): as árvores passam a ser geradas pelo código do jogo, com tronco e galhos em malha leve e as folhas em cards (planos com textura transparente de um raminho de folhas). É a forma usada pela maioria dos jogos para floresta bonita e leve, abre espaço para as estações reais (galho pelado no inverno, floração, folha caindo) e não depende do Tripo nem do Blender no PC.

Este documento descreve a **árvore de teste** (carvalho e ipê). As 8 árvores do Tripo continuam no sorteio até a procedural chegar no nível; a troca definitiva é uma decisão do responsável.

## 1. Como ver

| URL do mundo                         | O que mostra                                                                                                                                                                     |
| :----------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/mundo/explorar?arvores=procedural` | Cada vaga do sorteio de árvores vira uma procedural com a mesma altura da vaga (carvalho e ipê alternados, cada vaga com variação própria). Folhagem pela estação real do lugar. |
| `...&folhagem=verao`                 | Copa cheia.                                                                                                                                                                      |
| `...&folhagem=flor`                  | Ipê florido e quase sem folhas; carvalho pelado.                                                                                                                                 |
| `...&folhagem=inverno`               | Todas peladas.                                                                                                                                                                   |

Os cartazes do horizonte e as colisões continuam os da vaga, porque a altura e o lugar de cada árvore não mudam.

## 2. Peças do código

Todas em `apps/web/src/app/features/world-sandbox/services/`:

| Arquivo                                                 | Papel                                                                                                                                                       |
| :------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `world-tree-procedural.data.json`                       | Espécies (altura, semente, raio do tronco, 4 níveis de galho com quantidade, ângulo, comprimento, curva e subida), detalhe por versão e regras.             |
| `world-tree-skeleton.model.ts`                          | Cresce o esqueleto: tronco, galhos e raminhos como linhas com raio, com sorteio por semente (a mesma árvore em todo aparelho) e copa medida como elipsoide. |
| `world-tree-mesh.model.ts`                              | Casca em tubos (textura sem esticar, base do tronco alargada) e cards nas pontas dos raminhos e no miolo da copa.                                           |
| `world-tree-geometry.util.ts`, `world-tree-vec.util.ts` | Malha crua, junção, ajuste de altura e vetores.                                                                                                             |
| `world-tree-procedural.model.ts`                        | Modo de teste pela URL, espécie por vaga e folhagem por estação.                                                                                            |
| `world-tree-procedural.view.ts`                         | Monta o template escondido (casca + cards) no lugar do `.glb` e liga a folhagem à estação.                                                                  |

O template entra em `loadNatureKit` como qualquer árvore do kit, então o lote de instâncias, a curvatura do planeta, o recorte da visão do herói e o detalhe máximo (`WORLD_FULL_DETAIL`) valem igual.

## 3. Shader (variante `CARDS` do `covenantFoliage`)

A cor de cada vértice leva dados: **r** = sorteio do card, **g** = tipo (0 casca, 0,25 folhas no chão, 0,3 flores no chão, 0,5 folha, 0,75 folha caindo, 0,8 flor caindo, 1 flor), **b** = quanto o ponto balança. `seasonCards` (vec4) diz que fração aparece de folhas, flores, folhas caindo e folhas no chão; `cardMotion` (vec3) é o balanço do topo, a velocidade da queda e quanto o vento leva a folha.

- **Luz de volume:** a normal de cada card mistura a do próprio card com a da elipsoide da copa (72%), puxada um pouco para cima, então a copa clareia e escurece como um volume, não como planos soltos; a normal não vira na face de trás. A parte de baixo da copa recebe mais luz do céu e a luz que atravessa a folha, para não ficar quase preta.
- **Luz atravessando a folha:** contra o sol, as folhas e flores ganham um brilho amarelado.
- **Vento:** a árvore balança devagar (até 9 cm no topo) e as folhas tremem, mesmo com o vento geral das copas desligado.
- **Estação:** cada card some ou aparece inteiro pelo seu sorteio. O carvalho amarela, fica laranja e vermelho, solta as folhas e forra o chão no outono e fica pelado no inverno; o ipê fica sem folhas e cheio de flores no fim do inverno, soltando flores que cobrem o chão de amarelo. As árvores procedurais não recebem o tom de estação do céu (o shader faz a própria cor de outono).
- **Folhas caindo:** cada árvore tem 48 folhas (no ipê, metade flores) que soltam das pontas dos raminhos, caem até o chão a ~1,1 m/s girando, o vento leva até ~2,5 m e o ciclo recomeça; nascem e chegam ao chão encolhidas, sem pular. A quantidade segue a estação (quase nenhuma no verão, todas no outono).
- **Folhas no chão:** 16 manchas deitadas a ~5 cm do chão debaixo da copa, mais juntas perto do tronco. Em terreno inclinado a mancha fica reta (pode afundar de um lado e levantar do outro); a grama ainda nasce por cima, e cobrir a grama debaixo das árvores é trabalho do sistema da grama.
- **Longe sem afinar:** no WebGL2 o alfa da folha é reforçado conforme o mipmap, para a copa não ficar rala de longe.

Nada some, aparece ou pontilha pela distância.

## 4. Versões por distância

As versões usam o **mesmo esqueleto** e os **mesmos lugares de folha**: a mais leve só desenha menos galhos finos e menos cards, maiores, no mesmo lugar. A silhueta não muda na troca.

| Versão     | Galhos desenhados       | Cards              | Triângulos (ipê / carvalho de teste) |
| :--------- | :---------------------- | :----------------- | :----------------------------------- |
| `ultra`    | todos                   | 100%               | ~9,8 mil / ~13,6 mil                 |
| `balanced` | até o nível 2           | 70%, ~1,2× maiores | ~4,0 mil / ~5,0 mil                  |
| `lite`     | até o nível 2           | 45%, ~1,5× maiores | ~2,4 mil / ~3,1 mil                  |
| `far`      | tronco e galhos grossos | 18%, ~2,4× maiores | ~0,9 mil / ~0,9 mil                  |

Com o detalhe máximo ligado, toda árvore usa a `ultra`.

## 5. Texturas

Geradas por `scripts/arvores/gerar_texturas_arvore_procedural.py` (Python com Pillow e NumPy), sem foto nem banco de imagens, então a licença é do projeto. Os bancos CC0 (ambientCG, Poly Haven) não estavam acessíveis da nuvem.

- `textures/env/tex_env_arvore-folhas_atlas.webp`: 2048², 4×4 células de 512. Linha 0: raminhos abertos de carvalho e de ipê (dois de cada, com folhas soltas, espaço entre elas e vários tons: verde novo, escuro e azulado). Linha 1: cachos de ipê-amarelo e de ipê-rosa (flores de lado e de frente). Linha 2: folha solta de carvalho verde e de outono, folíolo de ipê e flor de ipê caída. Linha 3: folhas no chão (carvalho no outono e no verão, ipê com flores e ipê). O pé de cada raminho fica no meio da borda de baixo da célula; a cor é espalhada no fundo transparente para não haver franja escura.
- `textures/env/tex_env_arvore-casca_{carvalho,ipe}.webp`: 512², repetem nos dois eixos.

Para refazer: `python3 -I scripts/arvores/gerar_texturas_arvore_procedural.py`.

## 6. O que falta

1. Conferir no navegador (a nuvem não abre o site): forma, luz, vento e FPS, com `?arvores=procedural`.
2. Escala real: as alturas seguem as vagas de hoje (até 10,5 m vezes 0,88 a 1,32). Subir para 10 a 30 m é o passo do [escala-real-da-natureza.md](design-de-jogo/escala-real-da-natureza.md), junto com densidade e colisões.
3. Neve nos galhos e folhas no chão que sigam a inclinação do terreno.
4. Mais espécies (pinheiro, araucária, bétula) e raridades.
5. Atlas do horizonte com as procedurais, quando elas substituírem as do Tripo.
