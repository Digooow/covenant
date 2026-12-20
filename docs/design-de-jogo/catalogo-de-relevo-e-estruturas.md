# Catálogo de Relevo, Biomas e Estruturas do Mundo

> Status: Em design · Atualizado: 2026-12-07 · Camada: Mundo · Prioridade: Alta

## Resumo

Lista de referência das formas de relevo, biomas, corpos d'água e estruturas que existem no mundo real e em mundos de fantasia. Serve de cardápio para o gerador determinístico do mundo: cada item diz onde aparece, como pode ser gerado e em que estado está no jogo.

> **Mundo vivo (aprovado em 2026-12-19, código pendente):** a lista detalhada de elementos por bioma (camadas, alturas, cores, densidades, fauna e transições) está em [biomas-e-ecologia.md](biomas-e-ecologia.md), a escala das árvores em [escala-real-da-natureza.md](escala-real-da-natureza.md) e o gerador em [gerador-procedural-do-mundo.md](gerador-procedural-do-mundo.md). A regra "nada de um bioma aparece no meio de outro" (§1.1) continua valendo para a textura do chão; para as plantas, valem faixas de transição de ~60 m e mata ciliar ao longo de rios. O deserto passa a ter arbustos espaçados e cactos.

## Como ler

- **Origem:** `Real` existe na natureza; `Fantasia` só existe em mundos mágicos; `Ambos` tem versão real e versão mágica.
- **Status:** `Feito` já aparece em `/mundo/explorar`; `Próximo` está na fila imediata; `Futuro` depende de outro sistema (água corrente, cavernas, construção, magia).
- **Como gerar:** técnica sugerida dentro do gerador atual, que é periódico (dá a volta nas bordas) e igual para todos os clientes. Ruído periódico, isolinhas, ruído com cristas (_ridged_), distorção de domínio e escavação por máscara são as ferramentas principais.
- O código vive em `packages/shared/src/domain/world-biome-field.ts` (biomas e trilhas), `world-terrain-surface.ts` (relevo), `world-relief-field.ts` (relevo por bioma: colinas, montanhas, terraços, dunas, cânions, ravinas, vulcões e baixadas) e, no cliente, em `world-biome-catalog.model.ts` (o que cada bioma pode ter), `world-biome-ecology.model.ts` (onde cada peça pode nascer), `world-scenery.model.ts` (posiciona árvores, pedras e plantas), `world-ground-cover.model.ts` (tapete de grama, flores e samambaias) e `world-biome-ground.model.ts` (chão por bioma).

## 1. Biomas

| Bioma | Origem | Como é | Status |
| :--- | :--- | :--- | :--- |
| Campo | Real | Tapete de grama limpo, bosquetes raros de árvores e arbustos, trilhas de terra | Feito |
| Campo florido | Real | Só grama e flores densas, quase sem árvores | Feito |
| Floresta fechada | Real | Árvores coladas, arbustos, samambaias, cogumelos, flores na sombra, chão de folhas | Feito (densificar) |
| Bosque espaçado | Real | Árvores com clareiras entre elas, grama e flores no chão | Feito |
| Planície | Real | Campo aberto e plano com grama curta e manchas de terra | Feito |
| Capim alto (savana) | Real | Capim dourado alto e denso, árvores raras | Feito (densificar) |
| Pântano | Real | Baixadas alagadas, lama, juncos, árvores retorcidas, névoa | Feito (sem névoa própria) |
| Pedreira | Real | Chão de pedra e cascalho, rochedos, paredões e degraus | Feito |
| Deserto | Real | Areia, terra rachada, rochas isoladas, dunas | Feito |
| Região vulcânica | Real | Chão de pedra escura, cones, crateras, rachaduras com brilho | Feito (sem brilho nas rachaduras) |
| Tundra | Real | Grama rasteira clara, pedras com musgo, solo frio | Futuro |
| Neve e geleira | Real | Neve, gelo azul, picos | Futuro |
| Mangue | Real | Árvores sobre raízes na beira do mar salgado | Futuro |
| Floresta de bambu | Real | Hastes altas e finas, luz filtrada | Futuro |
| Selva | Real | Vegetação em camadas, cipós, árvores enormes | Futuro |
| Floresta de cogumelos gigantes | Fantasia | Cogumelos do tamanho de árvores, esporos brilhando | Futuro |
| Bosque de cristal | Fantasia | Árvores e pedras de cristal que refletem a luz | Futuro |
| Terra corrompida | Fantasia | Chão escuro, vegetação morta, veios roxos | Futuro |
| Prado feérico | Fantasia | Flores luminosas, anéis de cogumelos, vagalumes | Futuro |

### 1.1. Ecologia por bioma (o que nasce onde)

Cada bioma tem um conjunto **exclusivo** de cobertura, peças e árvores ([`world-biome-catalog.model.ts`](../../apps/web/src/app/features/world-sandbox/services/world-biome-catalog.model.ts)). Nada de um bioma aparece no meio de outro.

| Bioma | Tapete (grama / seca / flores / samambaia) | Peças | Árvores | Chão que sobra |
| :--- | :--- | :--- | :--- | :--- |
| Campo | 100% / 8% / 0 / 0 | tufos de grama | bosquetes raros (~12% da área) | grama |
| Campo florido | 85% / 0 / 100% (~2 flores por m²) / 0 | tufos de flores | nenhuma | grama com flores |
| Floresta | 75% / 10% / 0 / 100% | samambaias, arbustos | quase tudo (90% da área), com clareiras | folhas e musgo |
| Bosque | 90% / 5% / 6% / 35% | grama, samambaias | bosquetes em 42% da área | folhas e grama |
| Planície | 75% / 35% / 0 / 0 | tufos de grama | nenhuma | grama seca |
| Capim alto | 50% / 60% / 0 / 0 | só capim alto | nenhuma | grama seca |
| Pântano | 35% / 0 / 0 / 25% | juncos, árvores mortas, arbustos | nenhuma viva | lama e musgo |
| Pedreira | nenhum | rochas e rochedos | nenhuma | cascalho |
| Deserto | nenhum | rochas e rochedos raros | nenhuma | areia |
| Região vulcânica | nenhum | rochas, rochedos, árvore morta rara | nenhuma | rocha |

Regras que valem para todos:

- **Planta só em terra, pedra só em chão de pedra.** Grama, flores, samambaias, arbustos e árvores não nascem onde o chão é rocha, areia, cascalho, chão de pedras, terra rachada ou trilha; rochas e rochedos só nascem nesses chãos. A vegetação segue exatamente a textura do chão.
- **Pedreira, deserto e região vulcânica fecham o chão** com a camada nua do bioma, sem buracos de grama por baixo.
- **Topo de morro vira rocha** a 9 m nos biomas de pedra e só a 26 m nos verdes (antes um morro de 10 m no meio do campo virava pedra).
- **Árvores em bosquetes**, não espalhadas: uma máscara de ruído (células de 26 m) diz onde cada bioma tem mata; fora dela só há grama.
- **Dono do ponto:** cada hexágono pertence a um único bioma (o mais forte, com a borda recortada em manchas de ~9 m), em vez de sortear um bioma vizinho a cada hexágono.
- **Borda suave:** os pesos dos biomas são afinados (potência 3, sobras abaixo de 2% somem), então a mistura entre dois biomas ocupa uma faixa estreita. Árvores e rochedos rareiam perto da borda (a mata se abre antes de virar pedreira) e o tapete de grama vai sumindo junto com a textura do chão.

## 2. Relevo de elevação

| Estrutura | Origem | Como é | Como gerar | Status |
| :--- | :--- | :--- | :--- | :--- |
| Colina | Real | Morro baixo e arredondado | Ruído suave de baixa frequência somado à altura | Feito |
| Morro e coxilha | Real | Sequência de ondulações no campo | Duas oitavas de ruído suave | Feito |
| Montanha | Real | Elevação alta com encostas íngremes | Ruído com cristas e amplitude alta | Feito |
| Cordilheira e serra | Real | Linha de montanhas com cristas contínuas | Cristas alongadas por distorção de domínio | Próximo |
| Pico | Real | Ponto mais alto, pontudo | Cristas ao quadrado nos máximos | Próximo |
| Planalto e chapada | Real | Topo plano e alto cercado de encostas | Platô por corte suave da altura (`smoothstep`) | Futuro |
| Mesa e butte | Real | Morro isolado de topo plano e paredes retas | Platô em manchas pequenas com borda dura | Futuro |
| Escarpa e falésia | Real | Paredão vertical, muitas vezes na costa | Degrau brusco numa isolinha | Futuro |
| Duna | Real | Ondas de areia alinhadas pelo vento | Ondas senoidais distorcidas, só no deserto | Feito |
| Vulcão (cone) | Real | Cone com cratera no topo | Cone radial em pontos sorteados com cratera escavada | Feito |
| Terraço | Ambos | Degraus nas encostas (naturais ou de cultivo) | Quantização suave da altura | Feito (montanhas da pedreira) |
| Montanha flutuante | Fantasia | Ilha de pedra suspensa no ar | Malha separada do chão, sem colisão com o terreno | Futuro |
| Espiral de pedra | Fantasia | Torre natural retorcida | Modelo 3D posicionado por bioma | Futuro |

## 3. Relevo de depressão e cortes

| Estrutura | Origem | Como é | Como gerar | Status |
| :--- | :--- | :--- | :--- | :--- |
| Vale | Real | Terreno baixo entre elevações | Inverso das cristas, amplitude média | Próximo |
| Cânion | Real | Vale muito fundo de paredes verticais | Escavação ao longo de isolinha, com paredes em degraus | Feito |
| Barranco e ravina | Real | Corte de erosão estreito no barro | Escavação estreita e rasa ao longo de isolinha | Feito |
| Fenda e rachadura | Ambos | Abertura estreita e funda no chão | Isolinha fina com perfil em V | Próximo |
| Garganta e desfiladeiro | Real | Passagem estreita entre paredões | Cânion curto entre duas montanhas | Futuro |
| Cratera | Ambos | Buraco circular de impacto ou vulcão | Bacia radial com borda elevada | Próximo |
| Dolina | Real | Afundamento circular do solo | Bacia radial sem borda | Futuro |
| Baixada alagada | Real | Terreno abaixo da água em manchas | Escavação rasa por máscara no pântano | Feito |
| Abismo | Fantasia | Fenda sem fundo visível | Corte com névoa e limite de queda | Futuro |

## 4. Água

| Estrutura | Origem | Como é | Status |
| :--- | :--- | :--- | :--- |
| Mar e oceano | Real | Água salgada sem fim | Feito (mar raso) |
| Praia | Real | Faixa de areia na beira | Feito |
| Lago e lagoa | Real | Água parada cercada de terra | Futuro |
| Poça e charco | Real | Água rasa em baixadas, comum no pântano | Próximo |
| Rio e riacho | Real | Água corrente em canal | Futuro |
| Cachoeira | Real | Queda d'água num degrau do relevo | Futuro |
| Delta e estuário | Real | Rio se abrindo no mar | Futuro |
| Fonte termal e gêiser | Real | Água quente, vapor e jatos | Futuro |
| Rio de lava | Ambos | Lava escorrendo em canal | Futuro |
| Lago encantado | Fantasia | Água que brilha ou reflete outro lugar | Futuro |

## 5. Geologia e superfícies

| Estrutura | Origem | Como é | Status |
| :--- | :--- | :--- | :--- |
| Afloramento rochoso | Real | Rocha saindo do chão | Feito (rochedos) |
| Matacão e campo de blocos | Real | Pedras grandes espalhadas | Feito |
| Chão de cascalho | Real | Pedrisco solto | Feito (textura `cascalho`) |
| Terra rachada | Real | Solo seco em placas | Feito (textura `terra-rachada`) |
| Basalto e obsidiana | Real | Pedra escura vulcânica, colunas | Futuro (textura) |
| Caverna e gruta | Real | Abertura para o subsolo | Futuro |
| Arco natural | Real | Rocha em forma de ponte | Futuro |
| Veio de minério | Ambos | Faixa de minério na rocha | Futuro (mineração) |
| Geodo e cristais | Ambos | Cristais saindo da pedra | Futuro |
| Pedra rúnica natural | Fantasia | Rocha com marcas mágicas que brilham | Futuro |

## 6. Estruturas mágicas e construídas

| Estrutura | Origem | Como é | Status |
| :--- | :--- | :--- | :--- |
| Trilha de terra | Real | Caminho batido ligando regiões | Feito |
| Estrada de pedra | Real | Caminho calçado entre povoados | Futuro |
| Ponte | Real | Travessia de rio ou fenda | Futuro |
| Ruína | Ambos | Restos de construção antiga | Futuro |
| Círculo de pedras | Ambos | Pedras em roda | Futuro |
| Árvore ancestral | Fantasia | Árvore gigante única numa região | Futuro |
| Portal | Fantasia | Arco que leva a outro lugar | Futuro |
| Fenda arcana | Fantasia | Rachadura com energia mágica | Futuro |
| Cristal de mana | Fantasia | Cristal gigante que alimenta magia | Futuro |

## Regras de geração

- Todo item gerado é **determinístico**: depende só da semente do mapa e da posição, então todos os clientes veem o mesmo mundo.
- Todo item é **periódico**: respeita a volta do mundo nas duas direções sem emenda visível.
- A **praça de spawn** fica sempre plana e em campo; relevo e biomas fortes só aparecem a partir de uma distância segura dela.
- Relevo forte (montanha, cânion, vulcão) depende do bioma: montanhas e crateras em pedreira e região vulcânica, dunas no deserto, baixadas no pântano, colinas nos campos.
- Orçamento de celular: vegetação baixa some pela distância e colisões são agrupadas por pedaço do mundo.

## Questões em Aberto

- Variações dentro de um mesmo bioma (florestas, desertos e pedreiras diferentes entre si) ficam para uma próxima etapa.
- Água corrente (rios, cachoeiras) exige malha de água própria; entra depois do relevo.
- Biomas de frio e de fantasia dependem de modelos e texturas novos.
- Ferramenta de voo/navegação livre do criador (`MEL-34`) para percorrer os biomas e ajustar o mapa em velocidade alta, e ferramenta unificada de movimentação/construção de cenários (`MEL-35`) compartilhando o mesmo posicionador 3D tanto para autoria de cenários quanto para os jogadores plantarem, construirem e fundarem vilas e cidades.
