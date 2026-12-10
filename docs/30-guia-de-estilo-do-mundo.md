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

## 2. Os 10 mandamentos do cenário

1. **Silhueta primeiro:** cada objeto é reconhecível em preto sólido a 64 px. Copas em 3–7 tufos grandes, nunca uma bola lisa nem centenas de folhas soltas.
2. **Formas chanfradas:** rochas e madeira com quinas chanfradas (nada de cubo com aresta viva de 90°, nada de esfera lisa).
3. **Cor pintada, não fotografada:** albedo com pinceladas largas, degradê de baixo (escuro, frio) para cima (claro, quente) e oclusão pintada nas frestas. Proibido textura fotográfica crua (scan entra só como estrutura: altura/normal).
4. **Relevo leve:** cada material tem normal e altura suaves, empacotadas (ver §5). O relevo reforça a pintura; não cria micro-detalhe realista.
5. **Luz única:** chave quente do alto à esquerda (`sol #ffe5b4`), preenchimento/rim frio (`rim-frio #7fa8e0`), sombras puxando para o frio. A pintura do albedo não pode brigar com essa direção (sombra pintada no lado direito/baixo).
6. **Paleta ATLAS por bioma (§3):** a cor dominante de cada material cai nas famílias ATLAS do bioma. Sem `#000`/`#FFF`. O degradê fino entre degraus é livre (como já decidido para as texturas de personagem e do chão); cor fora das famílias não entra.
7. **Contorno:** sem contorno nos props de cenário (testado e invisível na câmera do jogo). Contorno `tinta #16121c` fica para personagens, interativos (baú, recurso coletável, NPC) e destaque de seleção.
8. **Escala real (§6):** 1 unidade = 1 m, pivô na base, tamanho conferido ao lado de um humano de 1,8 m.
9. **Orçamento antes de beleza (§4):** nenhum asset entra acima do teto de triângulos, texturas e memória da sua classe.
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

## 4. Orçamento por classe de asset

O jogo roda no navegador: o gargalo é **download inicial**, **memória de vídeo** e **draw calls** no WebGL2/WebGPU, não a beleza de um asset isolado. Câmera híbrida de 2 a 30 m. "Perto" = LOD0 até ~25 m; "longe" = LOD1; árvores ganham impostor (cartão) além do alcance do LOD1. Referência: personagem com ~4,5 mil triângulos perto e ~1,8 mil longe (faixa do responsável para personagens e montarias: 2.500–5.000).

| Classe                     | Triângulos perto / longe | Materiais | Textura máxima                   | Observação                                                                  |
| :------------------------- | :----------------------: | :-------: | :------------------------------- | :-------------------------------------------------------------------------- |
| Árvore grande              |  1.500 / 500 + impostor  |    ≤ 2    | 512² por objeto ou atlas do kit  | Tronco e copa podem ser 2 materiais; folha com alpha recortado (sem blend). |
| Pinheiro                   |       1.200 / 400        |    ≤ 2    | 512² ou atlas do kit             | Camadas de saia em tufo.                                                    |
| Arbusto                    |     500–1.500 / 300¹     |     1     | atlas do kit                     | Some por distância (como hoje).                                             |
| Rocha média (até 1,2 m)    |     800–1.500 / 300      |     1     | triplanar com as camadas do chão | Ignora a UV da IA (§5.3).                                                   |
| Rochedo (3–5 m)            |       1.500 / 400        |     1     | triplanar                        | Colisão por casco simplificado.                                             |
| Flor (tufo de 4–5)         |  200–350 por flor / —¹   |     1     | atlas do kit (flor clara + tint) | Tufo montado no Blender; instanciado (_thin instances_).                    |
| Tufo de grama              |        ≤ 300 / —¹        |     1     | atlas do kit                     | Cartões cruzados ou lâminas; instanciado.                                   |
| Folhas, gravetos, cogumelo |      500–1.000 / —       |     1     | atlas do kit                     | Detalhe de chão de floresta.                                                |
| Prop de vila (baú, móvel)  |      300–1.500 / —       |     1     | 512² (bake) ou _trim sheet_      | Smart UV + bake da textura da IA (§5.4).                                    |
| Construção                 |  conforme peça modular   |    1–2    | _trim sheet_ 1024² compartilhada | Várias construções num só material (§5.4).                                  |

¹ **A decidir com o responsável:** a conversa de referência sugeriu 1.500–3.000 triângulos para arbustos e tufos de flor/grama. Como esses objetos se repetem milhares de vezes num raio de 25–35 m, 3.000 por tufo daria milhões de triângulos na tela; a proposta é gerar até 1.500 no Tripo e decimar para os valores acima, comparando lado a lado antes de fechar.

Resolução máxima: **512² para props** e **1024² para terreno, atlas de kit de bioma e _trim sheets_**. No `lite`, metade. Produção: `.glb` com Draco e texturas `.ktx2` (Basis Universal) assim que o carregamento KTX2 estiver ligado (§5.6); até lá, WebP.

### 4.1. Memória de vídeo

RGBA8 sem compressão com mipmaps (+33%) e a estimativa com KTX2 (Basis, ~4–6× menor na GPU).

| Item                                        | `lite` (WebP → KTX2) | `balanced` / `ultra` (WebP → KTX2) |
| :------------------------------------------ | :------------------: | :--------------------------------: |
| 1 kit de bioma (atlas cor 1024 + `nar` 512) |  ~1,7 MB → ~0,4 MB   |          ~7 MB → ~1,5 MB           |
| 8 kits de bioma                             |    ~14 MB → ~3 MB    |          ~56 MB → ~12 MB           |
| Chão: 13 camadas só cor (hoje)              |    ~17 MB → ~4 MB    |          ~69 MB → ~15 MB           |
| Chão: 13 camadas cor + `nar` (alvo)         |    ~35 MB → ~8 MB    |          ~139 MB → ~30 MB          |
| **Total do cenário (alvo)**                 |   ~49 MB → ~11 MB    |          ~195 MB → ~42 MB          |

Tetos do [doc 29 §8.2](29-plano-desempenho-do-mundo-3d.md): 250 MB (`lite`), 600 MB (`balanced`), 1,5 GB (`ultra`). 2048² no `ultra` só depois de medir no `PerfHUD` (MEL-27) e com KTX2 (MEL-28).

Comparação com o que foi descartado: PBR completo por objeto (cor + normal + ORM 1024²) custaria ~17 MB **por objeto** sem compressão (~170 MB para 10 objetos), por isso a opção C ficou de fora.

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

- **Props (baú, móvel, arma, cerca):** Smart UV Project no Blender e bake da textura da IA para uma imagem limpa de 512², ou remapeamento direto na _trim sheet_ quando for madeira/metal.
- **Máscara de quina/curvatura** gerada por script no Blender: quinas levemente mais claras, frestas mais escuras (oclusão). Vai na cor (custo zero) ou num canal livre lido pelo material de prop. É o que faz o modelo "saltar" com luz simples.
- **Trim sheets para construções e vilas:** 1 ou 2 imagens 1024² com faixas de madeira, pedra, telhado, metal e reboco (conceito por IA, ajuste no Krita, `_cor` + `_nar`). As UVs das casas, cercas, pontes e muros são mapeadas sobre as faixas, então dezenas de estruturas dividem o mesmo material e podem ser desenhadas juntas.
- **Decals** (escorrido, umidade na base, rachadura) só em construções, posicionados por script.

### 5.5. Destaques que pedem mais (seletivos)

| Técnica                                                                      | Onde e como                                                                                                                                                                                                                                                         |
| :--------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Parallax Occlusion (`useParallax` + `useParallaxOcclusion` do `PBRMaterial`) | Só em superfícies de destaque (calçamento de pedra, muro de tijolo, ruínas), texturas 512² ou 1024², `balanced`/`ultra`. Usa `PBRMaterial` só nesses materiais, calibrado para casar com a luz do `StandardMaterial` do resto da cena (antes × depois obrigatório). |
| _Interior mapping_ ("quartos falsos")                                        | Janelas das construções das vilas: plano liso com shader que simula o cômodo. Entra junto com as vilas, não com a natureza.                                                                                                                                         |
| Deslocamento de vértice no chão                                              | Só como anel de ~6 m no `ultra` (skill `terreno-3d-pbr` §5), depois do MEL-26.                                                                                                                                                                                      |
| Bibliotecas de scan prontas                                                  | Visual fotográfico e genérico; só como estrutura de altura/normal.                                                                                                                                                                                                  |

### 5.6. KTX2 (Basis Universal)

Texturas de produção devem ir para `.ktx2`: ficam compactadas na própria placa de vídeo e baixam mais rápido. Como fazer no Covenant, sem quebrar o que existe:

- **Modelos `.glb`:** texturas internas em KTX2 pela extensão `KHR_texture_basisu` (o carregador glTF do Babylon suporta), com o transcodificador servido em `public/assets` como já é feito com o Draco (`scripts/sync-draco-assets.mjs`).
- **Chão (`Texture2DArray`):** o carregador KTX2 do Babylon não monta array 2D; o caminho é transcodificar no worker e subir os blocos num `RawTexture2DArray` comprimido (MEL-28). Até lá o chão continua em WebP.
- Normal e `nar` usam o modo UASTC (qualidade); cor pode usar ETC1S (menor). Verificar a qualidade com antes × depois antes de trocar.

## 6. Escala e pivô

| Objeto                | Tamanho no jogo | Classe ATLAS |
| :-------------------- | :-------------: | :----------: |
| Humano (referência)   |      1,8 m      |      M       |
| Tufo de grama / flor  |    0,3–0,6 m    |      XS      |
| Arbusto               |    0,8–1,5 m    |     S–M      |
| Rocha pequena / média |  0,4 m / 1,2 m  |    XS / M    |
| Rochedo               |      3–5 m      |    XL–XXL    |
| Árvore (copa larga)   |     6–10 m      |   Colossal   |
| Pinheiro              |     8–12 m      |   Colossal   |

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

| Motor              |    Créditos    | Malha                              | Uso no Covenant                                                        |
| :----------------- | :------------: | :--------------------------------- | :--------------------------------------------------------------------- |
| P1.0 – Rápido      |       35       | triângulos, 500–20.000             | **Padrão** para tudo que é rígido: árvore, rocha, flor, arbusto, prop. |
| P2.0 – Malha Smart |      100       | quads, 500–25.000, peças separadas | Só o que dobra: personagens, criaturas (fora deste guia).              |
| H2.5 / H3.0        |       15       | triângulos densos                  | Rascunho barato de forma; depois Retopolog ou bake no Blender.         |
| H3.1               |       30       | triângulos densos, quinas nítidas  | Construções e peças de destaque, sempre com Retopolog.                 |
| H3.5 (prévia)      | 70 (140 cheio) | até 5 milhões                      | Só monumento único, com OK específico.                                 |

- **Número de gerações sempre 1.** Nunca Textura 8K. Privacidade ligada (modelos fora da galeria pública).
- Contagem de polígonos personalizada ligada, no teto da classe (§4).
- **Um objeto isolado por geração**, fundo branco, sem base de terra, sem vaso. Nunca uma cena inteira.
- Os testes grátis do Studio só valem clicando na interface web; chamadas pelo MCP gastam do saldo.
- O Tripo **não** faz chão: pele do terreno é textura 2D sem emenda (Krita, Blender ou IA de imagem). O Tripo só faz o que fica **sobre** o chão (pedras, arbustos, flores, tufos, folhas, gravetos).

### 8.3. Milhares de variações sem gerar milhares de modelos

O mundo precisa de milhares de plantas e árvores diferentes entre si. Isso sai de **poucos modelos base + variação por código**, não de uma geração por planta:

- Gerar a flor/folhagem em cor clara e aplicar **tint por instância** (`ThinInstances` com buffer de cor) a partir da paleta do bioma (§3): um modelo vira tulipas rosa, lilás, salmão e amarelas.
- Rotação Y livre, escala 0,7×–1,3×, inclinação leve e fase de vento diferente por instância.
- Tufos montados no Blender (4–5 cópias giradas num `.glb`), para cada instância já colocar um grupo.
- Montagem por partes (_kitbash_): troncos, copas e galhos combinados por script geram árvores diferentes do mesmo kit.
- Instâncias 3D só num raio de ~25–35 m do jogador; além disso, a textura do chão pintada com as cores do bioma e a neblina assumem.

## 9. Fluxo de produção com IA (modelos 3D e texturas)

> **Regra de créditos:** nenhuma geração, texturização ou remalha paga roda sem o OK escrito do responsável para aquele lote. Cada lote é proposto com o que será gerado, ferramenta e modelo, quantidade e custo estimado.

1. **Prévia (§8.1):** reaproveitar recortes já aprovados (folha de referência) sempre que possível; quando faltar, gerar a prévia no Gemini com o bloco de estilo da skill `arte-prompts-ia`, mudando só o assunto. Só segue com o OK do responsável.
2. **Modelo 3D (imagem → 3D, Tripo P1.0 com 1 geração, §8.2):** formas robustas e legíveis (evitar peças finas que quebram ao decimar), textura ligada, limite de faces perto do teto da classe (§4) e iluminação removida da textura (_delight_). Exportar `.glb`.
3. **Blender (gratuito), automatizado por `scripts/blender/process_tripo_asset.py` (a criar):** importa o `.glb` bruto (a IA entrega 30–100 mil triângulos, UV fragmentada e luz assada), decima até o teto da classe mantendo a silhueta, põe a origem no centro da base (Y = 0 no jogo), gera a máscara de quina/curvatura, faz Smart UV + bake 512² nos props (rochas pulam a UV e usam triplanar), gera o LOD1 e exporta `--preset web --draco` (`blender-export-pipelines`), sempre passando pelo `blender-asset-qa`.
4. **Texturas de chão:** modelo de _tiling_ em 1024², conferência 3×3, `cavidade_empacotar.py` gera `_cor` e `_nar`.
5. **No jogo:** antes × depois a 1440×900 e 375×812, números do `PerfHUD` quando existir, manifesto + `assets:gate`, OK do responsável.

O selo de IA no jogo: a proibição geral de "asset de IA direto no jogo" da direção de arte tem exceção aprovada pelo responsável para a natureza do mundo (2026-12-07), **desde que** o asset passe pelos passos 3 e 5 acima. A exceção não vale para personagens, criaturas, ícones nem UI.

---

## 10. Etapas de implementação

Cada etapa é um PR pequeno, com spec, antes × depois e docs no mesmo PR.

| Etapa | Entrega                                                                                                                                                                                                                                            | Custo de crédito |
| :---: | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------: |
|   1   | Este guia + regra curta `pipeline-assets-mundo.md` em `.claude/rules/` e `.agents/rules/` apontando para cá.                                                                                                                                       |      nenhum      |
|   2   | Lote piloto (1 árvore, 1 rocha, 1 planta, 1 textura de chão) com o fluxo do §9, prévia aprovada antes; resultado registrado aqui.                                                                                                                  |    só com OK     |
|   3   | `scripts/blender/process_tripo_asset.py` (decimação, pivô, máscara de quina, bake, LOD1, export Draco).                                                                                                                                            |      nenhum      |
|   4   | Biblioteca de materiais em `apps/web/src/app/core/engine-ports/materials/`: triplanar para rochas, material de prop estilizado (máscara de quina), mistura do chão com ruído macro (evolução do `TerrainSplatPlugin`, sem trocar o look aprovado). |      nenhum      |
|   5   | KTX2 nos `.glb` (transcodificador servido como o Draco) e depois no chão (MEL-28).                                                                                                                                                                 |      nenhum      |
|   6   | Vilas: _trim sheets_, material de janela com _interior mapping_, Parallax seletivo em calçamento e ruínas.                                                                                                                                         |    só com OK     |

## 11. Lote piloto

Antes de produzir em escala, o lote piloto valida o fluxo inteiro. O lote e o custo são propostos na conversa do projeto e só rodam com OK. Resultado do piloto e ajustes deste guia entram aqui.
