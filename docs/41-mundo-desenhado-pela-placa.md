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
- **`gpu-cull.wgsl.ts`** e **`gpu-cull.pass.ts`**: escolher, arrumar e gravar.
- **`gpu-level.model.ts`** e **`gpu-scene-catalog.ts`**: as versões de cada modelo e o tamanho na tela em que cada uma entra. `gpu-nature-levels.ts` carrega as versões que os lotes não usam (`-lite`, `-far` com mais folhas) e `gpu-light-levels.view.ts` monta as cascas do doc 40.
- **`gpu-scene-draws.view.ts`**: uma malha do Babylon por versão, com os números de desenho escritos pela placa. `gpu-visible-slots.util.ts` deixa de fora as que com certeza estão vazias.
- **`gpu-frame-target.view.ts`** e **`gpu-depth-pyramid.ts`**: o quadro é desenhado num alvo próprio com 4 amostras (bordas lisas) e a profundidade dele vira a pirâmide que diz o que está tapado.

O antigo `world-gpu-cull.compute.ts` (MEL-97), que nunca foi ligado ao jogo, saiu: esta escolha faz o mesmo e mais.

## 5. Regras da versão

- Uma versão vale enquanto o objeto tem na tela pelo menos `raiz(triângulos / (0,8 × 0,55))` pixels de altura: a malha sempre tem perto de um triângulo por pixel, em qualquer resolução e zoom.
- O cartaz de planta (6 triângulos) só entra abaixo de 14 pixels de altura, a versão `-far` das plantas (~120 triângulos) abaixo de 18, e a casca lisa das árvores abaixo de 20: acima disso ainda se veem as folhas.
- Cada objeto troca num tamanho próprio (±8%), para a troca não formar um anel.
- Pedra com menos de 0,6 pixel não é desenhada. Pedrinha, folha seca, capim baixo e flor seguem com o alcance de hoje (180 e 300 m).
- O que está tapado é decidido com a profundidade do quadro anterior: algo que aparece de repente atrás de um morro entra um quadro depois.

## 6. Etapas

1. **Árvores, plantas e pedras** (feito): todos os objetos da natureza em volta do herói e a região fixa inteira.
2. **Grama** no mesmo caminho.
3. **Sombra, luz e acabamento** com o tempo que sobrar da placa.
