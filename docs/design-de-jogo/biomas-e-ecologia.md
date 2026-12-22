# Biomas e Ecologia do Mundo

> Status: Aprovado (código pendente, `MEL-45`) · Atualizado: 2026-12-20 · Camada: Mundo · Prioridade: Alta

## Resumo

Lista detalhada, baseada em ecologia real, do que existe em cada bioma do Covenant: camadas de vegetação, chão, fungos, restos de madeira, rochas, relevo, água, clareiras, transições e fauna, com altura, cor e densidade de cada elemento. É o cardápio de dados que o [gerador procedural](gerador-procedural-do-mundo.md) usa para criar o mundo sozinho, sem escultura nem pintura manual. Complementa o [catálogo de relevo](catalogo-de-relevo-e-estruturas.md) (formas do terreno) e usa as alturas de [escala-real-da-natureza.md](escala-real-da-natureza.md). **Onde** cada bioma pode existir (temperatura, chuva, altitude, relevo, mar) e os biomas novos estão em [coerencia-bioma-relevo-clima.md](coerencia-bioma-relevo-clima.md).

## Visão Geral

Cada bioma tem um "jeito" reconhecível de longe (silhueta das árvores, cor dominante, relevo) e um chão rico de perto (musgo, folhas caídas, cogumelos perto de troncos, flores na clareira). Nada é repetido igual: cada planta tem altura, cor e idade próprias. As bordas entre biomas são faixas de transição, não linhas.

## Fantasia do Jogador

"Eu reconheço a floresta, o brejo e o cerrado sem olhar o mapa, e cada canto que eu paro tem algo pequeno para notar ou colher."

## Regras Detalhadas

### 1. Como ler as tabelas

- **Camadas** (de cima para baixo): emergentes, dossel, sub-bosque, arbustos, herbáceas e gramíneas, chão (musgo, líquen, serrapilheira), fungos, restos de madeira, rochas e solo. Alturas por camada seguem a [estratificação da vegetação](https://en.wikipedia.org/wiki/Stratification_(vegetation)).
- **Densidade:** árvores em indivíduos por hectare (ha = 10.000 m²); plantas baixas em cobertura do chão (%) ou por m²; objetos esparsos por hectare. Números com fonte vêm da referência; os demais são **valores de jogo propostos**, calibrados pela referência e ajustáveis como constantes.
- **Cor:** famílias da paleta ATLAS (`scripts/blender/atlas-palette.json`) com o degrau de 1 (escuro) a 4 (claro), como no [doc 30 §3](../30-guia-de-estilo-do-mundo.md). A variação por instância está no §3.
- **Raridade:** comum, incomum, raro, ultra raro, lendário, único (regras em [raridade-e-qualidade.md](raridade-e-qualidade.md)). Toda espécie colhível tem a raridade base indicada.
- **Ids:** os ids de bioma do código (`WORLD_BIOMES` em `world-biome-field.ts`) não mudam. Cada um ganha uma referência real.

### 2. Cobertura do dossel: mata fechada, mata aberta, savana e campo

A mesma regra vale para todos os biomas e decide o "tipo de mata" de cada mancha:

| Tipo | Cobertura do dossel | Como é no jogo |
| :--- | :--- | :--- |
| Mata fechada | 70% a 95% | Troncos, sombra, samambaia e musgo; pouca grama; chão de folhas |
| Mata aberta (bosque) | 30% a 70% | Copas separadas, grama e flores entre elas, arbustos na luz |
| Savana arborizada | 10% a 30% | Capim alto com árvores isoladas e baixas |
| Campo | abaixo de 10% | Grama, flores, capões (ilhas de árvores) raros |
| Clareira | 0% dentro da mata | Buraco de 15 a 40 m de diâmetro aberto por árvore caída, cheio de mudas, arbustos e flores |

Referência de cobertura por fisionomia: mata de galeria 70% a 95%, cerradão 50% a 90%, cerrado típico 20% a 50%, cerrado ralo 5% a 20% ([Embrapa, Cerrado: ecologia e flora](https://www.alice.cnptia.embrapa.br/alice/bitstream/doc/186922/1/CERRADO-Ecologia-e-flora-VOL-1-152-213.pdf)).

### 3. Variedade de altura e cor (regra de todas as plantas)

Na natureza nenhum mato tem a mesma altura nem a mesma cor. Cada instância recebe, de forma determinística pela posição:

| Variação | Regra | Faixa |
| :--- | :--- | :--- |
| Altura por indivíduo | sorteio dentro da faixa da espécie (tabelas abaixo), com estágio de idade para árvores | ver tabelas |
| Altura por mancha | ruído de ~15 a 25 m multiplica a altura das plantas baixas (manchas de capim baixo, médio e alto) | 0,6× a 1,4× |
| Tom por indivíduo | desvio de matiz e de brilho dentro da família da espécie | matiz ±6°, brilho ±12% |
| Umidade | perto da água e na sombra: mais escuro e saturado; no seco e no sol: mais claro, amarelado | do degrau 1–2 (úmido) ao 3–4 (seco) |
| Luz | planta de sombra é mais escura e azulada; de sol é mais quente | até um degrau |
| Saúde e idade | 3% a 10% das folhas de capim secas, queimadas ou avermelhadas (o código já faz no gramado) | por espécie |
| Floração | flores aparecem em manchas e janelas de tempo (§3.1) | — |
| Estação | estação real do hemisfério muda a cor das caducifólias e das gramíneas | ver §3.1 |

#### 3.1. Estações (proposta)

Aprovado em 2026-12-19: o mundo tem um ciclo de estações, uma a cada 7 dias reais (28 dias o ano), igual para todos e calculado pela data do servidor. **Trocado em 2026-12-22 (decisão do responsável):** as estações seguem o calendário real de cada hemisfério pela latitude mapeada do ponto, e nos trópicos são chuvosa e seca ([estacoes-e-duracao-real.md](estacoes-e-duracao-real.md) §2). O ciclo de 7 dias deixa de valer. No código, hoje, cada grupo recebe um tom por estação sobre a cor de verão ([`world-season-tint.model.ts`](../../apps/web/src/app/features/world-sandbox/services/world-season-tint.model.ts)); galhos nus e floração entram com a vegetação por estação. A cor muda assim:

| Grupo | Primavera | Verão | Outono | Inverno |
| :--- | :--- | :--- | :--- | :--- |
| Caducifólias (carvalho, bordo, faia, bétula, cerejeira) | folha 3–4, flores na cerejeira (rubi 4) | folha 2–3 | âmbar 2–3, rubi 2, latão 3 | galhos nus (madeira 1–2), folhas no chão |
| Ipês | floração sem folhas (âmbar 4 ou arcano 3) no fim do inverno | folha 2–3 | folha 2 | folha 1–2 |
| Coníferas e araucária | folha 1–2 | folha 1–2 | folha 1 | folha 1 |
| Gramíneas de campo | folha 3 | folha 2–3 | latão 3, âmbar 3 | latão 2, linho 2 |
| Capim do cerrado | folha 3 depois do fogo e da chuva | folha 2–3 | latão 3 | latão 2–3 (seco) |

### 4. Biomas da fase 1 (os 10 que já existem no código)

#### 4.1. `floresta` · Floresta temperada e ombrófila mista (mata fechada)

Referência: florestas de carvalho, faia e coníferas da Europa e mata mista do Sul do Brasil.

| Camada | Elementos | Altura | Densidade | Cor | Raridade |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Emergentes | `gigante`, araucária velha (fase 2) | 32 a 45 m | 1 a 5 /ha | folha 1, madeira 1 | raro a ultra raro |
| Dossel | `carvalho`, `bordo-misto` (faia/bordo), `pinheiro`, abeto | 18 a 30 m | 150 a 350 /ha; mediana real de florestas velhas 341 /ha ([Burrascano 2013](https://uvm.edu/giee/pubpdfs/Burrascano_2013_Forest_Ecology_and_Management.pdf)) | folha 1–2, madeira 1–2 | comum |
| Sub-bosque | `jovem-fino`, `betula` jovem, azevinho, teixo | 4 a 14 m | 200 a 600 /ha | folha 1–2 (sombra) | comum; teixo incomum |
| Arbustos | aveleira, espinheiro, arbusto de frutinhas, sabugueiro | 1 a 4 m | 10% a 30% (até 60% em clareira e borda) | folha 2, rubi 2 (frutos) | comum; frutinhas incomum |
| Herbáceas | samambaias (2 a 3 espécies), flores de sombra (anêmona, violeta), hera no chão | 0,1 a 1,5 m | samambaia 20% a 60% na sombra úmida | folha 1–2; flores linho 4, arcano 3 | comum; flor de sombra incomum |
| Gramíneas | grama fina de sombra, só em manchas de luz | 0,1 a 0,4 m | 5% a 25% | folha 2 | comum |
| Musgo e líquen | musgo no chão úmido, no lado sombreado dos troncos, no topo das rochas e sobre troncos caídos; líquen em casca e pedra | 0,02 a 0,15 m | 30% a 80% do chão úmido | musgo 1–3; líquen linho 3, latão 3 | comum |
| Serrapilheira | folhas caídas (textura de chão), galhos e gravetos, pinhas sob coníferas | chão | folhas 90% a 100%; galhos 1 a 3 por 10 m² | terra 2, âmbar 2, madeira 2 | comum |
| Restos de madeira | troncos caídos em 3 estágios (novo, podre, coberto de musgo), tocos, árvores mortas em pé | tronco 0,4 a 1,2 m de diâmetro, 5 a 25 m de comprimento | troncos 15 a 40 /ha; tocos 10 a 30 /ha; mortas em pé 5 a 15 /ha | madeira 1–2, musgo 2 | comum; tronco antigo raro |
| Fungos | cogumelos de chão em grupos de 3 a 15 perto de troncos podres e raízes; orelha-de-pau em tronco morto; anel de fadas raro | 0,03 a 0,3 m | 1 grupo a cada 2 a 4 troncos caídos | linho 3, âmbar 3, rubi 3; brilho arcano no raro | comum a ultra raro |
| Rochas e solo | rochas com musgo, raízes expostas, terra escura | rocha 0,3 a 2 m | 5 a 20 /ha | pedra 2, musgo 2 | comum |
| Relevo | colinas suaves, ravinas, encostas | — | — | — | — |
| Água | riachos, nascentes, poças após chuva, brejos de baixada | — | riacho a cada 300 a 800 m (depende da drenagem) | agua 1–2 | — |
| Clareiras | buracos de queda de árvore | 15 a 40 m | 2% a 8% da área | mais claras (folha 3, âmbar 3) | — |
| Fauna | veado, javali, raposa, lobo, esquilo, coruja, pica-pau, vaga-lume | — | ver §6 | — | comum a raro |

Regras próprias: cogumelo só perto de tronco podre, raiz ou base de árvore e em umidade alta; musgo cresce na face sombreada; samambaia evita sol direto; mudas e flores se concentram nas clareiras; restos de madeira são mais comuns na mata velha (ver gerador, "idade da mata"). Troncos podres e úmidos sustentam fungos, musgos e mudas de árvore (troncos-berçário) ([USDA DecAID](https://apps.fs.usda.gov/decaid/views/ecosystem_processes.html)).

#### 4.2. `bosque` · Mata aberta e borda de mata

| Camada | Elementos | Altura | Densidade | Cor | Raridade |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Dossel | `carvalho`, `betula`, `bordo-misto`, `cerejeira`, `ipe-amarelo`, `ipe-roxo` | 12 a 26 m | 60 a 150 /ha, copa larga | folha 2–3; floração âmbar 4, rubi 4, arcano 3 | comum; ipês incomum |
| Sub-bosque | `jovem-fino`, `muda` | 1 a 10 m | 50 a 200 /ha | folha 2–3 | comum |
| Arbustos | arbusto redondo, de frutinhas, roseira-brava | 0,8 a 3 m | 15% a 35% | folha 2–3, rubi 3 | comum; frutos incomum |
| Herbáceas | samambaia na sombra das copas, flores de borda (dedaleira, campânula), ervas medicinais | 0,2 a 1,2 m | 10% a 30% | folha 2; flores arcano 3, safira 3, linho 4 | comum a incomum |
| Gramíneas | grama média e alta em manchas | 0,2 a 0,8 m | 50% a 90% | folha 2–3, latão 3 nas pontas | comum |
| Chão e restos | folhas sob as copas, galhos, poucos troncos caídos | — | troncos 5 a 15 /ha | terra 2–3 | comum |
| Fungos | cogumelos na sombra das copas e em tocos | 0,03 a 0,2 m | raro fora da sombra | linho 3, âmbar 3 | comum a raro |
| Água | riachos, lagoas | — | — | agua 2 | — |
| Fauna | coelho, raposa, veado, pássaros canoros, abelhas | — | — | — | comum |

#### 4.3. `campo` · Campo limpo e campo sujo com capões

| Camada | Elementos | Altura | Densidade | Cor | Raridade |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Árvores | capões (ilhas de 5 a 30 árvores) e árvores isoladas: `carvalho`, `acacia`, `ipe-amarelo` | 8 a 22 m | 0 a 20 /ha, agrupadas | folha 2–3 | comum |
| Arbustos | moitas isoladas | 0,5 a 2 m | 2% a 10% | folha 2–3 | comum |
| Gramíneas | grama baixa, média e alta em manchas (o gramado atual), capim-barba-de-bode, touceiras | 0,1 a 1 m | 80% a 100% | folha 2–3, latão 3 | comum |
| Flores | flores esparsas (dente-de-leão, trevo, margarida) | 0,05 a 0,5 m | 0,2 a 1 /m² | âmbar 3, linho 4 | comum |
| Chão | terra batida nas trilhas, cupinzeiros, pedras soltas | cupinzeiro 0,5 a 2 m | cupinzeiro 2 a 10 /ha | terra 3 | comum |
| Água | lagoas rasas, banhados em baixadas | — | — | agua 2 | — |
| Fauna | coelho, perdiz, cavalo selvagem, gavião, quero-quero | — | — | — | comum |

#### 4.4. `campoFlorido` · Prado florido

| Camada | Elementos | Altura | Densidade | Cor | Raridade |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Flores | 8 espécies atuais + tulipa, lavanda, campânula, papoula, tremoço; manchas de uma espécie só (5 a 20 m) | 0,1 a 0,9 m | 1 a 4 /m² em manchas | âmbar 3–4, rubi 4, safira 3, arcano 3, linho 4 (até 15% da área em acento, doc 30) | comum; flor rara incomum a raro |
| Gramíneas | grama média | 0,2 a 0,6 m | 70% a 90% | folha 3 | comum |
| Arbustos | roseira-brava, arbusto florido isolado | 0,6 a 1,8 m | abaixo de 3% | folha 3, rubi 4 | incomum |
| Árvores | quase nenhuma; `cerejeira` isolada | 6 a 12 m | 0 a 2 /ha | rubi 4 na floração | incomum |
| Fauna | abelhas, borboletas, beija-flor, coelho | — | — | — | comum |

#### 4.5. `planicie` · Estepe e campo seco

| Camada | Elementos | Altura | Densidade | Cor | Raridade |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Gramíneas | grama curta, touceiras secas | 0,05 a 0,4 m | 60% a 85% | latão 3, folha 3 | comum |
| Arbustos | arbustos baixos espinhosos | 0,3 a 1,2 m | 1% a 5% | musgo 3, latão 2 | comum |
| Chão | manchas de terra nua, cascalho, pedras soltas | — | terra nua 15% a 40% | terra 3, pedra 3 | comum |
| Árvores | quase nenhuma | — | 0 a 1 /ha | — | — |
| Fauna | manadas de herbívoros, lebre, falcão | — | — | — | comum |

#### 4.6. `capimAlto` · Savana e cerrado

Referência: cerrado brasileiro, das matas às formas abertas ([Embrapa, Cerrado: ecologia e flora](https://www.alice.cnptia.embrapa.br/alice/bitstream/doc/186922/1/CERRADO-Ecologia-e-flora-VOL-1-152-213.pdf)).

| Camada | Elementos | Altura | Densidade | Cor | Raridade |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Árvores | `retorcido` (casca grossa, galhos tortos), `acacia`, `ipe-amarelo`; mancha de cerradão mais densa | cerrado típico 3 a 6 m; cerradão 8 a 15 m (fonte acima) | 20 a 120 /ha (cerradão até 300) | folha 2, madeira 1 (casca escura) | comum; pequi/fruta incomum |
| Arbustos | arbustos de folha dura, palmeira-anã | 0,5 a 2,5 m | 5% a 20% | folha 2–3, musgo 3 | comum |
| Gramíneas | capim alto dourado e touceiras | 0,6 a 2,5 m | 60% a 95% | latão 2–3, âmbar 3, base folha 2 | comum |
| Chão | terra vermelha, cupinzeiros grandes, cascalho | cupinzeiro 1 a 3 m | 5 a 30 /ha | terra 3, rubi 1 | comum |
| Água | veredas (faixas úmidas com buritis) ao longo de nascentes | buriti 10 a 20 m (faixa de jogo) | só em linhas de drenagem | folha 2, agua 2 | incomum |
| Fogo | manchas queimadas recentes com rebrota verde | — | 0% a 5% | ardosia 4, folha 4 | — |
| Fauna | ema, lobo-guará, tatu, seriema, cupins, araras | — | — | — | comum a raro |

#### 4.7. `pantano` · Brejo e pântano

Zonas pela profundidade da água: plantas emergentes (taboa, junco) na borda e no raso, de folhas flutuantes (ninfeia) mais para dentro, submersas no fundo. A taboa domina onde a água passa de 15 cm boa parte do ano; o caniço ocorre de 0 a 1,5 m de profundidade; taboa tolera mais fundo que juncos, que toleram mais que ciperáceas ([EPA](https://archive.epa.gov/water/archive/web/html/herb.html)).

| Camada | Elementos | Altura | Densidade | Cor | Raridade |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Árvores | `salgueiro`, árvore de brejo de raízes aéreas, árvores mortas em pé (`deadTree`) | vivas 8 a 18 m; mortas 6 a 15 m | 10 a 80 /ha, nas ilhas de terra | musgo 1–2, madeira 1, ardosia 4 (mortas) | comum |
| Emergentes de água | taboa, caniço, junco, ciperáceas, cavalinha | 0,5 a 3 m | 40% a 90% da faixa de 0 a 1,5 m de água | musgo 2–3, folha 2, latão 3 (pontas) | comum |
| Flutuantes | ninfeia, lentilha-d'água, aguapé | à tona | 10% a 60% da água parada funda | folha 2; flor linho 4, rubi 4 | comum; flor rara incomum |
| Musgo | esfagno e musgos em tufos | 0,05 a 0,3 m | 40% a 80% do chão encharcado | musgo 1–3, rubi 2 (esfagno avermelhado) | comum |
| Fungos | cogumelos em troncos podres; cogumelo luminoso raro | 0,03 a 0,2 m | perto de troncos | linho 3; arcano 3 (brilho) | comum a ultra raro |
| Chão e restos | lama, troncos submersos, raízes, galhos | — | troncos 20 a 60 /ha | terra 1, musgo 1 | comum |
| Água | poças, canais, água parada com névoa | profundidade 0 a 2 m | 30% a 70% da área | agua 1, musgo 1 | — |
| Fauna | sapos, garças, jacaré, cobras, libélulas, mosquitos | — | — | — | comum a raro |

#### 4.8. `pedreira` · Afloramento rochoso e campo rupestre

| Camada | Elementos | Altura | Densidade | Cor | Raridade |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Rochas | rochas, rochedos, paredões, degraus, matacões, campos de blocos | 0,3 a 5 m (paredões até 30 m) | 30% a 70% da área | pedra 1–3 | comum |
| Minério | veios aparentes em paredões e rochedos (cobre, ferro, prata, cristal) | — | ver [lifeskills-e-coleta.md](lifeskills-e-coleta.md) | ferro 2, latao 3, safira 3 | comum a lendário |
| Plantas de fresta | capim de rocha, bromélias e cactos pequenos, flores sempre-vivas, musgo no topo das rochas, líquens | 0,05 a 0,8 m | 5% a 25% | musgo 2, latão 3, linho 3 | comum; sempre-viva incomum |
| Arbustos e árvores | arbustos retorcidos, árvore isolada em fenda | 0,5 a 6 m | 0 a 10 /ha | folha 2, madeira 1 | incomum |
| Chão | cascalho, areia grossa, placas de rocha | — | — | pedra 3, terra 3 | comum |
| Água | nascente em fenda, cachoeira em degrau (futuro) | — | rara | agua 2 | incomum |
| Fauna | cabra-montesa, lagartos, águia, morcegos (perto de grutas) | — | — | — | comum a raro |

#### 4.9. `deserto` · Deserto quente arbustivo

Referência: deserto de Mojave, com arbustos espaçados e um círculo de chão nu em volta de cada um ([NPS, creosoto](https://www.nps.gov/para/learn/nature/creosotebush.htm)).

| Camada | Elementos | Altura | Densidade | Cor | Raridade |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Arbustos | arbusto seco espaçado (tipo creosoto, de ~1 a 2,5 m pela fonte acima), arbusto espinhoso | 0,4 a 2,5 m | 2% a 10%, com espaço livre em volta | musgo 3, latão 2 | comum |
| Cactos e suculentas | cacto coluna, cacto redondo, agave | 0,2 a 6 m | 0 a 50 /ha | musgo 2–3, linho 3 (espinhos) | comum; flor de cacto incomum |
| Gramíneas | touceiras secas nas depressões | 0,1 a 0,5 m | 0% a 10% | latão 3, linho 2 | comum |
| Oásis | palmeiras, juncos e grama verde em volta de água | palmeira 8 a 20 m | raro, só em baixada com água | folha 2, agua 2 | raro |
| Chão | areia, dunas, terra rachada, pavimento de pedrinhas, leitos secos (arroios) com mais plantas | — | — | ambar 4, linho 2, terra 3 | comum |
| Rochas | rochas isoladas, mesas, arcos | 1 a 30 m | esparsas | pedra 3, ambar 3 | comum |
| Fauna | escorpião, cobra, lagarto, coiote, abutre, camelo | — | — | — | comum a raro |

Nota: o deserto do código hoje não tem planta. Em 2026-12-19 o responsável aprovou arbustos espaçados e cactos como nesta tabela; a mudança no código entra com o gerador (`MEL-45`).

#### 4.10. `vulcanico` · Campo de lava e sucessão primária

Referência: lava do Havaí. A colonização começa quase na hora; poeira, sementes e esporos juntam em frestas e formam solo; aparecem mudas, samambaias e arbustos resistentes; em regiões úmidas uma floresta pode se formar em menos de 150 anos ([USGS](https://www.usgs.gov/news/volcano-watch-lava-flow-forest-primary-succession)).

| Camada | Elementos | Altura | Densidade | Cor | Raridade |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Rocha e lava | basalto escuro, lava em corda e em blocos, cones, crateras, rachaduras com brilho, tubos de lava | — | 70% a 100% | ardosia 4, ferro 2, pedra 1; brasa rubi 2, âmbar 2 só nas frestas | comum |
| Pioneiras | líquens e musgos em lava velha; samambaias e capim em frestas | 0,02 a 1 m | 0% em lava nova; 5% a 30% em lava velha | linho 3, musgo 2–3 | comum |
| Arbustos e árvores | arbustos resistentes e árvores pioneiras em lava antiga; árvores carbonizadas | 0,5 a 12 m | 0 a 40 /ha, por idade da lava | folha 2, ardosia 4 (carbonizadas) | incomum |
| Minério | obsidiana, enxofre, minério de fogo (fantasia) | — | perto de crateras e fumarolas | ardosia 4, ambar 4, rubi 2 | incomum a lendário |
| Água | fontes termais, fumarolas, gêiseres (futuro) | — | raras | agua 3, linho 4 (vapor) | raro |
| Fauna | salamandras de fogo, besouros, aves marinhas, criaturas elementais | — | — | — | raro a ultra raro |

Regra própria: cada fluxo de lava tem uma **idade** (ruído largo). Lava nova é rocha nua; lava velha tem musgo, samambaia e arbustos; a borda mais antiga vira mata pioneira.

### 5. Biomas da fase 2 (propostos)

| Bioma | Referência real | Por que entra | Elementos principais |
| :--- | :--- | :--- | :--- |
| Mata de araucária | Floresta Ombrófila Mista do Sul do Brasil | Paisagem de Santa Catarina, silhueta única de emergente | araucária 20 a 35 m ([Embrapa](https://www.infoteca.cnptia.embrapa.br/infoteca/bitstream/doc/312669/1/PinheiroParana2006.pdf)), erva-mate, xaxim (samambaia-arborescente), pinhões no chão, campos de altitude em volta |
| Mata ciliar (faixa) | Matas ao longo de rios; no cerrado têm dossel de 20 a 25 m ([Embrapa, Cerrado](https://www.alice.cnptia.embrapa.br/alice/bitstream/doc/186922/1/CERRADO-Ecologia-e-flora-VOL-1-152-213.pdf)) | Rios cortam biomas secos e precisam de margem verde | faixa de 10 a 60 m ao longo de rios em qualquer bioma: salgueiro, ingá, samambaia, musgo, cipós |
| Praia, restinga e mangue | Costa atlântica | Já existe mar raso no código | areia com vegetação rasteira, arbustos de restinga, mangue com raízes de escora na água salobra, caranguejos |
| Selva tropical | Mata Atlântica densa | Camadas máximas, cipós, epífitas | emergentes de 35 a 45 m, bromélias, orquídeas, palmito, cipós, cogumelos coloridos |
| Tundra e neve | Altitudes altas | Biomas frios já previstos no catálogo | grama rasteira, musgo, líquen, pedras, coníferas anãs, neve e gelo |

Biomas de fantasia (cogumelos gigantes, cristal, terra corrompida, prado feérico) seguem no [catálogo](catalogo-de-relevo-e-estruturas.md) e ganham tabelas no mesmo formato quando entrarem.

### 6. Fauna por bioma (para criaturas e caça)

A fauna segue as mesmas tabelas de raridade. Cada bioma tem: **ambiente** (só decoração, fogem: pássaros, insetos, peixes visíveis), **caça** (animais que a lifeskill de caça abate) e **hostis** (criaturas do [combate em tempo real](combate-em-tempo-real.md)). A força dos hostis sobe com a distância da praça, como manda o [loop principal](loop-principal.md).

| Bioma | Ambiente | Caça | Hostis (exemplos de papel) |
| :--- | :--- | :--- | :--- |
| floresta | pássaros, esquilos, vaga-lumes | veado, javali | lobo (bando), urso (raro), aranha da mata |
| bosque | borboletas, pássaros canoros | coelho, veado | raposa, bando de javalis |
| campo e planície | quero-quero, abelhas | coelho, perdiz, cavalo selvagem | lobo, saqueador (humanoide) |
| campoFlorido | abelhas, borboletas, beija-flor | coelho | enxame (raro) |
| capimAlto | araras, cupins | ema, tatu | lobo-guará territorial, felino à espreita no capim |
| pantano | sapos, libélulas, garças | pato, peixe | jacaré, cobra, arqueira do pântano |
| pedreira | lagartos, morcegos | cabra-montesa | golem de pedra, águia gigante |
| deserto | lagartos, besouros | lebre, camelo | escorpião gigante, serpente das dunas |
| vulcanico | besouros de cinza | salamandra | elemental de fogo, salamandra gigante |

### 7. Transições (ecótonos)

Entre dois biomas há uma faixa de 30 a 120 m onde as duas listas se misturam com pesos que mudam suavemente. Regras:

- **Floresta → campo:** a mata se abre em bosque, depois em capões; arbustos e flores de borda ficam mais densos na faixa (efeito de borda).
- **Qualquer → pântano:** o chão fica mais úmido, aparecem salgueiros, juncos e musgo antes da água.
- **Verde → pedreira:** árvores rareiam, rochas com musgo aumentam, plantas passam a nascer só em frestas.
- **Capim alto → deserto:** o capim fica mais baixo e esparso, aparecem arbustos espaçados e terra rachada.
- **Rio em qualquer bioma:** mata ciliar de 10 a 60 m nas margens.
- O código já recorta a borda em manchas de ~9 m e afina os pesos (catálogo §1.1). A faixa de transição proposta é mais larga para plantas do que para a textura do chão.

## Fórmulas

| Variável | Significado | Unidade | Faixa |
| :--- | :--- | :--- | :--- |
| `D` | densidade base da espécie na tabela | por ha ou % | — |
| `A` | adequação do local (umidade, luz, solo, inclinação, água), do gerador | razão | 0 a 1 |
| `w_b` | peso do bioma no ponto (transição) | razão | 0 a 1 |
| `m` | ruído de mancha | razão | 0,6 a 1,4 |
| `C` | cobertura do dossel no ponto | razão | 0 a 1 |

- **Densidade local:** `densidade = D × A × w_b × m`
- **Luz no chão:** `luz = 1 − 0,9 × C`
- **Tom por umidade:** `degrau = round(3,5 − 2 × umidade)`, limitado de 1 a 4

**Exemplos:**

- Samambaia na mata fechada úmida (`D = 60%`, `A = 0,9`, `w_b = 1`, `m = 1,2`): `densidade = 64,8%`, limitada a 60% pelo teto da espécie.
- Samambaia em clareira seca (`A = 0,15` porque `luz = 1`): `densidade = 60% × 0,15 = 9%`.
- Grama numa borda floresta/campo com `w_b = 0,5` para o campo: metade da densidade do campo, somada à grama de sombra da floresta.

## Casos de Borda

- **Ponto com peso dividido entre três biomas:** usa os dois de maior peso; o terceiro é ignorado abaixo de 15%.
- **Planta de bioma sem chão adequado** (por exemplo, samambaia sobre rocha): adequação zero, não nasce. Continua valendo "planta só em terra, pedra só em chão de pedra" (catálogo §1.1), com a exceção das plantas de fresta.
- **Praça e trilhas:** nada nasce na praça; trilhas mantêm 1,1 m livres de cada lado (`TRAIL_FIELD.HALF_WIDTH_M`).
- **Bioma sem água próxima:** espécies que pedem água (salgueiro, taboa) não aparecem.

## Dependências

- **Consome:** campos de clima, relevo e água do [gerador](gerador-procedural-do-mundo.md); alturas de [escala-real-da-natureza.md](escala-real-da-natureza.md); paleta do doc 30.
- **É consumido por:** gerador procedural (tabelas de dados), [raridade-e-qualidade.md](raridade-e-qualidade.md) (raridade base), [lifeskills-e-coleta.md](lifeskills-e-coleta.md) (o que se colhe onde), [combate em tempo real](combate-em-tempo-real.md) (onde cada criatura aparece), lote de modelos no fim do processo (lista do que modelar).

## Ajustes

Cada tabela acima vira dado tipado em `@covenant/shared` (proposta: `BIOME_FLORA`, `BIOME_FAUNA`, `FLORA_SPECIES`), com uma entrada por espécie: camada, faixa de altura, densidade, cor (família e degraus), raridade base, regras de adequação e o que dá na coleta.

| Ajuste | Valor | Faixa segura |
| :--- | ---: | :--- |
| Largura da transição de plantas | 60 m | 30 a 120 m |
| Mata ciliar | 30 m de cada lado | 10 a 60 m |
| Fração de clareiras na mata fechada | 5% | 2% a 8% |
| Ruído de mancha das plantas baixas | célula de 20 m | 15 a 25 m |
| Desvio de matiz por instância | ±6° | ±3° a ±10° |
| Desvio de brilho por instância | ±12% | ±6% a ±18% |

## Requisitos de Arte/Áudio/UI

- Lista de modelos a gerar no fim (lote único, decisão do responsável): sai das colunas "Elementos" com um modelo claro por espécie para _tint_ (doc 30 §8.3) e 2 a 3 variantes de forma.
- Áudio de ambiente por bioma (pássaros na floresta, sapos no pântano, vento no capim, estalos no vulcânico), trocado pelo peso do bioma.
- Mapa do mundo (`world-atlas-map.ts`): cor do bioma igual à cor dominante da tabela.

## Critérios de Aceite

- **Dado** um bioma, **quando** o gerador roda numa área de 1 ha, **então** as contagens de cada camada ficam dentro das faixas da tabela (unitário estatístico com semente fixa).
- **Dado** um cogumelo gerado, **quando** se procura o tronco caído, raiz ou base de árvore mais próxima, **então** está a até 2 m (unitário).
- **Dado** duas instâncias vizinhas da mesma espécie, **quando** geradas, **então** altura e tom diferem (unitário).
- **Dado** uma faixa de transição floresta/campo, **quando** vista no jogo, **então** não há linha reta entre os biomas (comparação visual na versão local).

## Questões em Aberto

- **Decidido em 2026-12-19 (responsável aprovou as recomendações):** fase 1 com os 10 biomas atuais e as referências acima, mais a mata ciliar como faixa (não como bioma). Fase 2: araucária, costa (praia, restinga, mangue), selva, frio.
- **Decidido em 2026-12-19 (responsável aprovou as recomendações):** o mundo terá estações (§3.1). **Mudado em 2026-12-22:** pelo calendário real de cada hemisfério, não mais uma a cada 7 dias ([estacoes-e-duracao-real.md](estacoes-e-duracao-real.md)).
- **Decidido em 2026-12-19 (responsável aprovou as recomendações):** o deserto passa a ter arbustos espaçados e cactos, como no deserto real (§4.9). O código ainda não tem planta no deserto.
- Nomes das espécies no jogo: reais (carvalho, ipê) ou inventados com base real? Hoje o código usa nomes reais.
