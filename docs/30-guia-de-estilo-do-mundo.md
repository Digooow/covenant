# 30 — Guia de Estilo do Mundo: "Pintado com Relevo"

> **Status:** direção aprovada pelo responsável em 2026-12-10 (opção **B · Pintado com relevo**, escolhida entre A · Pintado simples, B e C · Semi-realista PBR). Vale para tudo que compõe o mundo aberto (`/mundo/explorar`): texturas de chão, árvores, arbustos, plantas, rochas e, depois, construções e props de bioma. Personagens seguem o kit humano low-poly de proporção humana (não chibi) e as regras de personagem; este guia garante que o cenário converse com eles.
>
> Este guia **não** passa por cima de [`AGENTS.md`](../AGENTS.md), [`ARCHITECTURE.md`](ARCHITECTURE.md), da Regra Zero de UI nem das skills `arte-direcao-atlas` e `arte-portao-de-qualidade`. Para o shader e a malha do chão, a fonte técnica é a skill `terreno-3d-pbr`; para o orçamento por quadro, o [doc 29](29-plano-desempenho-do-mundo-3d.md).

---

## 1. Por que este guia existe

Hoje o mundo mistura três estilos: chão **pintado à mão** (13 camadas `tex_terreno_*`), árvores e pedras de um pacote **low-poly facetado** temporário e personagens humanos de **proporção real**. Antes de produzir assets novos com IA (modelos 3D e texturas), tudo precisa sair da mesma "mão". A regra de ouro:

> **Forma estilizada e legível, cor pintada à mão, relevo leve de verdade.** Formas grandes e agrupadas (copas em tufos, rochas em blocos chanfrados), luz e oclusão pintadas na cor, e um pouco de normal/altura para o volume reagir à luz do jogo. Nada de foto crua, nada de facetado chapado, nada de PBR realista completo.

Alvo de qualidade: a folha de referência de natureza estilizada já aprovada pelo responsável (copas em tufos com degradê, tronco torcido com musgo, rochas com musgo no topo, grama com flores).

---

**Ordem de produção (responsável, 2026-12-10):** primeiro **só o chão** (flores, arbustos, folhas, ervas daninhas, ervas, grama, cogumelos, plantas de pântano e as texturas do solo). **Árvores e rochas vêm depois e são modulares**, como os personagens: feitas em pedaços (troncos, galhos, copas, blocos) montados por script, para ter uma variedade enorme de formas e tamanhos a partir de poucas peças geradas.

## 2. Os 10 mandamentos do cenário

1. **Silhueta primeiro:** cada objeto é reconhecível em preto sólido a 64 px. Copas em 3–7 tufos grandes, nunca uma bola lisa nem centenas de folhas soltas.
2. **Formas chanfradas:** rochas e madeira com quinas chanfradas (nada de cubo com aresta viva de 90°, nada de esfera lisa).
3. **Cor pintada, não fotografada:** albedo com pinceladas largas, degradê de baixo (escuro, frio) para cima (claro, quente) e oclusão pintada nas frestas. Proibido textura fotográfica crua (scan entra só como estrutura: altura/normal).
4. **Relevo leve:** cada material tem normal e altura suaves, empacotadas (ver §5). O relevo reforça a pintura; não cria micro-detalhe realista.
5. **Luz única:** chave quente do alto à esquerda (`sol #ffe5b4`), preenchimento/rim frio (`rim-frio #7fa8e0`), sombras puxando para o frio. A pintura do albedo não pode brigar com essa direção (sombra pintada no lado direito/baixo).
6. **Paleta ATLAS por bioma (§3):** a cor dominante de cada material cai nas famílias ATLAS do bioma. Sem `#000`/`#FFF`. O degradê fino entre degraus é livre (como já decidido para as texturas de personagem e do chão); cor fora das famílias não entra.
7. **Contorno:** sem contorno nos props de cenário (testado e invisível na câmera do jogo). Contorno `tinta #16121c` fica para personagens, interativos (baú, recurso coletável, NPC) e destaque de seleção.
8. **Escala real (§6):** 1 unidade = 1 m, pivô na base, tamanho conferido ao lado de um humano de 1,8 m.
9. **Orçamento por perfil (§4):** o asset nasce no teto do `ultra` e sai com LODs e texturas para `balanced`, celular e `lite`; nenhum entra sem a cadeia completa.
10. **Portão e manifesto:** todo asset passa pelo `arte-portao-de-qualidade`, pelo `blender-asset-qa`, entra no `asset-manifest.json` com origem e licença, e passa no `npm run assets:gate`.

---

## 3. Paleta por bioma

Somente famílias da paleta ATLAS (`scripts/blender/atlas-palette.json`). Degraus contados de 1 (escuro) a 4 (claro).

| Bioma            | Base (dominante)   | Apoio              | Acento                    | Observação                                          |
| :--------------- | :----------------- | :----------------- | :------------------------ | :-------------------------------------------------- |
| Campo / bosque   | folha 2–3          | musgo 2, madeira 2 | âmbar 3 (flores)          | Verde vivo e quente; o bioma "cartão-postal".       |
| Floresta fechada | folha 1, musgo 1   | terra 2, madeira 1 | rubi 2 / âmbar 2 (outono) | Mais escura e fria; copa interna em folha 1.        |
| Campo florido    | folha 3            | linho 3            | âmbar 3, rubi 4, safira 3 | Acentos pequenos (≤ 15% da área).                   |
| Pântano          | musgo 1            | água 1, terra 1    | musgo 3 (juncos)          | Saturação baixa; água turquesa sai do jogo.         |
| Pedreira         | pedra 1–3          | terra 3            | musgo 2 (topo das rochas) | Musgo sempre por cima (luz de cima).                |
| Deserto          | âmbar 4, linho 2   | terra 3            | latão 3                   | Sem verde além de arbustos secos (musgo 3).         |
| Capim alto       | latão 2–3          | âmbar 3            | musgo 3                   | Ponta clara, base escura.                           |
| Vulcânico        | ardósia 4, ferro 2 | pedra 1            | rubi 2, âmbar 2 (brasa)   | Brasa só em frestas; nunca área grande de vermelho. |

Prancha visual das 3 direções e destas paletas: arquivo `estilo-mundo/opcoes-direcao-de-estilo.jpg` nos arquivos do projeto.

---

## 4. Orçamento por classe de asset e por perfil gráfico

### 4.0. Princípio: leve e barato agora, original guardado para remaster

Instruções do responsável (2026-12-10):

- **A versão web é a mais leve:** jogar sem um PC forte e fazer tarefas mais simples. No navegador entra **só o que roda bem**, do `lite` ao `ultra`, medido no `PerfHUD` (MEL-27) nos perfis P1–P4 e M1 do [doc 29](29-plano-desempenho-do-mundo-3d.md).
- **Economia de créditos vem primeiro:** cenário (natureza, rochas, props, construções) é produzido do jeito mais barato que atinja a qualidade da prévia aprovada. Nada de texturas 4K, 8K ou passes extras de textura pagos no começo.
- **Original guardado = remaster futuro barato:** o arquivo que sai da IA (malha densa e textura como vieram, sem nenhum gasto extra) fica em `art-source/<bioma>/<objeto>/`, fora do git e do jogo web. Quando o projeto crescer (cliente de PC, gráficos melhores), as versões maiores saem desse original no Blender, sem gerar de novo.
- **Cada asset sai do Blender com a cadeia web desde o primeiro dia:** LOD0 (`ultra` web), LOD1 (`balanced` e celular), LOD2 (`lite`) e, nas árvores, impostor. Nada de refazer asset quando o jogo for para celular.
- O jogo web escolhe o LOD e a textura pelo tier (`QualityStore`). Se a medição mostrar que o teto do `ultra` não roda bem, o `ultra` usa o LOD do `balanced`.
- **Personagens são a exceção:** malha modular (trocar equipamento, cabelo, elmo, capacete, roupa) com motor de malha em quads e peças separadas. Só eles têm esse custo maior; o guia de personagem trata disso.

### 4.1. Triângulos por perfil

| Classe                      | `ultra` web (LOD0, teto) | `balanced` e celular (LOD1) | `lite` (LOD2) | Longe (todos)         |
| :-------------------------- | :----------------------: | :-------------------------: | :-----------: | :-------------------- |
| Árvore Tripo (14 espécies)  |          14.000          |            6.500            |     2.400     | `balanced`/`lite` + fade |
| Árvore grande (legado kit)  |          6.000           |            2.500            |     1.000     | impostor (cartão)     |
| Pinheiro                    |          4.500           |            1.800            |      800      | impostor              |
| Arbusto                     |          3.000           |            1.200            |      400      | some                |
| Rocha média (até 1,2 m)     |          1.500           |             800             |      300      | LOD2                |
| Rochedo (3–5 m)             |          4.000           |            1.500            |      600      | LOD2                |
| Tufo de flores (4–5 flores) |          1.500           |             600             | 200 (cartão)  | some / chão pintado |
| Tufo de grama               |          1.000           |             400             | 150 (cartão)  | some / chão pintado |
| Folhas, gravetos, cogumelo  |          1.000           |             500             |      200      | some                |
| Prop de vila (baú, móvel)   |          3.000           |            1.500            |      600      | LOD2                |
| Construção (peça modular)   |          8.000           |            4.000            |     1.500     | LOD2 / impostor     |

Personagens seguem o orçamento próprio do kit humano (hoje ~4,5 mil perto e ~1,8 mil longe); personagens são os únicos com malha modular (equipamento, cabelo, elmo, roupa trocáveis) e custo maior de produção; a faixa de 4.000–8.000 triângulos fica **a decidir** no guia de personagem, porque mexe no kit atual.

### 4.2. Densidade e alcance das instâncias por perfil

| Item                                    |   `ultra`   | `balanced` e celular |   `lite`   |
| :-------------------------------------- | :---------: | :------------------: | :--------: |
| Raio de grama perto (`near`, com `turf`) |    52 m     |         40 m         |    24 m    |
| Raio de grama média (`far`, com `turf`) |    145 m    |        105 m         |    52 m    |
| Raio de grama horizonte (`horizon`)     |    245 m    |        175 m         |    85 m    |
| Densidade de grama/flores (tufos/m²)    |  16 / 3,22  |      12 / 2,38       |  8 / 1,26  |
| Raio do LOD0/LOD1 das árvores e rochas  | 60 m (`balanced` LOD) | 40 m (`lite` LOD) | 25 m (`lite`) |
| Triângulos de cenário na tela (meta)    |   ≤ 6 mi    |       ≤ 2,5 mi       |  ≤ 0,8 mi  |

Além do raio, o chão pintado com as cores do bioma e a neblina assumem. Os números da última linha são metas iniciais, a confirmar no `PerfHUD` (MEL-27) nos perfis P1–P4 e M1.

### 4.3. Texturas por perfil

| Uso                                  |              `ultra` web               | `balanced` | celular | `lite` |
| :----------------------------------- | :------------------------------------: | :--------: | :-----: | :----: |
| Árvore Tripo (`env_tree_tripo`)      |                 1024² (q92)            | 1024² (q88) | 1024² (q88) | 512² (q84) |
| Prop, rocha, planta (por objeto)     |                 1024²                  |    512²    |  512²   |  256²  |
| Atlas de kit de bioma                |                 1024²                  |   1024²    |  1024²  |  512²  |
| Terreno (por camada) e _trim sheets_ | 1024² (2048² só no remaster, com KTX2) |   512²    |  512²   |  512²  |

Formato: `.glb` com Draco; texturas `.ktx2` (Basis Universal) assim que o carregamento KTX2 estiver ligado (§5.6), WebP até lá. O celular usa a malha do `balanced` com teto de memória menor (≤ 800 MB na aba, doc 29 §7.1).

### 4.4. Memória de vídeo

Estimativa RGBA8 com mipmaps (+33%) e, entre parênteses, com KTX2 (~4–6× menor na GPU).

| Item                                                      | `lite`           | `balanced`        | `ultra`           |
| :-------------------------------------------------------- | :--------------- | :---------------- | :---------------- |
| 8 kits de bioma (atlas cor + `nar` ½)                     | ~14 MB (~3)      | ~56 MB (~12)      | ~56 MB (~12)      |
| Chão: 13 camadas cor + `nar`                              | ~35 MB (~8)      | ~139 MB (~30)     | ~139 MB (~30)     |
| **Total do cenário**                                      | **~49 MB (~11)** | **~195 MB (~42)** | **~195 MB (~42)** |
| Teto do [doc 29 §8.2](29-plano-desempenho-do-mundo-3d.md) | 250 MB           | 600 MB            | 1,5 GB            |

No começo o `ultra` web ganha em malha (LOD0) e alcance, não em textura: as texturas param em 1024². Texturas 2048² entram só num remaster futuro, gerado a partir dos originais guardados e com KTX2 (MEL-28) — com elas o cenário iria a ~775 MB sem compressão.

Comparação com o que foi descartado: PBR completo por objeto (cor + normal + ORM 1024²) custaria ~17 MB **por objeto** sem compressão, por isso a opção C ficou de fora.

---

## 5. Texturas: o que aplicamos das técnicas de jogos AAA

Resumo técnico do vídeo de texturas e do plano de adaptação ao navegador enviados pelo responsável (2026-12-10), filtrado para o que cabe no Covenant (o vídeo testou cenas offline em motores de desktop, onde 165 MB de textura passam despercebidos; aqui não). O detalhe de shader está na skill `terreno-3d-pbr`.

### 5.1. O pacote de cada material: 2 imagens, não 4

| Imagem       | Canais                                              | Espaço |
| :----------- | :-------------------------------------------------- | :----- |
| `<nome>_cor` | RGB = cor pintada × cavidade                        | sRGB   |
| `<nome>_nar` | RG = normal XY (OpenGL), B = altura, A = rugosidade | linear |

Isso entrega os 4 mapas do PBR (albedo, normal, altura, rugosidade) em 2 leituras, metade da memória de 4 arquivos. O material continua sendo `StandardMaterial` com plugin (a luz do mundo não muda); a normal entra no difuso e a rugosidade controla um brilho especular fraco. **Trocar para `PBRMaterial` em toda a cena não faz parte desta direção.**

### 5.2. Chão e repetição

- **Gerar já sem emenda e com luz uniforme:** nada de um lado mais claro (vira listra ao repetir). A geração por IA usa modelo de _tiling_; antes de entrar, conferir em grade 3×3.
- **Cavidade pintada na cor:** custo zero em tempo real (script `cavidade_empacotar.py` da skill `terreno-3d-pbr`).
- **Anti-repetição barata (padrão em todos os tiers):** mistura de duas escalas da mesma camada guiada por um **ruído macro** (mapa de ruído pequeno ou ruído no shader), mais variação larga de brilho/cor. Hoje o plugin já tem as 2 escalas (perto + macro girada); falta o ruído macro decidir a mistura. **Hex-tiling fica fora do padrão** (caro demais para o navegador; 3 leituras por camada). Só pode voltar como experimento no `ultra`, medido no `PerfHUD`, e nunca em padrões alinhados (calçamento, tijolo, telha). Isto substitui a sugestão de hex-tiling por tier da skill `terreno-3d-pbr`.
- **Mistura por altura real:** a altura do canal B decide onde a terra aparece entre as pedras, no lugar do truque atual pela luminância.
- **Mipmaps sempre ligados** (trilinear + anisotropia), para não cintilar de longe.

### 5.3. Rochas e malhas orgânicas

Rochas vindas da IA chegam com UV ruim. Regra: **rocha usa projeção triplanar** com as mesmas camadas do chão (`rocha`, `musgo`, `chao-pedras`), com musgo escolhido pela normal para cima. Assim a rocha e o chão do bioma ficam com a mesma pintura e não é preciso abrir UV. A textura própria do modelo serve só como máscara/variação, se servir.

### 5.4. Props, desgaste de quina e _trim sheets_

- **Props (baú, móvel, arma, cerca):** Smart UV Project no Blender e bake da textura da IA para uma imagem limpa de 1024² (reduzida para 512² e 256² nos perfis menores, §4.3), ou remapeamento direto na _trim sheet_ quando for madeira/metal.
- **Máscara de quina/curvatura** gerada por script no Blender: quinas levemente mais claras, frestas mais escuras (oclusão). Vai na cor (custo zero) ou num canal livre lido pelo material de prop. É o que faz o modelo "saltar" com luz simples.
- **Trim sheets para construções e vilas:** 1 ou 2 imagens 1024² com faixas de madeira, pedra, telhado, metal e reboco (conceito por IA, ajuste num editor de imagem, `_cor` + `_nar`). As UVs das casas, cercas, pontes e muros são mapeadas sobre as faixas, então dezenas de estruturas dividem o mesmo material e podem ser desenhadas juntas.
- **Decals** (escorrido, umidade na base, rachadura) só em construções, posicionados por script.

### 5.5. Destaques que pedem mais (seletivos)

| Técnica                                                                      | Onde e como                                                                                                                                                                                                                                                         |
| :--------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Parallax Occlusion (`useParallax` + `useParallaxOcclusion` do `PBRMaterial`) | Só em superfícies de destaque (calçamento de pedra, muro de tijolo, ruínas), texturas 512² ou 1024², `balanced`/`ultra`. Usa `PBRMaterial` só nesses materiais, calibrado para casar com a luz do `StandardMaterial` do resto da cena (antes × depois obrigatório). |
| _Interior mapping_ ("quartos falsos")                                        | Janelas das construções das vilas: plano liso com shader que simula o cômodo. Entra junto com as vilas, não com a natureza.                                                                                                                                         |
| Deslocamento de vértice no chão                                              | Só como anel de ~6 m no `ultra` (skill `terreno-3d-pbr` §5), agora liberado após a conclusão do `MEL-26`.                                                                                                                                                                       |
| Bibliotecas de scan prontas                                                  | Visual fotográfico e genérico; só como estrutura de altura/normal.                                                                                                                                                                                                  |

### 5.6. KTX2 (Basis Universal)

Texturas de produção devem ir para `.ktx2`: ficam compactadas na própria placa de vídeo e baixam mais rápido. Como fazer no Covenant, sem quebrar o que existe:

- **Modelos `.glb`:** texturas internas em KTX2 pela extensão `KHR_texture_basisu` (o carregador glTF do Babylon suporta), com o transcodificador servido em `public/assets` como já é feito com o Draco (`scripts/sync-draco-assets.mjs`).
- **Chão (`Texture2DArray`):** o carregador KTX2 do Babylon não monta array 2D; o caminho é transcodificar no worker e subir os blocos num `RawTexture2DArray` comprimido (MEL-28). Até lá o chão continua em WebP.
- Normal e `nar` usam o modo UASTC (qualidade); cor pode usar ETC1S (menor). Verificar a qualidade com antes × depois antes de trocar.

## 6. Escala e pivô

> **Escala real aprovada (2026-12-19):** o responsável aprovou alturas reais por espécie e idade, com densidade e colisão novas, em [escala-real-da-natureza.md](design-de-jogo/escala-real-da-natureza.md). A coluna "Meta aprovada" vale para assets e código novos; a coluna "Hoje no código" mostra o que o jogo usa até o `MEL-44`.

| Objeto                | Hoje no código | Meta aprovada | Classe ATLAS |
| :-------------------- | :------------: | :-----------: | :----------: |
| Humano (referência)   |     1,8 m      |     1,8 m     |      M       |
| Tufo de grama / flor  |   0,3–0,6 m    |   0,1–0,9 m   |      XS      |
| Arbusto               |   0,8–1,5 m    |   0,5–4 m     |    S–XL      |
| Rocha pequena / média | 0,4 m / 1,2 m  | 0,4 m / 1,2 m |    XS / M    |
| Rochedo               |     3–5 m      |     3–5 m     |    XL–XXL    |
| Árvore de sub-bosque  |       —        |    4–14 m     |   Colossal–Titânica |
| Árvore de dossel      |   5,6–13,7 m   |   16–30 m     |   Titânica (nova) |
| Pinheiro              |   9,2–13,8 m   |   18–30 m     |   Titânica (nova) |
| Emergente (rara)      |       —        |   32–45 m     |   Titânica (nova) |

A classe Titânica (até 45 m) ainda precisa entrar em `scripts/blender/atlas-palette.json` e no addon do Blender; hoje a maior é Colossal (7,75 m).

- Pivô no centro da base, apoiado em Y = 0; frente em −Z depois da importação no Babylon; escala aplicada no Blender (1,0).
- Variação no jogo: escala aleatória de ±15% e giro em Y livre. Nunca escalar uma rocha média para virar rochedo (a textura estica e a silhueta denuncia).

---

## 7. Nomes de arquivo

```text
apps/web/public/assets/game/models/env/<bioma>/env_<bioma>_<objeto>-<variante>.glb
apps/web/public/assets/game/textures/env/tex_env_<bioma>_cor.webp
apps/web/public/assets/game/textures/env/tex_env_<bioma>_nar.webp
apps/web/public/assets/game/textures/terrain/tex_terreno_<camada>.webp      (cor, como hoje)
apps/web/public/assets/game/textures/terrain/tex_terreno_<camada>_nar.webp  (novo)
```

Exemplos: `env_floresta_arvore-carvalho-a.glb`, `env_pedreira_rochedo-b.glb`, `env_campo_tufo-flores-a.glb`. Minúsculas, sem acento, hífen dentro do nome e `_` entre partes. Os arquivos originais da IA (sem otimizar) ficam em `art-source/` (fora do git).

---

## 8. Regras do pipeline (instruções do responsável, 2026-12-10)

### 8.1. Prévia antes de gastar

- **Toda peça tem prévia visual aprovada antes de gastar crédito.** A prévia é uma imagem 2D do objeto isolado (fundo branco, sem base de terra) no estilo deste guia.
- Fonte preferida da prévia: o app do Gemini do responsável (sem custo extra), com os prompts escritos aqui no padrão da skill `arte-prompts-ia`. Imagens pagas no fal só com pedido explícito; o responsável acha caro para volume (≈ US$ 0,15 por imagem no nano banana).
- Prompts sempre no estilo "pintado com relevo" (_stylized hand-painted, soft painted shading, chunky readable shapes_). Prompts com _realistic_ ou foto-realismo ficam fora: conflitam com a direção aprovada.

### 8.2. Tripo (assinatura do responsável)

| Motor              |    Créditos    | Malha                              | Uso no Covenant                                                                                     |
| :----------------- | :------------: | :--------------------------------- | :-------------------------------------------------------------------------------------------------- |
| H3.0 – Equilibrado |       15       | triângulos densos                  | **Padrão do cenário** (árvore, rocha, flor, arbusto, prop): o Blender reduz e faz os LODs de graça. |
| P1.0 – Rápido      |       35       | triângulos, 500–20.000             | Só se o H3.0 sair ruim para aquela peça (folhagem fina, por exemplo).                               |
| P2.0 – Malha Smart |      100       | quads, 500–25.000, peças separadas | Só personagens modulares e criaturas (fora deste guia).                                             |
| H2.5               |       15       | triângulos densos, formas moles    | Não usar: mesmo preço do H3.0 com menos qualidade.                                                  |
| H3.1               |       30       | triângulos densos, quinas nítidas  | Construções de destaque, se o H3.0 não segurar as quinas.                                           |
| H3.5 (prévia)      | 70 (140 cheio) | até 5 milhões                      | Só monumento único, com OK específico.                                                              |

- **Número de gerações sempre 1.** Nunca Textura 8K, 4K ou passes extras de textura pagos no cenário. Privacidade ligada (modelos fora da galeria pública).
- Custo de referência do cenário: ~15 créditos por modelo (H3.0); com o saldo de ~3.130 créditos, cerca de 200 modelos base, que viram milhares de variações pelo §8.3. Conferir na tela se "geometria + textura" muda o preço antes de rodar.
- **Um objeto isolado por geração**, fundo branco, sem base de terra, sem vaso. Nunca uma cena inteira.
- Os testes grátis do Studio só valem clicando na interface web; chamadas pelo MCP gastam do saldo.
- O Tripo **não** faz chão: pele do terreno é textura 2D sem emenda (editor de imagem, Blender ou IA de imagem). O Tripo só faz o que fica **sobre** o chão (pedras, arbustos, flores, tufos, folhas, gravetos).

### 8.3. Milhares de variações sem gerar milhares de modelos

O mundo precisa de milhares de plantas e árvores diferentes entre si. Isso sai de **poucos modelos base + variação por código**, não de uma geração por planta:

- Gerar a flor/folhagem em cor clara e aplicar **tint por instância** (`ThinInstances` com buffer de cor) a partir da paleta do bioma (§3): um modelo vira tulipas rosa, lilás, salmão e amarelas.
- Rotação Y livre, escala 0,7×–1,3×, inclinação leve e fase de vento diferente por instância.
- Tufos montados no Blender (4–5 cópias giradas num `.glb`), para cada instância já colocar um grupo.
- Montagem por partes (_kitbash_): troncos, copas e galhos combinados por script geram árvores diferentes do mesmo kit.
- Instâncias 3D apenas dentro dos raios configurados por perfil em §4.2 (`near` `52 / 40 / 24 m`, `far` `145 / 105 / 52 m`, `horizon` `245 / 175 / 85 m`); além disso, a textura do chão pintada com as cores do bioma e a neblina assumem.

### 8.4. Grama, flores e sub-bosque feitos por código (implementado)

Grama e florzinha não vêm do Tripo. O tapete que cobre o chão é gerado no navegador, de graça, a partir das camadas do chão e dos biomas:

- [`world-ground-cover.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-ground-cover.model.ts) lê, a cada 2 m, quanto de grama, grama seca, flores e samambaia o bioma pede (tabela de ecologia em [`catalogo-de-relevo-e-estruturas.md`](design-de-jogo/catalogo-de-relevo-e-estruturas.md) §1.1) e só cobre chão de terra (nada de grama em rocha, areia, cascalho ou trilha), e define os perfis (`near` `52 / 40 / 24 m`, `far` `145 / 105 / 52 m`, `horizon` `245 / 175 / 85 m`, `CROSSFADE_M: 14`, tufos por m² `16 / 12 / 8`, flores por m² `3,22 / 2,38 / 1,26` e lâminas por tufo `12 / 10 / 8` no `ultra` / `balanced` / `lite`).
- [`world-grass-scatter.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass-scatter.model.ts) (com `buildTileSurfaceData` extraído em [`world-grass-batch.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass-batch.model.ts)) espalha tufos altos, camada rasteira **`turf`** sobre todo solo verde (`lush + dry + bare * 0,85` para tampar buracos quando a câmera olha de cima), flores e samambaias (`expoente 1,35`) em blocos de 8 m, com altura do chão interpolada, giro, escala e tom por instância determinísticos.
- [`world-botanical-primitives.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-botanical-primitives.model.ts) e [`world-grass-geometry.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass-geometry.model.ts) montam lâminas largas arqueadas com base preenchida, a malha `lowTurfGeometry` (folhas curvas e tufos baixos abertos), flores 3D com pétalas côncavas, caules cruzados e rosetas basais, samambaia de 9 frondes e o raio de sol.
- [`world-grass.material.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass.material.ts) aplica oclusão de raiz (`0,52`), brilho solar nas pontas, iluminação real pelas normais nas pétalas, grama parada (sem animação própria; o futuro sistema de vento dobra as pontas pelo gancho `setGrassWindBend`, uniform `windBend`) e **jitter radial determinístico de 18 m** por tufo no vértice somado à transição suave `vEdge` rumo à cor sincronizada do tapete (`world-terrain-splat.material.ts`), dissolvendo o anel circular de renderização sem corte seco.
- [`world-grass-field.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass-field.view.ts) (com o controle de blocos e setores em [`world-grass-field.state.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass-field.state.ts)) e [`world-grass-rings.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass-rings.view.ts) aquecem `32 m` iniciais (`PRIME_RADIUS_M`), aplicam lotes com `ThinInstances` nos 3 anéis (`near` em blocos de 8 m com `turf`, `far` em blocos de `24 m` com `turf`, e `horizon` em setores de `32 m` via [`world-grass-sectors.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass-sectors.view.ts)).
- Grama de perto (anel `close`, `CLOSE_GRASS_PROFILES` em [`world-ground-cover.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-ground-cover.model.ts)): com o zoom perto, lâminas com metade da largura e `72%` da altura, `34 / 26 / 18` tufos por m² (`ultra` / `balanced` / `lite`), medidas pela distância da câmera (`CAMERA_FADE`): somem a `12 / 9 / 6 m` dela, e a grama comum some no mesmo trecho (`cameraFade`). Com o zoom longe, só a grama comum aparece. Paletas de cor e medidas das plantas ficam em `world-grass-palettes.data.json` e `world-ground-plants.data.json`. As árvores ficam paradas até o vento chegar nelas (`FOLIAGE_WIND.AMPLITUDE_M: 0`).
- Grama rasteira por baixo (`lawnMat`, em [`world-ground-weeds.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-ground-weeds.model.ts)): no anel `near`, uma camada densa de grama baixinha e larga (`lowTurfGeometry(12, 1,3)`, `2,4×` a densidade do `turf`, tons mais escuros) forra o chão sob os tufos para fechar os buracos.
- Matinhos rasteiros ([`world-ground-weeds.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-ground-weeds.model.ts)): no anel `near`, touceiras de trevo (`clover`, 7 trios de folhas deitadas) e folhagem baixa (`weeds`, roseta de folhas largas, raminhos e uma florzinha amarela) forram o chão entre os tufos, `3,2 / 2,4 / 1,2` por m² (`ultra` / `balanced` / `lite`), em manchas de ~3 m que alternam trevo e folhagem, só em solo verde (nada no deserto, na pedreira ou no vulcânico). Usam material próprio com vento contido (`STIFF_SWAY`) e somem a `75%` do raio do anel. Tufos, `turf` e matinhos são distribuídos por amostragem estratificada (cada instância numa subcélula), sem os aglomerados e clareiras do sorteio livre, e as lâminas ficaram mais largas (`0,021–0,035 m`).
- Ervas em colônias ([`world-ground-herbs.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-ground-herbs.model.ts)): no anel `near`, capim com espiga (`seedGrass`, até ~0,8 m, espiga dourada, palha, oliva ou bronze, mais no seco) e erva de folha larga (`broadleaf`, folhas arqueadas verde-escuras, vivas, amareladas ou avermelhadas, mais no úmido e na mata), em colônias de ~9 m. Trevo e folhagem baixa também variam de cor por manchas, com trevo bronze raro.
- Variedade do gramado ([`world-grass-variety.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass-variety.model.ts)): altura e cor seguem manchas de ruído em duas oitavas, não ondas regulares. A altura mistura gramado baixo e capim alto (manchas de ~21 m, detalhe de ~6 m, mais alto no seco e na floresta), cada tufo varia `0,72–1,28×` e `6%` saem `1,55×` mais altos. A cor anda entre verde-escuro azulado, verde vivo e verde-amarelado (manchas de ~15 m), puxa para oliva (~27 m) e para palha (~19 m e no bioma seco), com lâminas soltas de palha (5%), folha queimada (3%), avermelhada (3%) e ponta arroxeada (2%).
- Flores e plantas ([`world-flower-species.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-flower-species.model.ts), [`world-flower-geometry.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-flower-geometry.model.ts) e [`world-flower-scatter.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-flower-scatter.model.ts)): oito espécies botânicas 3D em malha única indexada por `uv2` (`dente-de-leão`, `meadowSpray` em buquê de raminhos brancos no lugar dos antigos hexágonos flutuantes, `margarida`, `papoula`, `espiga roxa`, `flor silvestre`, `trevo` e `tanchagem`), construídas com pétalas côncavas esculpidas, miolos abobadados, caules em cruz e rosetas basais em escala natural (`0,9–1,4`, `WEED_BASELINE: 0,24`).
- [`world-look.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-look.view.ts) liga a névoa exponencial leve do horizonte e o acabamento de tela (contraste, saturação, vinheta suave) no `balanced` e no `ultra`, com antisserrilhado de verdade (MSAA 4× no `ultra`, 2× no `balanced`). Sem _bloom_ e sem HDR: o _bloom_ em HDR espalhava um pixel inválido (NaN) num quadrado preto na tela e deixava a imagem lavada; o FXAA borrava as lâminas.
- Cobertura contínua do chão ([`world-terrain-splat.material.ts`](../apps/web/src/app/features/world-sandbox/services/world-terrain-splat.material.ts)): além de cobrir toda a área verde com `turf`, o chão sob a grama assume a cor do tapete (`terrainCarpetColor`) com `NEAR_SHARE: 0,8`, `FAR_SHARE: 0,88`, `GAIN: 0,94` e `REACH_START_SHARE: 0,35`, e perto da câmera escurece como a sombra entre as lâminas (`NEAR_SHADE: 0,8`, clareando de `8` a `36 m`), para que nenhuma falha entre tufos mostre a pintura do chão, casado ao `focusPos` e ao jitter radial do shader de grama.
- Grama até o horizonte e trilha limpa: terceiro anel de grama (**horizonte**, em [`world-grass-sectors.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass-sectors.view.ts), setores de `32 m`) vai até `245 / 175 / 85 m` (`ultra` / `balanced` / `lite`), com máscara da trilha em [`world-grass-batch.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass-batch.model.ts) e `roadWeightAt` em [`world-terrain-surface.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-terrain-surface.model.ts).
- [`world-terrain-splat.material.ts`](../apps/web/src/app/features/world-sandbox/services/world-terrain-splat.material.ts) acalma o detalhe das texturas do chão com a distância (de 22 a 130 m), evitando ruído no horizonte.

Os modelos do Tripo ficam para as peças médias (arbusto, folhas largas), usados perto do original, e entram por lote aprovado.

### 8.5. Árvores estilizadas em tufos limpos (padrão) e Tripo opcional (`?arvores=tripo`)

Por padrão (desde 2026-12-28), `loadNatureKit` substitui `tree` e `pine` por árvores estilizadas em tufos orgânicos suaves ([`world-stylized-tree.{data.json,model.ts,view.ts,shaders.data.json}`](../apps/web/src/app/features/world-sandbox/services/world-stylized-tree.model.ts), integradas por [`world-nature-kit-styled.util.ts`](../apps/web/src/app/features/world-sandbox/services/world-nature-kit-styled.util.ts)), com normais esféricas de copa, casca limpa com musgo na base, pintura suave em 3 tons (`shadow`/`mid`/`light`) com ruído 3D orgânico em 2 oitavas, _rim light_, _backlight_ e suporte completo a `ThinInstances`, `windBend`, `sightKeep`, `planetCurve` e `fadeRange`. Os arquivos `.glb` das árvores do Tripo permanecem intactos em `apps/web/public/assets/game/models/env/arvores/` e podem ser reativados para comparação com `?arvores=tripo` (além de `?arvores=procedural` para o protótipo procedural). O bug de `albedoGain` em [`world-leaf-shell.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-leaf-shell.view.ts) também foi corrigido para o modo Tripo.

Os raios da grama no [`world-ground-cover.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-ground-cover.model.ts) operam agora em `near` `44 / 34 / 24 m` (`8 × 6`), `close` `20 / 16 / 12 m` (`14 × 5`), `far` `115 m` e `horizon` `190 m` (`ultra / balanced / lite`), com `SHAFT_FOREST_MIN: 0.45` e raios de sol multiplicados por `skyTint`.

**Histórico do lote Tripo (`?arvores=tripo`):** em 2026-12-12 o responsável aprovou 14 prévias (fal z-image turbo) e a geração das 14 espécies no Tripo H3.0 (≈350 créditos, uma geração cada). Os originais permanecem preservados localmente em `art-source/tripo-arvores/v1/`. Em 2026-12-13, para eliminar o aspecto voxelizado de PS1 e manchas escuras causados por remalha _marching cubes_ anterior e depois elevar o detalhamento aproveitando a folga de FPS do jogo, todos os 42 GLBs da web foram reconstruídos diretamente dos originais com **0 créditos adicionais**:

1. [`scripts/blender/env_tree_tripo_optimize.py`](../scripts/blender/env_tree_tripo_optimize.py) executa o pipeline híbrido não-destrutivo por espécie e perfil (`ultra` `14.000` tris / `1024²` q92, `balanced` `6.500` tris / `1024²` q88, `lite` `2.400` tris / `512²` q84): preserva a silhueta e as UVs originais do Tripo com solda fina (`1e-5`) + `DECIMATE COLLAPSE` quando a geometria e o tronco passam intactos, ou reduz com `gltfpack -sa` + `Smart UV` + bake emissivo `Cycles EMIT` sem perdas e dilatação `numpy` contra buracos pretos nas bordas, mantendo normais suaves (`DATA_TRANSFER`) e pivô no centro da base (`Z = 0`).
2. [`scripts/blender/rebuild-tripo-trees.mjs`](../scripts/blender/rebuild-tripo-trees.mjs) orquestra o Blender em modo _headless_ e empacota a saída final via `gltfpack` (Draco + texturas WebP `1024²` / `1024²` / `512²`), validada no manifesto por [`scripts/game-assets-gate.mjs`](../scripts/game-assets-gate.mjs).

Saída: `models/env/arvores/env_arvore_<espécie>-<perfil>.glb` (manifesto `env_tree_tripo`, 42 arquivos).

**Carvalho ancião (2026-12-21):** primeira árvore rara, gerada pelo responsável no Tripo a partir da prévia do Gemini e reduzida pelo mesmo pipeline (`gltfpack -sa` + bake emissivo + Draco). Como peça de destaque, usa um nível acima do orçamento comum: `ultra` 35.846 tris, `balanced` 13.697, `lite` 5.748 e `far` 856. Entra no catálogo como `carvalhoAnciao` (10,5 m, a mais alta do sorteio enquanto a escala real das árvores não for aprovada; peso 1 de 24, tirado do carvalho comum). O original de 4,9 milhões de triângulos fica fora do git, e o atlas de impostores do horizonte ainda não inclui esta espécie.

**Árvores floridas (2026-12-21):** do mesmo lote do responsável entraram flamboyant (duas variações), jacarandá (duas), cerejeira florida e ipê amarelo (`env_tree_tripo_floridas`), com `ultra` até ~25 mil tris, `balanced` até ~10 mil, `lite` até ~3,4 mil e `far` até ~800. Elas substituem o ipê amarelo e a cerejeira antigos no sorteio, e o sorteio de árvores comuns fica com 16 de 24 partes verdes e 8 coloridas. Uma terceira variação de jacarandá ficou de fora porque trazia peças soltas sob a raiz. O atlas de impostores do horizonte foi refeito em 22/12 só com as espécies ativas (ver abaixo).

**Versão de perto fiel ao Tripo (2026-12-22):** o responsável mostrou a glicínia no Tripo Studio como o padrão esperado. As árvores novas (carvalho ancião, glicínia e as floridas) deixaram o `gltfpack -sa` + bake nos níveis de perto: como os originais vêm com UV e textura, a decimação _Collapse_ do Blender reduz direto de ~5 milhões para `ultra` 80.000 tris com a textura original 2048², `balanced` 40.000 e `lite` 15.000 (1024²), quase sem perda visível. Só o `far` (~800 tris) continua assado. A troca por distância de cada árvore (perto até ~40 m, doc 35) já existia. A glicínia entrou no sorteio no lugar do bordo antigo. As 14 árvores antigas seguem em 14.000 tris porque os originais delas ficam só no PC do responsável (`art-source/tripo-arvores/v1/`); dá para refazer do mesmo jeito subindo esses originais.

**Só as árvores novas na floresta e brilho igualado (2026-12-22):** as 13 árvores antigas do Tripo (carvalho, jovem fino, retorcido, raízes, gigante, bétula, salgueiro, acácia, bordo, ipês e cerejeira antigos) saíram do sorteio a pedido do responsável; a floresta usa só carvalho ancião (9 de 24), glicínia (3) e as 6 floridas (2 cada). O pinheiro antigo continua só nas coníferas até haver um novo. As texturas do Tripo vêm com brilhos muito diferentes (média do canal mais forte de 0,27 a 0,87), o que deixava umas árvores quase pretas ao lado de outras claras; cada espécie tem agora um ganho de brilho (terceiro número em `trees` de `world-nature-kit.data.json`, `0,55 ÷ brilho médio`, entre 1 e 2) aplicado no material pintado e no atlas do horizonte. O atlas (`build-tree-impostor-atlas.py`, grade 4×4) usa só as espécies do sorteio mais o pinheiro e o retorcido (cartaz das árvores mortas), e grava `treeWeights`, `pineCell` e `speciesFallback` (agora vazio) no JSON do horizonte.

- [`world-nature-kit.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-nature-kit.view.ts) carrega o perfil ativo (`loadNatureKit(scene, tier)`), usa `balanced` como `kit.lod` distante no tier `ultra` (e `lite` no `balanced`), calibra as alturas das árvores (`6,4` a `10,4 m`), limita espécies coloridas a `4/24` das variações, remove `muda` do catálogo `bush` e aplica `applyTreeFadeRange` contínuo junto a [`world-chunk-streamer.ts`](../apps/web/src/app/features/world-sandbox/services/world-chunk-streamer.ts) (`TREE_FADE_BAND_M: 44`, `TREE_FADE_WIDE_END_M: 185`, `TREE_FADE_BASE_END_M: 120`, eliminando o pop-in abrupto).
- [`world-foliage.material.ts`](../apps/web/src/app/features/world-sandbox/services/world-foliage.material.ts), com os shaders em [`world-foliage.shader.ts`](../apps/web/src/app/features/world-sandbox/services/world-foliage.shader.ts), aplica `PAINTED_TREE_LOOK` (`SHADE_FLOOR: 0.56`, `SUN_GAIN: 0.58`, `SHADOW_LIFT_GAMMA: 0.92`, `TINT_SPREAD: 0.14`, oclusão volumétrica de copa `canopyAo`, iluminação hemisférica quente-fria + brilho de borda solar `rim`, neblina alinhada a `scene.fogColor`/`scene.fogDensity` e `fadeRange` com dither ordenado na distância), além da abertura suave entre a câmera e o herói.
- O herói Tripo (`models/heroi/chr_heroi_aventureiro-a.glb`) recebe 5 animações completas (`idle`, `walk`, `run`, `sprint`, `jump`) via [`scripts/blender/hero-tripo-inplace.mjs`](../scripts/blender/hero-tripo-inplace.mjs) + [`scripts/blender/hero-glb-retarget.mjs`](../scripts/blender/hero-glb-retarget.mjs): mantém `idle`/`walk` nativos in-place, realiza _retargeting_ quaternional em espaço mundial de `run`/`sprint`/`jump` do esqueleto base do kit (`chr_kit_animations_base.glb`), estabiliza a cabeça na corrida/super corrida, fecha ciclos sem costura e normaliza os tempos em `t=0` (validado em Blender 5.3 e `Suite 9b` em [`scripts/quality-gate-assets.spec.mjs`](../scripts/quality-gate-assets.spec.mjs)); no runtime, [`chibi-locomotion.model.ts`](../apps/web/src/app/features/world-sandbox/services/chibi-locomotion.model.ts) escolhe o clipe pela velocidade (`walk` até 1,8 m/s, `run` até 6 m/s, `sprint` acima) e toca o clipe no ritmo da velocidade real (linear sobre a velocidade natural medida de cada clipe em [`character-clip-cadence.ts`](../apps/web/src/app/core/engine-ports/character-kit/character-clip-cadence.ts), limite `MAX_PLAYBACK_SCALE: 1.5`, para a corrida não ficar frenética), com mistura de 0,2 s por tempo, passada sincronizada entre andar/correr ([`character-clip-player.ts`](../apps/web/src/app/core/engine-ports/character-kit/character-clip-player.ts)) e fallback em [`character-avatar.assembler.ts`](../apps/web/src/app/core/engine-ports/character-kit/character-avatar.assembler.ts) e [`world-frame-step.ts`](../apps/web/src/app/features/world-sandbox/services/world-frame-step.ts).
- Mata fechada ([`world-biome-catalog.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-biome-catalog.model.ts), [`world-biome-ecology.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-biome-ecology.model.ts) e [`world-scenery.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-scenery.model.ts)): a floresta sorteia peças por hexágono (`propRolls`), sub-bosque (samambaia e arbusto) e tapete de grama natural mantendo trilhas abertas.

## 9. Fluxo de produção com IA (modelos 3D e texturas)

> **Regra de créditos:** nenhuma geração, texturização ou remalha paga roda sem o OK escrito do responsável para aquele lote. Cada lote é proposto com o que será gerado, ferramenta e modelo, quantidade e custo estimado.

1. **Prévia (§8.1):** reaproveitar recortes já aprovados (folha de referência) sempre que possível; quando faltar, gerar a prévia no Gemini com o bloco de estilo da skill `arte-prompts-ia`, mudando só o assunto. Só segue com o OK do responsável.
2. **Modelo 3D (imagem → 3D, Tripo H3.0 com 1 geração, §8.2):** formas robustas e legíveis (evitar peças finas que quebram ao decimar), textura ligada no padrão (sem 4K/8K) e iluminação removida da textura (_delight_). Exportar `.glb`.
3. **Blender (gratuito), automatizado por scripts em `scripts/blender/` (`env_tree_tripo_optimize.py` + `rebuild-tripo-trees.mjs` para árvores; expansível para rochas/props):** importa o `.glb` bruto (a IA entrega 30–100 mil triângulos, UV fragmentada e luz assada), gera LOD0 (`ultra`), LOD1 e LOD2 pelos tetos do §4.1 mantendo a silhueta, põe a origem no centro da base (Y = 0 no jogo), gera a máscara de quina/curvatura, faz Smart UV + bake nos props (rochas pulam a UV e usam triplanar), gera as texturas nos tamanhos do §4.3 e exporta com Draco + WebP, sempre passando pelo `blender-asset-qa` e `assets:gate`.
4. **Texturas de chão:** modelo de _tiling_ em 1024², conferência 3×3, `cavidade_empacotar.py` gera `_cor` e `_nar`.
5. **No jogo:** antes × depois a 1440×900 e 375×812, números do `PerfHUD` quando existir, manifesto + `assets:gate`, OK do responsável.

O selo de IA no jogo: a proibição geral de "asset de IA direto no jogo" da direção de arte tem exceção aprovada pelo responsável para a natureza do mundo (2026-12-07), **desde que** o asset passe pelos passos 3 e 5 acima. A exceção não vale para personagens, criaturas, ícones nem UI.

---

## 10. Etapas de implementação

Cada etapa é um PR pequeno, com spec, antes × depois e docs no mesmo PR.

| Etapa | Entrega                                                                                                                                                                                                                                            | Custo de crédito |
| :---: | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------: |
|   1   | **Concluído:** Este guia + regra curta `pipeline-assets-mundo.md` em `.claude/rules/` e `.agents/rules/` apontando para cá. | nenhum |
|   2   | **Parcial (14 espécies de árvores Tripo entregues em §8.5):** faltam ainda lotes piloto de rocha, planta dedicada e textura de chão com o fluxo completo `_cor` + `_nar`. | só com OK |
|   3   | **Entregue para árvores (`env_tree_tripo_optimize.py` + `rebuild-tripo-trees.mjs`):** generalizar script genérico (`process_tripo_asset.py`) para rochas, props e máscara de quina quando iniciar o próximo lote. | nenhum |
|   4   | Biblioteca de materiais em `apps/web/src/app/core/engine-ports/materials/`: triplanar para rochas, material de prop estilizado (máscara de quina), mistura do chão com ruído macro (evolução do `TerrainSplatPlugin`, sem trocar o look aprovado). |      nenhum      |
|   5   | KTX2 nos `.glb` (transcodificador servido como o Draco) e depois no chão (MEL-28).                                                                                                                                                                 |      nenhum      |
|   6   | Vilas: _trim sheets_, material de janela com _interior mapping_, Parallax seletivo em calçamento e ruínas.                                                                                                                                         |    só com OK     |

## 11. Lote piloto

Antes de produzir em escala, o lote piloto valida o fluxo inteiro. O lote e o custo são propostos na conversa do projeto e só rodam com OK. Resultado do piloto e ajustes deste guia entram aqui.
