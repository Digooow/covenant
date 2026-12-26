# 36 — Árvores procedurais: tronco em malha e folhas em cards

Decisão do responsável em 2026-12-22 ("caminho 1"): as árvores passam a ser geradas pelo código do jogo, com tronco e galhos em malha leve e as folhas em cards (planos com textura transparente de um raminho de folhas). É a forma usada pela maioria dos jogos para floresta bonita e leve, abre espaço para as estações reais (galho pelado no inverno, floração, folha caindo) e não depende do Tripo nem do Blender no PC.

Este documento descreve a **árvore de teste** (carvalho e ipê). As 8 árvores do Tripo continuam no sorteio até a procedural chegar no nível; a troca definitiva é uma decisão do responsável.

## 1. Como ver

| URL do mundo                         | O que mostra                                                                                                                                                              |
| :----------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/mundo/explorar?arvores=procedural` | Cada vaga do sorteio de árvores vira uma procedural de uma das 8 idades (§6), de broto de 0,5 m a gigante de ~100 m, carvalho e ipê. Folhagem pela estação real do lugar. |
| `...&folhagem=verao`                 | Copa cheia.                                                                                                                                                               |
| `...&folhagem=flor`                  | Ipê florido e quase sem folhas; carvalho pelado.                                                                                                                          |
| `...&folhagem=inverno`               | Todas peladas.                                                                                                                                                            |

Os cartazes do horizonte (além de ~550 m) e as colisões ainda são os da vaga antiga: não sabem a altura nova da árvore (§8).

## 2. Peças do código

Todas em `apps/web/src/app/features/world-sandbox/services/`:

| Arquivo                                                 | Papel                                                                                                                                                       |
| :------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `world-tree-procedural.data.json`                       | Espécies (altura, semente, raio do tronco, 4 níveis de galho com quantidade, ângulo, comprimento, curva e subida), detalhe por versão e regras.             |
| `world-tree-skeleton.model.ts`                          | Cresce o esqueleto: tronco, galhos e raminhos como linhas com raio, com sorteio por semente (a mesma árvore em todo aparelho) e copa medida como elipsoide. |
| `world-tree-mesh.model.ts`                              | Casca em tubos (textura sem esticar, base do tronco alargada) e cards nas pontas dos raminhos e no miolo da copa.                                           |
| `world-tree-geometry.util.ts`, `world-tree-vec.util.ts` | Malha crua, junção, ajuste de altura e vetores.                                                                                                             |
| `world-tree-age.model.ts`                               | As 8 idades: perfil de cada uma (galhos, raio, tamanho da folha) e a lista de 1200 vagas com o peso de cada idade.                                          |
| `world-tree-procedural.model.ts`                        | Modo de teste pela URL e folhagem por estação.                                                                                                              |
| `world-scenery-rooting.model.ts`                        | Planta a base das árvores no ponto mais baixo em volta do tronco (§7).                                                                                      |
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

## 6. Idades: de broto de 0,5 m a gigante de ~100 m

Pedido de 2026-12-23: as árvores tinham todas quase a mesma altura (7 a 10,5 m vezes 0,88 a 1,32). Agora cada árvore é de uma de 8 idades, cada uma com forma própria, não a mesma árvore esticada (`ageClasses` em `world-tree-procedural.data.json`):

| Idade       | Altura base | Peso | Formas | Como é                                                                                   |
| :---------- | ----------: | ---: | -----: | :--------------------------------------------------------------------------------------- |
| `broto`     |      0,55 m |   60 |      1 | haste com poucas folhas pequenas                                                         |
| `muda`      |       1,6 m |   90 |      1 | dois níveis de galho                                                                     |
| `jovem`     |         5 m |  200 |      2 | copa estreita, ainda sem raminhos finos                                                  |
| `adulta`    |        13 m |  330 |      3 | a árvore de teste completa                                                               |
| `alta`      |        19 m |  200 |      3 | copa mais alta                                                                           |
| `velha`     |        30 m |  100 |      2 | tronco 1,3× mais grosso, copa larga e cheia                                              |
| `emergente` |        50 m |   17 |      1 | tronco 1,45× mais comprido, copa acima do dossel                                         |
| `gigante`   |        80 m |    3 |      1 | tronco 1,65× mais grosso e 1,7× mais comprido, copa de dezenas de metros, folhas maiores |

A escala sorteada da vaga (0,88 a 1,32) ainda multiplica a altura, então vai de ~0,5 m a ~105 m. O peso é a chance de cada idade: de cada 1000 árvores, 3 são gigantes e 17 emergentes. Para isso o sorteio de árvores passou de 24 para 1200 vagas (`VARIANT_COUNT`), espalhadas por um passo primo para as idades não formarem faixas.

As idades grandes têm cards de folha maiores (até 4,4 m no gigante) e o mesmo número de cards, então custam pouco a mais: o gigante `ultra` tem ~17 mil triângulos, o carvalho adulto ~15 mil e o broto menos de mil. Montar as 28 formas nas 3 versões leva ~0,35 s. As folhas caindo e as folhas no chão crescem com o tamanho da copa (até 4× no gigante; o broto quase não solta folha).

**Quantas de cada e onde** (mata fechada, mata de gigantes, capoeira, mata de morro) é do gerador, no [doc de coerência §6.1](design-de-jogo/coerencia-bioma-relevo-clima.md). Hoje a idade sai só do sorteio da vaga, igual em todo bioma; quando o gerador escolher a mancha, ele passa a escolher a idade.

## 7. Base no chão, em encosta também

Raízes flutuando (print de 2026-12-23, árvores do Tripo): a base de cada árvore ficava na altura do chão **no centro do tronco**. Em encosta o chão do lado de baixo fica mais baixo e as raízes daquele lado ficavam no ar.

- `rootedHeight` (`world-scenery-rooting.model.ts`) mede o chão em 8 pontos num anel em volta do tronco (raio 2,2 m vezes a escala) e desce a árvore até o mais baixo, mais 5 cm, no máximo 1,6 m abaixo do centro. Vale para `tree`, `pine` e `deadTree`, ou seja, para as árvores do Tripo e para as procedurais, em toda distância em que a árvore é modelo 3D (o cartaz do horizonte é um plano, sem raiz). A conta de bioma e de chão continua pela altura do centro.
- No lado de cima a base fica enterrada; para o tronco procedural não terminar no ar, ele começa 1,6 raio abaixo do chão (`trunkSinkRadii`). Como o raio cresce com a árvore (o gigante tem ~3 a 4,5 m), o tronco segue enterrado do lado de baixo em encostas de até ~55°.

## 8. O que falta

1. Conferir no navegador (a nuvem não abre o site): forma, luz, vento e FPS, com `?arvores=procedural`.
2. Colisão e cartaz do horizonte pela idade: a colisão ainda é um cilindro fino igual para toda árvore, e o cartaz de longe ainda usa a altura da vaga antiga.
3. Idade pela mancha do gerador (mata de gigantes, capoeira, mata de morro), pelo [doc de coerência §6.1](design-de-jogo/coerencia-bioma-relevo-clima.md).
4. Neve nos galhos e folhas no chão que sigam a inclinação do terreno.
5. Mais espécies (pinheiro, araucária, bétula) e raridades.
6. Atlas do horizonte com as procedurais, quando elas substituírem as do Tripo.

## 9. Folhas de verdade nas árvores do Tripo (copa em cachos, 2026-12-26)

Pedido do Rodrigo: "algumas arvores estão peladas de folhas, outras as folhas parecem um tufo de algodão... a gente vai precisar de muitas folhas". A copa dos modelos do Tripo é uma bolha sólida (o ipê-amarelo vem quase só com galhos e discos redondos; jacarandá e flamboyant são bolhas lisas). [`world-leaf-shell.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-leaf-shell.view.ts) junta a cada template de árvore (todas as versões: `-ultra`, `-lite` e `-far`) uma malha de cachos de folhas e flores:

- **Onde nascem:** [`world-leaf-shell.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-leaf-shell.model.ts) sorteia pontos na superfície da copa (triângulos acima de `crownFrom` e fora do tronco, pesados pela área, semente fixa por arquivo e versão). Cada cacho é um card com os 4 vértices no mesmo ponto: o shader abre o card virado para a câmera, com giro sorteado. A luz usa a normal da bolha misturada com o raio a partir do meio da copa (copa redonda, sem facetas).
- **Cor e forma:** o `uv2` do cacho aponta para a textura do próprio modelo; o shader (variante `SHELL` do `covenantFoliage`) lê a cor ali no vertex shader, descarta o cacho que cai em cor de casca (tronco e galhos) e escolhe a forma pela cor: verde vira folha (folha larga, de carvalho, miúda composta ou agulha) e as outras cores viram flor (cinco pétalas, trombeta, cacho pendente ou flor de flamboyant), conforme a espécie.
- **Chão:** cada árvore solta flores e folhas da própria copa no chão, deitadas, até 2,2 m do tronco (dentro do alcance das raízes de `world-scenery-rooting`, então numa encosta o tapete só entra na terra do lado de cima, sem ficar no ar).
- **Atlas:** `tex_env_folhagem_atlas.webp` (2048², 4×4 cachos de 512, sem cor: R = sombreado, G = sorteio por peça, B = folha/raminho, A = recorte), desenhado por [`scripts/arvores/gerar_atlas_folhagem.py`](../scripts/arvores/gerar_atlas_folhagem.py), sem foto nem banco de imagens.
- **Dados:** [`world-leaf-shell.data.json`](../apps/web/src/app/features/world-sandbox/services/world-leaf-shell.data.json) diz, por modelo, a forma da folha e da flor, quantos cachos, o tamanho do card, onde começa a copa, quanto o card segue a superfície e quantos caem no chão; `tiers` reduz a quantidade e aumenta o card nas versões de longe (`-lite` 55 %, `-far` 26 %). Árvore ou planta nova com copa sólida ganha folhas com uma linha nesse arquivo.
- **Custo:** ~2 mil cachos (4 mil triângulos) no `-ultra` de 80 mil, ~1.200 no `-lite` de 15 mil e ~500 no `-far` de 700; a sombra não muda (o card fechado não projeta). Os arbustos do Tripo já têm folhas recortadas na malha e ficaram de fora.
