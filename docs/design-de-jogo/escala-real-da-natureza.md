# Escala Real da Natureza

> Status: Aprovado (alturas das árvores no código em 2026-12-26; densidade pendente, `MEL-44`) · Atualizado: 2026-12-26 · Camada: Mundo · Prioridade: Alta
>
> **Atualização (2026-12-26):** pedido do responsável ("arvore de 1.5 metro... pode fazer algumas assim parecendo arvores novas mas faça grandes também"). As árvores do Tripo agora são escaladas para a altura adulta da espécie (`heightM` em `world-nature-kit.data.json`: carvalho-ancião 22 m, ipê-amarelo 16 m, jacarandá 14 a 15 m, flamboyant 11,5 a 12 m, glicínia 10 m, cerejeira 9 m, pinheiro 22 m) e a escala por instância vai de 0,6 a 1,3 (pinheiro 0,7 a 1,3): **~5 a 29 m**, com as menores fazendo o papel de jovens. Mudas do Tripo (`floresta-muda`, `youngTrees`, 2,6 m × 0,6 a 1,3 = **1,6 a 3,4 m**) entram no sorteio das árvores (3 de 24 vagas; o carvalho-ancião passa de 9 para 6 vagas para a lista dividir as 1.200 variações por igual) e não ganham cartaz de longe. A samambaia-açu passa de 2,2 m para 4 m (3,6 a 5,8 m) e a árvore seca de 4,4 m para 8 m. Colisão e câmera usam a pegada medida no modelo (`footprintLookupFor`), então o tronco acompanha a altura. Os cartazes de longe (`world-horizon-forest.data.json`) usam as mesmas alturas, com as faixas de escala reduzidas para o tamanho absoluto ficar perto do anterior. A densidade da floresta (§8) ainda não mudou.

## Resumo

As árvores do mundo parecem de brinquedo. Este documento mede a escala que o código usa hoje, compara com a natureza e propõe alturas, proporções, densidades e colisões realistas para cada porte de planta, sem estourar o orçamento de desempenho do [doc 29](../29-plano-desempenho-do-mundo-3d.md). Vale para todos os biomas de [biomas-e-ecologia.md](biomas-e-ecologia.md) e é a entrada de escala do [gerador procedural](gerador-procedural-do-mundo.md).

## Visão Geral

O jogador anda entre troncos grossos que sobem muito acima da câmera. Na mata fechada ele vê troncos, sub-bosque e a luz filtrada lá em cima; a copa só aparece inteira de longe, nas bordas da mata e nas clareiras. Uma árvore gigante rara se destaca acima do dossel e serve de marco no horizonte.

## Fantasia do Jogador

"Sou pequeno perto da floresta. As árvores velhas são enormes e eu sinto que entrei num lugar antigo."

## Regras Detalhadas

### 1. O que o código faz hoje (medido em 2026-12-19)

| Item | Valor no código | Onde |
| :--- | :--- | :--- |
| Herói (modelo e cápsula) | 1,81 m no `.glb`; cápsula de 1,75 m | `models/heroi/*.glb`, `CHIBI_MOVEMENT.HEIGHT_M` em `chibi-locomotion.model.ts` |
| Câmera | órbita de 9 m (2 a 30 m), alvo a 1,1 m dos pés, FOV 45° | `WORLD_FOLLOW_CAMERA` em `chibi-follow-camera.ts` |
| Árvores do Tripo (14 espécies) | modelo normalizado para 1 m e escalado por `heightM` de 6,4 a 10,4 m, vezes a escala por instância de 0,88 a 1,32: **5,6 a 13,7 m** | `world-nature-kit.catalog.ts`, `SCALE_RANGES` em `world-scenery.model.ts` |
| Árvore reserva (formas simples, usada quando o kit não carrega) | tronco 1,4 m + copa 2,4 m, vezes 0,88 a 1,32: **3,3 a 5 m** | `TREE_SHAPE` em `world-scenery.view.ts` |
| Árvore morta (CC0) | 4,4 m vezes 0,7 a 1,1: **3,1 a 4,8 m** | `deadTree` no catálogo |
| Arbusto | 1 m vezes 0,85 a 1,45 | `bush` no catálogo |
| Colisão de árvore | cilindro fixo de 0,28 m de raio e 2,2 m de altura, igual para toda árvore | `SCENERY_COLLIDER_SIZES` em `world-scenery-colliders.ts` |
| Densidade na floresta | 2 sorteios por hexágono de ~16 m², 78% de chance de árvore cada, em 90% da área: **~860 árvores por hectare** | `BIOME_ECOLOGY.floresta` em `world-biome-catalog.model.ts` |
| Some na distância | árvores de 120 a 185 m; neblina de 750 a 1.200 m | `TREE_FADE_*` em `world-chunk-streamer.ts`, `WORLD_SKY_RULES` |
| Maior classe de tamanho do ATLAS | Colossal, até 7,75 m | `scripts/blender/atlas-palette.json` |

### 2. Por que parecem de brinquedo

Três causas somadas:

1. **Altura baixa demais.** Um carvalho adulto chega a 30 a 40 m e um pinheiro-silvestre a 20 a 30 m ([Conservation Handbooks](https://www.conservationhandbooks.com/native-tree-heights/)); a faia chega a 30 m ([RHS](https://www.rhs.org.uk/plants/7127/i-fagus-sylvatica-i/details)); a araucária chega a 35 m, com registro de 64 m ([Embrapa](https://www.infoteca.cnptia.embrapa.br/infoteca/bitstream/doc/312669/1/PinheiroParana2006.pdf)). No jogo o carvalho tem 8,4 m.
2. **Proporção de árvore velha em tamanho de muda.** Medi o perfil dos 14 modelos do Tripo: a copa tem raio de 0,35 a 0,46 da altura e começa entre 25% e 55% da altura; o tronco do carvalho tem raio perto de 0,09 da altura na base. É a forma de uma árvore adulta de 25 a 30 m, encolhida para 8 m. O olho lê "tronco grosso + copa larga + pequena" como miniatura.
3. **Floresta densa demais para árvores grandes.** Florestas velhas da Europa têm mediana de 341 árvores por hectare, com a maioria entre 200 e 600 ([Burrascano et al. 2013](https://uvm.edu/giee/pubpdfs/Burrascano_2013_Forest_Ecology_and_Management.pdf)). O jogo tem ~860 árvores de dossel por hectare. Só cabe tanta árvore porque elas são pequenas.

Se o modelo reserva aparecer (kit lento ou com erro), as árvores ficam com 3 a 5 m, exatamente o que o responsável descreveu. A versão local deve conferir qual dos dois aparece no PC dele (ver "Para a versão local" no PR).

### 3. Regra geral de escala

- **1 unidade = 1 m**, pivô na base (já é a regra do [doc 30 §6](../30-guia-de-estilo-do-mundo.md)).
- **A altura vem da espécie e da idade**, não de um número fixo por modelo. Cada árvore nasce com um estágio (muda, jovem, adulta, velha) e a altura sai da faixa da espécie para aquele estágio.
- **O modelo do Tripo representa a árvore adulta ou velha.** Ele passa a ser escalado para a altura real (2,5 a 3,5 vezes o valor de hoje). Mudas e jovens usam modelos próprios mais finos (`jovem-fino`, `muda`) e, mais tarde, peças modulares (doc 30 §1).
- **Estilo pintado não muda a escala.** A forma continua estilizada (copas em tufos); só o tamanho e a proporção ficam reais.

### 4. Alturas propostas por porte

| Porte (camada) | Altura real de referência | Proposta no jogo | Exemplos no jogo |
| :--- | :--- | :--- | :--- |
| Musgo, líquen, plântulas | até ~0,15 m ([estratificação](https://en.wikipedia.org/wiki/Stratification_(vegetation))) | 0,02 a 0,15 m (textura, decal ou tufo raso) | musgo, líquen, plântula |
| Herbáceas e gramíneas | até ~1,5 m ([estratificação](https://en.wikipedia.org/wiki/Stratification_(vegetation))) | grama 0,1 a 0,6 m; capim alto 1 a 2,5 m; samambaia 0,3 a 1,5 m | grama, flores, samambaia, junco, taboa |
| Arbustos | ~1,5 a 5 m ([estratificação](https://en.wikipedia.org/wiki/Stratification_(vegetation))) | 0,5 a 4 m | aveleira, espinheiro, arbusto de frutinhas |
| Sub-bosque (árvores jovens e de sombra) | a partir de ~5 m | 4 a 14 m | bétula jovem, `jovem-fino`, cerejeira |
| Dossel | até ~45 m na camada de árvores ([estratificação](https://en.wikipedia.org/wiki/Stratification_(vegetation))) | 16 a 30 m | carvalho, faia, bordo, pinheiro, ipê |
| Emergentes | acima do dossel | 32 a 45 m, raras | gigante, araucária velha |
| Árvore ancestral (marco único) | fantasia | 60 a 90 m, uma por região | ver catálogo §6 |

### 5. Alturas propostas por espécie do jogo

Altura no estágio adulto. "Velha" pode passar do teto em até 15%. Referências marcadas com fonte; as demais são faixas de jogo calibradas pelo porte da espécie e devem ser revisadas se o responsável trocar a espécie.

| Espécie no jogo (modelo) | Hoje | Proposta adulta | Referência |
| :--- | ---: | :--- | :--- |
| `carvalho` | 8,4 m | 20 a 30 m | 30 a 40 m ([Conservation Handbooks](https://www.conservationhandbooks.com/native-tree-heights/)) |
| `raizes` (carvalho velho de raízes expostas) | 8,6 m | 22 a 32 m | idem |
| `bordo-misto` (bordo/faia) | 7,8 m | 18 a 28 m | faia 30 m ([RHS](https://www.rhs.org.uk/plants/7127/i-fagus-sylvatica-i/details)) |
| `betula` | 9 m | 10 a 18 m | 5 a 15 m ([Conservation Handbooks](https://www.conservationhandbooks.com/native-tree-heights/)) |
| `pinheiro` | 10,2 m | 18 a 30 m | 20 a 30 m ([Conservation Handbooks](https://www.conservationhandbooks.com/native-tree-heights/)) |
| `salgueiro` | 8,4 m | 8 a 15 m, perto da água | 2 a 10 m nos salgueiros de porte baixo ([Conservation Handbooks](https://www.conservationhandbooks.com/native-tree-heights/)) |
| `ipe-amarelo`, `ipe-roxo` | 7,6 a 7,8 m | 12 a 22 m | faixa de jogo |
| `cerejeira` | 6,8 m | 6 a 12 m | faixa de jogo |
| `acacia` (savana) | 8 m | 6 a 14 m | cerradão 8 a 15 m ([Embrapa, Cerrado](https://www.alice.cnptia.embrapa.br/alice/bitstream/doc/186922/1/CERRADO-Ecologia-e-flora-VOL-1-152-213.pdf)) |
| `retorcido` (cerrado, pântano) | 7,2 m | 3 a 8 m | cerrado típico 3 a 6 m ([Embrapa, Cerrado](https://www.alice.cnptia.embrapa.br/alice/bitstream/doc/186922/1/CERRADO-Ecologia-e-flora-VOL-1-152-213.pdf)) |
| `jovem-fino` | 6,4 m | 4 a 10 m (jovem de qualquer espécie) | sub-bosque |
| `muda` | fora do catálogo | 0,5 a 3 m | regeneração em clareira |
| `gigante` | 10,4 m | 32 a 45 m, emergente raro | araucária até 35 m, registro de 64 m ([Embrapa](https://www.infoteca.cnptia.embrapa.br/infoteca/bitstream/doc/312669/1/PinheiroParana2006.pdf)) |
| Araucária (nova, fase 2) | não existe | 20 a 35 m, emergente | idem |
| Árvore morta em pé (`deadTree`) | 3,1 a 4,8 m | 6 a 20 m (resto de uma árvore do bioma) | faixa de jogo |

### 6. Proporção (quando o modelo é refeito ou montado por peças)

| Medida | Árvore de mata fechada | Árvore isolada (campo, bosque) | Hoje nos modelos |
| :--- | :--- | :--- | :--- |
| Começo da copa (fuste livre) | 40% a 60% da altura | 15% a 35% | 25% a 55% |
| Diâmetro da copa | 0,3 a 0,5 da altura | 0,6 a 1 da altura | 0,7 a 0,9 |
| Fração viva da copa | ~35% a 50% ([LibreTexts, copa viva](https://bio.libretexts.org/Bookshelves/Botany/Forest_Measurements_-_An_Applied_Approach_(DeYoung)/05%3A_Stand_Characteristics/05.3%3A_Live_Crown_Ratio)) | acima de 60% | 45% a 75% |

Os modelos atuais têm forma de árvore isolada. Para a mata fechada, o gerador deve preferir as espécies de copa mais alta (`betula`, `acacia`, `salgueiro`, `jovem-fino`) e, no lote modular futuro, montar troncos longos com copas estreitas. Isso entra como pedido do lote de modelos, no fim (decisão do responsável de 2026-12-19: modelos só depois da idealização).

### 7. Colisão e câmera

- **Colisão pelo tronco real:** cilindro com raio = metade do diâmetro do tronco a 1,3 m de altura (DAP) e altura de 3 m (o herói não precisa colidir com a copa). O DAP sai da altura pela fórmula abaixo. Camadas, vegetação macia e conferência no servidor estão em [colisao-e-fisica.md](colisao-e-fisica.md).
- **Câmera entre troncos:** o raio de 9 m continua; a câmera já abre a folhagem entre ela e o herói (doc 30 §8.5). Com árvores altas, a abertura precisa valer também para troncos (encurtar a órbita quando um tronco fica entre a câmera e o herói).
- **Olhar para cima:** o limite de inclinação da câmera deve permitir ver a copa de perto (a definir com a frente de câmera).

### 8. Densidade e desempenho

Árvores maiores pedem **menos** árvores. A troca deixa a cena mais leve em número de instâncias e mais pesada em área de tela coberta por folhagem (sobreposição de transparência) e em sombra.

| Medida | Hoje | Proposta |
| :--- | :--- | :--- |
| Árvores de dossel por hectare (mata fechada) | ~860 | 150 a 350 (+ 1 a 5 emergentes) |
| Sub-bosque por hectare | não separado | 200 a 600 árvores jovens finas |
| Alcance do LOD de perto | 60 / 40 / 25 m | igual |
| Alcance das árvores na tela | fade 120 a 185 m | 250 a 400 m com impostor (cartão), até a neblina |
| Impostor | previsto no doc 30 §4.1, não feito | obrigatório para árvores acima de 16 m antes de subir a escala |
| Sombras | árvores projetam sombra | só dentro de ~60 m; além disso, sombra pintada no chão (mancha escura sob a copa) |

Metas de triângulos e memória continuam as do [doc 30 §4](../30-guia-de-estilo-do-mundo.md) e do [doc 29](../29-plano-desempenho-do-mundo-3d.md). A subida de escala só entra com antes e depois no `PerfHUD` nos perfis P1 a P4 e M1.

### 9. Copa, espaçamento e espécies (feito em 2026-12-26)

Pedidos do responsável: "as árvores crescem e as folhas vão se expandindo até chegar nas folhas da árvore ao lado... não permita as árvores ficarem umas dentro da outra" e, depois do teste, "identifique cada tipo de árvore e a cada bioma que elas aparecem... raridade... tamanho e densidade... para não ter uma arvorezinha de 2 metros no lado de uma de 50".

**Catálogo de espécies** ([`world-tree-species.data.json`](../../apps/web/src/app/features/world-sandbox/services/world-tree-species.data.json), lido por [`world-tree-species.model.ts`](../../apps/web/src/app/features/world-sandbox/services/world-tree-species.model.ts)):

| Espécie | Modelo | Clima | Porte | Altura | Raridade | Densidade | Biomas (peso) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Pinheiro | pinheiro | frio | grande | 18–27 m | comum | fechada | floresta 0,5 · bosque 0,15 |
| Ipê-amarelo | ipe-amarelo-b | tropical | grande | 15–20 m | comum | aberta | floresta 0,6 · bosque 0,6 · campo 0,3 |
| Jacarandá | jacaranda-a | tropical | média | 12–16 m | comum | aberta | floresta 0,35 · bosque 0,7 · campo 0,5 |
| Jacarandá-mimoso | jacaranda-c | tropical | média | 11–15 m | incomum | aberta | floresta 0,3 · bosque 0,6 · campo 0,5 |
| Flamboyant | flamboyant | tropical | média | 10–13 m | comum | solitária | campo 1 · bosque 0,3 |
| Flamboyant-de-copa-aberta | flamboyant-b | tropical | média | 9–12 m | incomum | solitária | campo 0,8 · bosque 0,2 |
| Cerejeira | cerejeira-florida | temperado | pequena | 6–9 m | incomum | aberta | bosque 0,5 · campo 0,4 |
| Glicínia | glicinia | temperado | pequena | 7–10 m | incomum | aberta | bosque 0,45 · campo 0,35 |
| Carvalho-ancião | carvalho-anciao | temperado | grande | 20–28 m | raro | aberta | floresta 1 · bosque 0,6 |

Portes: pequena 4–9 m, média 9–15 m, grande 15–25 m, gigante 25–60 m (nenhuma espécie gigante com modelo ainda). Peso da raridade: comum 1, incomum 0,45, raro 0,12, épico 0,03, lendário 0,006. Densidade multiplica o espaço em volta: fechada 0,9, aberta 1,15, solitária 1,35.

- **Grupos de espécies:** a floresta é feita de manchas de ~120 m (Voronoi com centro sorteado, repete após a volta do mundo). Cada mancha tem uma dominante comum ou incomum (pelo peso do bioma × raridade), uma companheira do **mesmo clima** e porte vizinho, e às vezes uma rara. 80% das árvores são da dominante, 17% da companheira, 3% a rara. A idade da mancha decide quanto da faixa de altura as árvores dela já cresceram (variação de ±12%): árvores vizinhas têm altura parecida. As mudas de 2,6 m saíram da floresta.
- **Copa de cada árvore:** largura medida da caixa de cada modelo do Tripo (4º número de cada árvore em `world-nature-kit.data.json`) × `leafShare` (0,75: a caixa vai até a ponta do galho mais comprido) × escala.
- **Quem fica:** a árvore some se outra, de mais sorte, estiver a menos de `spacing` (0,75) × (espaço das duas). O espaço é a copa ou 40% da altura (`minRoomShare`), vezes a densidade da espécie. Duas rodadas: na segunda, quem sumiu por uma árvore que também sumiu volta se couber.
- **Copa final:** cada par de vizinhas divide a distância na proporção da copa de cada uma, e a **árvore inteira** cresce até 15% ou fica menor até a copa encostar na vizinha, sem cruzar. Só a escala toda muda: a primeira versão espremia só a largura (até 45%) e as árvores ficavam achatadas.
- **Divisa entre pedaços:** cada pedaço lê uma candidata por hexágono da borda até onde a copa alcança (`CANOPY_REACH_M`), com cache por hexágono; dois pedaços vizinhos chegam à mesma floresta.
- **Longe:** os cartazes da floresta distante usam a mesma mancha, espécie e altura (`TREE_SAMPLE_SHARE` 0,15 para a densidade bater) e a mesma luz das copas de perto (ambiente + sol pelo `sunDirection`, mesmo `skyTint`), para a cor não mudar na distância.
- **Medido (25 pedaços em volta de x 3775, z 9268 e de x −9238, z 20383):** de ~830 para ~45 árvores de copa por hectare, altura mediana 15–16 m (de 11 a 31 m), copas cobrindo ~64% do chão pela caixa do modelo. Depois que a região carrega, gerar um pedaço custa o mesmo que antes; a primeira carga de uma região lê a borda e demora mais.
- **Árvores procedurais (modo de teste):** um galho principal a mais por árvore, que nasce mais baixo no tronco e mais aberto (ipê 5 → 6, carvalho 7 → 8), dentro do orçamento de triângulos.

Para mais árvores, baixar `spacing` (as vizinhas ficam com altura mais diferente); para copas mais soltas, subir. Uma espécie nova entra só pelo JSON quando o modelo dela existir no kit.

## Fórmulas

| Variável | Significado | Unidade | Faixa |
| :--- | :--- | :--- | :--- |
| `Hmin`, `Hmax` | faixa adulta da espécie (§5) | m | 3 a 45 |
| `e` | estágio: muda 0,08; jovem 0,35; adulta 1; velha 1,12 | razão | 0,08 a 1,12 |
| `u` | número sorteado da posição (determinístico) | razão | 0 a 1 |
| `H` | altura final | m | — |
| `k_dap` | razão DAP/altura da espécie (carvalho 0,045; pinheiro 0,03; bétula 0,025) | razão | 0,02 a 0,05 |

- **Altura:** `H = (Hmin + u × (Hmax − Hmin)) × e`
- **Diâmetro do tronco (DAP):** `DAP = k_dap × H`
- **Raio de colisão:** `r = max(0,12; DAP / 2)`
- **Escala do modelo:** `escala = H / altura_do_modelo` (o modelo é normalizado para 1 m, então `escala = H`)

**Exemplos nos extremos:**

- Carvalho adulto com `u = 0`: `H = 20 m`, `DAP = 0,9 m`, raio de colisão 0,45 m.
- Carvalho velho com `u = 1`: `H = 30 × 1,12 = 33,6 m`, `DAP = 1,5 m`, raio 0,76 m.
- Muda de bétula com `u = 0`: `H = 10 × 0,08 = 0,8 m`, `DAP = 0,02 m`, raio mínimo 0,12 m (na prática muda não colide; ver Ajustes).

## Casos de Borda

- **Árvore em encosta:** pivô no ponto mais baixo do tronco, afundado 0,3 m no chão para não flutuar.
- **Árvore alta perto da praça:** a praça e a faixa de spawn continuam livres (`isInsidePlaza`, `SPAWN_CALM_*`).
- **Perfil `lite`:** mantém a altura real (a escala não depende do perfil), corta densidade de sub-bosque e alcance.
- **Modelo reserva:** as formas simples também passam a usar a altura da espécie, para nunca voltar o "mundo de brinquedo" quando o kit falhar.

## Dependências

- **Consome:** catálogo de espécies e camadas ([biomas-e-ecologia.md](biomas-e-ecologia.md)), orçamento de desempenho (doc 29), estilo (doc 30).
- **É consumido por:** [gerador procedural](gerador-procedural-do-mundo.md), colisões do cenário, câmera, lifeskill de lenhador ([lifeskills-e-coleta.md](lifeskills-e-coleta.md): madeira por árvore depende do DAP).

## Ajustes

Constantes tipadas em `@covenant/shared` (proposta: `WORLD_FLORA_SCALE`).

| Ajuste | Valor | Faixa segura |
| :--- | ---: | :--- |
| Multiplicador global de altura | 1 | 0,7 a 1,1 (só para teste de desempenho) |
| Estágios (`e`) | 0,08 / 0,35 / 1 / 1,12 | — |
| Altura mínima para colidir | 2 m | 1 a 3 m |
| Afundamento do pivô em encosta | 0,3 m | 0,1 a 0,5 m |
| Árvores de dossel por hectare na mata fechada | 250 | 150 a 350 |

## Requisitos de Arte/Áudio/UI

- Classe de tamanho do ATLAS acima de Colossal (7,75 m): propor `Titânica` (até 45 m) em `atlas-palette.json` e no addon do Blender, porque as árvores reais passam do teto atual.
- Impostores (cartões) de árvore gerados no Blender para cada espécie antes da subida de escala.
- Áudio: vento na copa mais alto e distante quando a copa fica longe da câmera.

## Critérios de Aceite

- **Dado** uma árvore de dossel adulta, **quando** é gerada, **então** sua altura fica entre `Hmin` e `Hmax` da espécie (unitário no shared).
- **Dado** o mesmo ponto do mundo, **quando** dois clientes geram a árvore, **então** altura, espécie e estágio são iguais (unitário determinístico).
- **Dado** a mata fechada com a escala nova, **quando** medida no `PerfHUD`, **então** fica dentro das metas do doc 29 nos perfis P1 a P4 e M1 (versão local).
- **Dado** o herói ao lado de um carvalho adulto, **quando** visto a 1440×900, **então** o tronco tem pelo menos 10 vezes a altura do herói (comparação visual na versão local).

## Questões em Aberto

- **Decidido em 2026-12-19 (responsável aprovou as recomendações):** alturas reais, não reduzidas. Se o desempenho não segurar, o multiplicador global desce até 0,7 antes de cortar densidade.
- Quanto a câmera pode inclinar para cima? Define se a copa vira paisagem ou fica sempre fora do quadro na mata fechada.
- Árvore ancestral (60 a 90 m): entra já na fase 1 como marco, ou fica para o catálogo de fantasia?
