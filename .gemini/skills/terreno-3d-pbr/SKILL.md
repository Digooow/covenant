---
name: terreno-3d-pbr
description: Use antes de mexer no shader, na malha ou nas texturas do chão do mundo (/mundo/explorar), ou para criar camadas novas de terreno. Traz o manual de terreno realista (cavidade, channel packing, hex-tiling, mistura por altura, LOD, deslocamento) traduzido para Babylon.js, com o que já existe, o que é novo e quanto custa na GPU.
---

# Terreno 3D com relevo e alto desempenho (adaptado ao Covenant)

Origem: resumo técnico de um vídeo sobre terreno realista num motor próprio em DirectX 12/HLSL, com hex-tiling de Mikkelsen (2022), entregue pelo responsável em 2026-12-08. Aqui o manual foi traduzido para o Covenant: Babylon.js 9, WebGL2 (GLSL ES 3.00) com WebGPU como alvo futuro, o material atual por `MaterialPluginBase` e o orçamento do [doc 29](../../../docs/29-plano-desempenho-do-mundo-3d.md).

Esta skill **nunca** passa por cima de `AGENTS.md`, `docs/ARCHITECTURE.md`, da Regra Zero de UI nem da direção de arte (`arte-direcao-atlas`). Leia também:

- [references/shaders-glsl.md](references/shaders-glsl.md): trechos GLSL prontos (hex-tiling com `textureGrad`, normal girada de volta, mistura por altura, mip lock) e o equivalente WGSL.
- [references/gerar-texturas-na-hora.md](references/gerar-texturas-na-hora.md): como produzir camadas novas (Poly Haven CC0 em lote ou fal), com custo e licença.
- [scripts/cavidade_empacotar.py](scripts/cavidade_empacotar.py): cavidade em 8 direções + empacotamento em 2 imagens por camada.

## 1. Regra de governança (obrigatória)

Antes de propor ou alterar shader, malha ou pipeline de textura do terreno, escreva no PR ou na resposta:

1. **Por que essa abordagem?** Qual problema visual ou de desempenho ela resolve, com print antes × depois.
2. **Quanto custa?** Em números, por tier (`lite`, `balanced`, `ultra`):
   - leituras de textura por pixel (e por vértice, se houver deslocamento);
   - triângulos do terreno visíveis (hoje ~3,3 mil por pedaço perto, ~84 mil nos 5×5 pedaços);
   - memória de textura na GPU (MB);
   - em qual fatia do orçamento por quadro do doc 29 §8.1 o custo entra (desenho 3/4/5 ms na CPU; o tempo de GPU é medido à parte pelo `PerfHUD` do MEL-27).

Meta de quadro: **16,7 ms** a 60 FPS (6,9 ms a 144 Hz; 33 ms no `lite`, que mira 30 FPS). Sem medição antes × depois, a mudança não entra.

Nunca use ruído procedural puro (Perlin/Voronoi) como textura final de perto: ruído não tem "história física" (pedra rolada, lama rachada, folha acumulada). No Covenant o ruído decide **relevo e pesos de bioma**; a aparência vem de imagens.

## 2. O que o jogo tem hoje (2026-12-08)

| Peça                                                                                                                                                            | Onde                                                            | Estado                                                                                   |
| :-------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------- | :--------------------------------------------------------------------------------------- |
| 13 camadas (`grama`, `terra`, `rocha`, `areia`, `caminho`, `chao-pedras`, `cascalho`, `folhas`, `musgo`, `grama-seca`, `terra-rachada`, `lama`, `grama-flores`) | `world-terrain-layers.ts`                                       | Existe. Só **cor** (albedo); sem normal, altura nem rugosidade.                          |
| Um `RawTexture2DArray` RGBA8 com as 13 camadas, 1024 px (`lite`: 512), trilinear + anisotropia 8                                                                | `world-terrain-texture-array.ts`                                | Existe. WebP decodificado no navegador por `OffscreenCanvas`, **sem compressão de GPU**. |
| Material: `StandardMaterial` + `TerrainSplatPlugin` (`MaterialPluginBase`), especular preto, só GLSL                                                            | `world-terrain-splat.material.ts`                               | Existe. Look "pintado à mão" (opção B, escolhida pelo responsável).                      |
| Pesos por vértice em 3 atributos `vec4` (`splat`, `splatB`, `splatC`); `grama` = resto                                                                          | `world-terrain-surface.model.ts`, `world-biome-ground.model.ts` | Existe.                                                                                  |
| Anti-repetição: 2 escalas (perto + macro girada 37°, ×4,3)                                                                                                      | `terrainPlanar` no shader                                       | Existe. É mais barato e mais fraco que hex-tiling.                                       |
| Triplanar só na `rocha`                                                                                                                                         | `terrainLayerColor`                                             | Existe.                                                                                  |
| Mistura "por altura" falsa: peso × `pow(luminância + 0,35, 4)`                                                                                                  | `FRAGMENT_DIFFUSE`                                              | Existe. Usa o brilho da cor como altura.                                                 |
| Malha: grade 44×38 por pedaço (~69×60 m, célula ~1,6 m), normais analíticas na CPU, ordem de índices `(lower, lower+1, upper)`                                  | `world-terrain-surface.model.ts`                                | Existe. Gerada na thread principal (causa das travadas, doc 29 §2).                      |
| Horizonte: anéis LOD 4×4 e 16×16 pedaços, 16 células, saias                                                                                                     | `world-far-terrain(.model).ts`                                  | Existe. Alcance `lite` ~480 m, `balanced` ~1,9 km, `ultra` ~2,9 km.                      |
| Sombras: terreno **não projeta**; perto recebe (`balanced`/`ultra`), horizonte não recebe; `lite` sem sombras                                                   | `world-shadows.view.ts`, `world-chunk-streamer.ts`              | Existe. Já cumpre o corte 1 do §6.                                                       |
| Cavidade, channel packing, hex-tiling, mistura por altura real, deslocamento de vértice, PBR                                                                    | —                                                               | **Novo.**                                                                                |

## 3. Pipeline de assets (offline)

### 3.1. Fonte dos materiais

- Manual: scans de fotogrametria PBR CC0 (ex.: Poly Haven) com `Albedo`, `Normal`, `Roughness`, `Height`.
- **Conflito com a direção de arte:** a skill `arte-direcao-atlas` proíbe **texturas fotográficas** no jogo e o look atual é "pintado à mão". Por isso, no Covenant o scan entra como **estrutura** (altura, normal, rugosidade e cavidade, que não têm "cara de foto") e a **cor** é estilizada: posterizada/repintada na paleta ATLAS, ou gerada no estilo pintado e alinhada à altura do scan. Usar a cor fotográfica crua exige aprovação explícita do responsável (Regra Zero de UI) e passa pelo `arte-portao-de-qualidade`.
- **Conflito com PBR completo:** trocar `StandardMaterial` por `PBRMaterial` muda a iluminação de toda a cena e é redesign visual. Só com opções lado a lado e escolha do responsável. Alternativa barata que mantém o look: usar a normal e a rugosidade empacotadas no `TerrainSplatPlugin` atual (normal perturbada no difuso + brilho especular fraco controlado por rugosidade).

### 3.2. Cavidade pré-calculada

- `scripts/cavidade_empacotar.py`: para cada texel, 8 direções, passos 1, 2, 4, 8, 16, 32 texels, borda com _wrap_; grava `cor × cavidade`.
- **Custo em tempo real: zero** (é só a cor). Custo offline: ~0,7 s por camada de 1024² num PC comum (medido).
- **É o ganho mais barato do manual** e cabe já no pipeline de hoje: escurece frestas sem mudar o shader. Mesmo assim, troca a aparência das texturas, então segue a Regra Zero (antes × depois e OK do responsável).

### 3.3. Empacotamento em 2 texturas por camada

| Imagem         | Canais                                                                         | Espaço de cor |
| :------------- | :----------------------------------------------------------------------------- | :------------ |
| `<camada>_cor` | RGB = cor × cavidade, A livre (255)                                            | sRGB          |
| `<camada>_nar` | RG = normal XY (tangente; Z = `sqrt(1 − x² − y²)`), B = altura, A = rugosidade | linear        |

Adaptação ao Covenant: em vez de 2 arquivos por camada no shader, são **2 `Texture2DArray`** (cor e `nar`), cada um com as 13 camadas. O shader continua com 2 _samplers_.

Custo de memória (RGBA8 sem compressão, mipmaps +33%):

| Tier       |        Tamanho        | 1 array (13 camadas) | 2 arrays | Teto do doc 29 §8.2 |
| :--------- | :-------------------: | :------------------: | :------: | :-----------------: |
| `lite`     |          512          |        ~17 MB        |  ~35 MB  |       250 MB        |
| `balanced` |         1024          |        ~69 MB        | ~139 MB  |       600 MB        |
| `ultra`    | 2048 (alvo do doc 29) |       ~277 MB        | ~555 MB  |       1,5 GB        |

Cabe nos tetos, mas o `ultra` em 2048 sem compressão já come um terço do orçamento. KTX2/Basis reduziria ~4×; **verificar antes de prometer**: o carregador KTX2 do Babylon 9.38 não mostra suporte a array 2D, então o caminho provável é transcodificar no worker e subir os blocos comprimidos num `RawTexture2DArray` com formato comprimido.

Convenção da normal: escolher uma (sugestão: OpenGL, `nor_gl` do Poly Haven) e validar com luz rasante; se as pedras parecerem iluminadas por baixo, inverter o Y no shader, não na textura.

## 4. Shader: hex-tiling e mistura por altura

Código em [references/shaders-glsl.md](references/shaders-glsl.md). Resumo e adaptação:

- **Hex-tiling:** coordenada de mundo (metros) ÷ `tileMetres` da camada → grade triangular (eixos `(1, 0)` e `(0,5; √3/2)`), 3 pesos baricêntricos, `hash` por vértice dá deslocamento e ângulo; **girar em torno do próprio vértice**, nunca da origem.
- **Armadilha 1, mipmap:** derivadas `dFdx`/`dFdy` da UV **antes** da rotação, giradas por `R`, e `textureGrad`. GLSL ES 3.00 tem `textureGrad` para `sampler2DArray`; WGSL usa `textureSampleGrad`.
- **Armadilha 2, normal:** girar `normal.xy` de volta com `transpose(R)` antes de iluminar.
- **Mistura entre os 3 vértices:** `w = pow(bari, contraste) * exp(6 * altura)`, renormalizado. Nunca média linear.
- **Mistura entre camadas:** `nota = peso + altura * 0,6`; manter só as camadas perto da maior nota e renormalizar. Substitui o `pow(luminância…)` atual pela altura real do canal B.
- **Precisão:** o mundo tem vários km. Use `highp` (já é o padrão no WebGL2 de desktop; em celular declare explicitamente) e calcule a célula do hex com `floor` sobre `p / tileMetres`, nunca acumulando ângulos grandes.
- **Emenda do mundo (wrap):** no cliente a posição é contínua (as chaves de pedaço não são dobradas; o conteúdo é que se repete), então hex-tiling não cria costura. Use hash inteiro (`pcg2d`), estável longe da origem; `fract(sin(x))` perde precisão a quilômetros do centro. Se um dia houver _rebase_ de origem, o hash passa a usar a posição dobrada pelo tamanho do mapa.

Custo em leituras por pixel (estimativa, confirmar no `PerfHUD`):

| Variante                                            |  Por camada ativa  | Pixel típico (3 camadas) |
| :-------------------------------------------------- | :----------------: | :----------------------: |
| Hoje (perto + macro)                                | 2 (`rocha`: até 4) |            ~6            |
| Hex-tiling só cor                                   |    3 + 1 macro     |           ~12            |
| Hex-tiling cor + `nar` (2 arrays)                   |    6 + 1 macro     |           ~21            |
| Hex-tiling cor + `nar`, limitado às 2 maiores notas |       6 + 1        |           ~14            |

> **Atualização 2026-12-10 ([doc 30](../../../docs/30-guia-de-estilo-do-mundo.md) §5.2):** o padrão de anti-repetição em todos os tiers passou a ser a mistura de duas escalas guiada por ruído macro. Hex-tiling saiu do padrão (caro no navegador) e só volta como experimento medido no `ultra`.

Regras de corte por tier (referência, se o hex-tiling voltar):

- `lite` (GPU integrada fraca, 512 px): mantém as 2 escalas de hoje; no máximo cor com cavidade e a altura empacotada para a mistura. Sem hex-tiling.
- `balanced`: hex-tiling só até ~30 m da câmera (fora disso, 2 escalas); no máximo 2 camadas por pixel.
- `ultra`: hex-tiling com cor + `nar`, até 3 camadas por pixel.
- Sempre: escolher as camadas **antes** de amostrar (pela nota com a altura do mip mais baixo ou pelo peso do vértice), para não pagar 13 camadas.
- WebGPU: o plugin hoje declara só GLSL (`isCompatible` padrão). Para o `WebGPUEngine` (fase 6 do doc 29), escreva a versão WGSL em `getCustomCode(shaderType, shaderLanguage)` e sobrescreva `isCompatible`.

## 5. Geometria, LOD e deslocamento real

O manual usa blocos de 2×2 m com células de 2 cm perto (100×100 = 20 mil triângulos por bloco), 4 a 16 cm no meio e 50 cm longe, mais deslocamento no vertex shader com _mip lock_.

**Conflito com o Covenant: não cabe como está.**

- Num raio de 8 m (~200 m², ~50 blocos) seriam **~1 milhão de triângulos**, umas 12 vezes o terreno perto inteiro de hoje (~84 mil). Inviável no `lite` e no celular, pesado no `balanced`.
- A câmera do jogo (híbrida, alguns metros acima e atrás) quase não mostra relevo de 2 cm; normal + altura na mistura entregam a maior parte do efeito.
- O relevo grande (montanhas, cânions) já vem de `sampleSurfaceHeight` na CPU; o deslocamento seria só **micro-relevo visual**. Física (Havok) e servidor (`sampleSurfaceGround`) não o veem: amplitude máxima ~5 cm, senão pés afundam ou flutuam.
- O mundo aberto de vários km precisa do LOD de pedaço e dos anéis do horizonte que já existem; o deslocamento só vale num **anel de detalhe** perto do jogador.

Como adotar, se medido e aprovado:

- Só no `ultra` (talvez `balanced` em GPU dedicada): um anel de ~6 m em volta do jogador, células de **4 cm** (~5 mil triângulos por bloco, ~140 mil no total), uma única grade plana compartilhada e instanciada por bloco.
- Vertex shader: mesma função de hex-tiling + mistura, com `textureLod` e mip travado pelo espaçamento: `mipLod = log2(max(espacamentoCelula * resolucaoTextura / tileMetres, 1.0))`.
- **1 leitura por vértice** (canal B da `nar`), nunca 3 para diferenças finitas; a normal vem do RG da mesma leitura.
- Nunca células menores que 2 cm (quads 2×2 da GPU desperdiçam _lanes_).
- Depende do MEL-26 fase 3 (geração fora da thread principal). Antes disso, qualquer malha nova agrava as travadas.

## 6. Blender → Babylon (coordenadas e winding)

- Blender: Z para cima, mão direita. Babylon: Y para cima, mão esquerda por padrão. A cena do mundo usa o padrão (mão esquerda); a do estúdio de personagem usa `useRightHandedSystem = true`.
- Modelos `.glb` exportados do Blender (Draco, `blender-export-pipelines`) já chegam convertidos pelo carregador glTF do Babylon. Não inverta nada à mão.
- Malhas montadas no código (terreno, saias, horizonte) precisam de índices na ordem que o Babylon não descarta. No terreno a ordem certa é `(lower, lower + 1, upper)`; inverter vira chão invisível visto de cima. Se for preciso, troque para `(0, 2, 1)` e confira `sideOrientation`/`backFaceCulling` no material, com teste de spec.

## 7. Checklist dos 4 cortes de desempenho

| Corte                               | Covenant hoje                                                                                                                              |
| :---------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Terreno não projeta sombra       | **Já cumprido**: nenhum pedaço é `addShadowCaster`. Manter.                                                                                |
| 2. 1 leitura de textura por vértice | Não se aplica (sem deslocamento). Na CPU, o doc 29 fase 2 troca as 4 amostras extras de inclinação por vizinhos da grade: mesmo princípio. |
| 3. Reflexo caro só em poças         | Não há reflexos hoje. Se o pântano ganhar poças, reflexo atrás de `if (rugosidade < limiarPoca)`, só no `ultra`.                           |
| 4. Espaçamento mínimo de 2 cm       | Não se aplica hoje (célula ~1,6 m). Vale para o anel de detalhe (§5).                                                                      |

Ordem para atacar o visual do chão, do mais barato ao mais caro: cavidade na cor (custo zero) → altura real na mistura entre camadas (+1 array) → normal + rugosidade no difuso → hex-tiling por tier → anel de deslocamento no `ultra`. Cada passo é um PR pequeno, com spec, antes × depois a 1440×900 e 375×812 e números do `PerfHUD`.
