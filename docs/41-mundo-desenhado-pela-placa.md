# 41 — O mundo desenhado pela placa de vídeo (WebGPU)

> **Pedido do responsável (2026-12-28):** "eu quero saber o caminho mais poderoso e com melhor desempenho pra já, o que der de fazer para salvar o jogo no navegador", com a versão do navegador num nível de imagem bem acima do de hoje.
> **Estado:** desligado por padrão. Liga com `?desenho=placa` (só em WebGPU); `?desenho=normal` desliga. Sem WebGPU, o jogo segue com o desenho de sempre.
> **Complementa:** [doc 35](35-niveis-de-detalhe-por-distancia.md), [doc 39](39-plano-otimizacao-cpu-memoria-e-streaming-mundo.md) e [doc 40](40-regiao-fixa-e-horizonte-3d.md).

## 1. O problema

Hoje o processador monta um lote por pedaço do mundo e por modelo e manda a placa desenhar cada um. Na mata da região de teste (medido em 2026-12-28 com WebGPU sem placa, nível Ultra), árvores, plantas e pedras eram 736 dos 1.098 envios e 36 dos 45 milhões de triângulos por quadro. A versão de cada planta sai de distâncias fixas: uma árvore de 20 m usa 40 mil triângulos até 200 m, onde ocupa uns 6 mil pixels.

## 2. A ideia

A placa guarda a lista de objetos e decide sozinha, a cada quadro, o que aparece e em que versão. O processador só avisa o que entrou, saiu ou foi cortado.

1. **Lista de objetos** num buffer da placa: 32 bytes por objeto (lugar, tamanho, giro, modelo). Um pedaço novo do mundo escreve o trecho dele; cortar uma árvore escreve 4 bytes.
2. **Escolha** (compute): para cada objeto, está na tela? Está atrás de um morro ou de outra coisa (pirâmide de profundidade do quadro anterior)? Quantos pixels ele ocupa? A versão é a mais leve que ainda dá a quantidade de triângulos por pixel pedida.
3. **Compactação** (compute): conta por versão e por distância, soma e grava só os visíveis, de perto para longe, para a placa descartar o que ficou tapado.
4. **Desenho indireto:** uma malha por modelo e versão, sempre as mesmas. Quem diz quantas cópias desenhar é a placa (`SubMesh.setIndirectDrawBuffer`, do próprio Babylon). Os materiais do jogo não mudam: cada malha lê as matrizes do buffer que a placa escreveu.

A versão mais leve é sempre 3D (cascas do doc 40 para árvores e pedras). Nada some com a distância, e a mesma lista serve para a tela e para a sombra.

## 3. Por que assim

- **Só juntar em lotes gigantes** desenharia o que está atrás da câmera. A escolha na placa vem junto.
- **Motor próprio em WebGPU cru** teria menos custo por envio, mas jogaria fora céu, água, sombra, terreno e personagem. O Babylon 9.38 já aceita os números escritos pela placa, então fica o motor e muda só quem escolhe.
- **Um envio só para tudo** (vértices lidos à mão, sem índice) triplica as contas de vértice. Fica para depois, se os envios que sobram pesarem.

## 4. Onde fica no código

Tudo em `apps/web/src/app/features/world-sandbox/gpu-world/`:

- **`gpu-world.setup.ts`**: escolhe o desenhista (a placa ou os lotes de sempre). É o único ponto que o resto do mundo conhece.
- **`gpu-scenery.batcher.ts`**: recebe os pedaços do mundo no lugar do lote de sempre (`WorldSceneryBatcher`) e mantém a região fixa inteira na lista. Uma árvore cortada muda só o registro dela.
- **`gpu-page.store.ts`** e **`gpu-object.model.ts`**: a lista de objetos, por página, com trechos reaproveitados e crescimento.
- **`gpu-visibility.wgsl.ts`**: as regras que servem a qualquer lista (na tela, tapado, versão pelo tamanho, arrumar). **`gpu-cull.wgsl.ts`** e **`gpu-cull.pass.ts`**: escolher e gravar árvores, plantas e pedras.
- **`gpu-world.view.ts`**: o quadro (alvo, profundidade e a ordem das contas). Cada lista é uma camada (`GpuFrameLayer`): **`gpu-scenery.view.ts`** e **`gpu-grass.view.ts`**.
- **`gpu-clump.model.ts`**, **`gpu-grass.wgsl.ts`**, **`gpu-grass.shader.ts`** e **`gpu-grass-levels.ts`**: o tufo compacto, a escolha tufo a tufo, o shader de sempre lendo o tufo e as versões com menos lâminas.
- **`gpu-level.model.ts`** e **`gpu-scene-catalog.ts`**: as versões de cada modelo e o tamanho na tela em que cada uma entra. `gpu-nature-levels.ts` carrega as versões que os lotes não usam (`-lite`, `-far` com mais folhas) e `gpu-light-levels.view.ts` monta as cascas do doc 40.
- **`gpu-scene-draws.view.ts`**: uma malha do Babylon por versão, com os números de desenho escritos pela placa. `gpu-visible-slots.util.ts` deixa de fora as que com certeza estão vazias.
- **`gpu-frame-target.view.ts`** e **`gpu-depth-pyramid.ts`**: o quadro é desenhado num alvo próprio com 4 amostras (bordas lisas) e a profundidade dele vira a pirâmide que diz o que está tapado.

O antigo `world-gpu-cull.compute.ts` (MEL-97), que nunca foi ligado ao jogo, saiu: esta escolha faz o mesmo e mais.

## 5. Regras da versão

- Uma versão vale enquanto o objeto tem na tela pelo menos `raiz(triângulos / (0,8 × 0,55))` pixels de altura: a malha sempre tem perto de um triângulo por pixel, em qualquer resolução e zoom.
- O cartaz de planta (6 triângulos) só entra abaixo de 8 pixels de altura, a versão `-far` das plantas (~120 triângulos) abaixo de 12, e a casca lisa das árvores abaixo de 10. Com 14, 18 e 20 as copas de longe viravam bolas lisas e as samambaias sumiam ao lado do desenho de sempre (fotos a 50 m).
- Os arbustos paravam no `-lite` (660 a 1.240 triângulos) mesmo com poucos pixels. Agora têm uma casca 3D de 320 triângulos (abaixo de 22 pixels) e outra de 80 (abaixo de 12), feitas das folhas do próprio modelo (`gpu-bush-shell.util.ts`). No chão da mata, o quadro foi de 9,7 para 5 milhões de triângulos.
- Cada objeto troca num tamanho próprio (±8%), para a troca não formar um anel.
- Pedra com menos de 0,25 pixel não é desenhada (com 0,6 um campo de pedras a 2 km ficava ralo). Pedrinha, folha seca, capim baixo e flor vão uma vez e meia mais longe que no desenho de sempre (180 e 300 m, ±25% por objeto), contando da câmera: o herói andar não troca nada na imagem.
- O que está tapado é decidido com a profundidade do quadro anterior: algo que aparece de repente atrás de um morro entra um quadro depois.

## 6. Grama

Hoje um setor de grama é desenhado inteiro se um pedaço dele aparece, com todas as lâminas de cada tufo a qualquer distância, e cada cópia ocupa 80 bytes.

- **Registro de 24 bytes** por tufo (giro e tamanho, altura e tipo, lugar, cor). O mesmo registro que a placa escolhe é o que a malha lê, sem montar matriz. A lista começa em 2 milhões de tufos e vai até 5,5 milhões, o maior buffer que toda placa com WebGPU aceita ler.
- **Os ladrilhos continuam saindo dos workers**, com os mesmos lugares e cores (`GrassTileSink`). A placa fica com as camadas de lâminas e flores; raios de luz seguem nos setores de sempre. Se faltar espaço, o ladrilho também segue.
- **O processador entrega só os blocos (128 tufos) dos ladrilhos na tela.** Daí a placa decide tufo a tufo.
- **Três versões da grama:** todas as lâminas a partir de 22 pixels de altura, metade a partir de 8 e um quarto abaixo disso, sempre em 3D e com lâminas mais largas na mesma medida, para cobrir a mesma área.
- **A partir de 90 m da câmera a grama já tem a cor do chão** (`GRASS_GROUND_MERGE`). Dali em diante, tufo com menos de 1,5 pixel não é desenhado: não muda a imagem.

## 7. Como conferir

- **Conta da placa contra a da CPU** (WebGPU sem placa): 5 mil objetos e 4,7 mil tufos, com as mesmas escolhas; nada visível some atrás de uma parede.
- **Mesmo lugar com `?desenho=placa` e `?desenho=normal`**, no chão, a 50, 200 e 600 m, de dia e de noite.
- **FPS e milissegundos da placa** só valem no PC do responsável: `Ctrl+Shift+P` no jogo, nos dois modos, no mesmo ponto.

- **Medido em WebGPU sem placa, na mata (x 5110, z 3720), a 50 m de altura e com o mundo carregado:** 43,7 milhões de triângulos no desenho de sempre e 5,6 milhões pela placa.

## 8. Etapas

1. **Árvores, plantas e pedras** (feito): todos os objetos da natureza em volta do herói e a região fixa inteira.
2. **Grama e flores do chão** (feito).
3. **Sombra, luz e acabamento** com o tempo que sobrar da placa.
