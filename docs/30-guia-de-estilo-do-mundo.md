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

| Classe                      | `ultra` web (LOD0, teto) | `balanced` e celular (LOD1) | `lite` (LOD2) | Longe (todos)       |
| :-------------------------- | :----------------------: | :-------------------------: | :-----------: | :------------------ |
| Árvore grande               |          6.000           |            2.500            |     1.000     | impostor (cartão)   |
| Pinheiro                    |          4.500           |            1.800            |      800      | impostor            |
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

| Item                                   | `ultra` | `balanced` e celular |  `lite`  |
| :------------------------------------- | :-----: | :------------------: | :------: |
| Raio de grama, flores e folhas 3D      |  48 m   |         34 m         |   20 m   |
| Densidade de grama/flores (relativa)   |  100%   |         60%          |   30%    |
| Raio do LOD0/LOD1 das árvores e rochas |  60 m   |         40 m         |   25 m   |
| Triângulos de cenário na tela (meta)   | ≤ 6 mi  |       ≤ 2,5 mi       | ≤ 0,8 mi |

Além do raio, o chão pintado com as cores do bioma e a neblina assumem. Os números da última linha são metas iniciais, a confirmar no `PerfHUD` (MEL-27) nos perfis P1–P4 e M1.

### 4.3. Texturas por perfil

| Uso                                  |              `ultra` web               | `balanced` | celular | `lite` |
| :----------------------------------- | :------------------------------------: | :--------: | :-----: | :----: |
| Prop, rocha, planta (por objeto)     |                 1024²                  |    512²    |  512²   |  256²  |
| Atlas de kit de bioma                |                 1024²                  |   1024²    |  1024²  |  512²  |
| Terreno (por camada) e _trim sheets_ | 1024² (2048² só no remaster, com KTX2) |   1024²    |  1024²  |  512²  |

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

| Objeto | Tamanho no jogo | Classe ATLAS |
| :-------------------- | :----------: |
| Humano (referência) | 1,8 m | M |
| Tufo de grama / flor | 3.000 | 0,3–0,6 m | XS |
| Arbusto | 8.000 | 0,8–1,5 m | S–M |
| Rocha pequena / média | 0,4 m / 1,2 m | XS / M |
| Rochedo | 3–5 m | XL–XXL |
| Árvore (copa larga) | 6–10 m | Colossal |
| Pinheiro | 15.000 | 8–12 m | Colossal |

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
- O Tripo **não** faz chão: pele do terreno é textura 2D sem emenda (Krita, Blender ou IA de imagem). O Tripo só faz o que fica **sobre** o chão (pedras, arbustos, flores, tufos, folhas, gravetos).

### 8.3. Milhares de variações sem gerar milhares de modelos

O mundo precisa de milhares de plantas e árvores diferentes entre si. Isso sai de **poucos modelos base + variação por código**, não de uma geração por planta:

- Gerar a flor/folhagem em cor clara e aplicar **tint por instância** (`ThinInstances` com buffer de cor) a partir da paleta do bioma (§3): um modelo vira tulipas rosa, lilás, salmão e amarelas.
- Rotação Y livre, escala 0,7×–1,3×, inclinação leve e fase de vento diferente por instância.
- Tufos montados no Blender (4–5 cópias giradas num `.glb`), para cada instância já colocar um grupo.
- Montagem por partes (_kitbash_): troncos, copas e galhos combinados por script geram árvores diferentes do mesmo kit.
- Instâncias 3D só no raio do perfil (§4.2: 50 m no `ultra`, 35 m no `balanced`, 20 m no `lite`); além disso, a textura do chão pintada com as cores do bioma e a neblina assumem.

### 8.4. Grama, flores e sub-bosque feitos por código (implementado)

Grama e florzinha não vêm do Tripo. O tapete que cobre o chão é gerado no navegador, de graça, a partir das camadas do chão e dos biomas:

- [`world-ground-cover.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-ground-cover.model.ts) lê, a cada 2 m, quanto de grama, grama seca, flores e samambaia o bioma pede (tabela de ecologia em [`catalogo-de-relevo-e-estruturas.md`](design-de-jogo/catalogo-de-relevo-e-estruturas.md) §1.1) e só cobre chão de terra (nada de grama em rocha, areia, cascalho ou trilha), e define os perfis (raio 48 / 34 / 20 m, tufos por m² 14 / 10 / 7 e lâminas por tufo 14 / 11 / 8 no `ultra` / `balanced` / `lite`).
- [`world-grass-scatter.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass-scatter.model.ts) espalha tufos, flores e samambaias em blocos de 8 m, com altura do chão interpolada, giro, escala e tom por instância (determinístico, igual para todos os jogadores).
- [`world-grass-geometry.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass-geometry.model.ts) monta as malhas base: tufo de lâminas finas, flor com caule e pétalas, samambaia de 9 frondes e o raio de sol.
- [`world-grass.material.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass.material.ts) pinta do escuro na base ao claro na ponta (verde-limão), balança com vento e rajadas, troca o detalhe de cada lâmina por manchas largas e suaves de cor conforme a distância (de longe o campo lê como um tapete, não como ruído), some aos poucos na borda do raio tomando a cor do chão e recebe a mesma névoa da cena. Os raios de sol são planos aditivos fracos que só aparecem na floresta fechada (bioma floresta acima de 0,8), perto da câmera e com ela quase na horizontal; vistos de cima, somem (não no `lite`). Samambaias crescem com o quadrado da floresta, para não salpicar o campo aberto.
- [`world-grass-field.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass-field.view.ts) carrega dois blocos por quadro, do mais perto para o mais longe, com `ThinInstances`, e descarta os que ficaram para trás. São dois anéis: o de perto (blocos de 8 m, raio 48 / 34 / 20 m) e o de longe (blocos de 24 m com amostra a cada 4 m, raio 130 / 85 / 45 m, tufos mais largos e mais ralos, flores maiores e sem samambaia), que se trocam por uma faixa de 8 m sem corte. Assim a grama não some com a câmera longe.
- Variedade do gramado ([`world-grass-scatter.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass-scatter.model.ts)): manchas de grama baixa, média e alta (ondas de ~23 m, mais alta no seco e na floresta), manchas amareladas (~17 m), e lâminas soltas de palha (5%), folha queimada (3%) e avermelhada (2%) no meio do verde.
- Flores e plantas ([`world-flower-geometry.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-flower-geometry.model.ts) e [`world-flower-scatter.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-flower-scatter.model.ts)): oito espécies feitas por código, numa malha só (o shader esconde as outras pela espécie gravada em `uv2`, então custa as mesmas chamadas de desenho de uma flor): dente-de-leão, dente-de-leão em semente, margarida, papoula, espiga roxa, flor silvestre, trevo e tanchagem. Cada parte é pintada por código (folha, cor da instância, amarelo, branco, miolo escuro). Ervas do campo (dente-de-leão, margarida, trevo, tanchagem) aparecem em todo gramado; no campo florido entram todas, em manchas de 6 m.
- [`world-look.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-look.view.ts) liga a névoa exponencial leve do horizonte e o acabamento de tela (contraste, saturação, vinheta suave) no `balanced` e no `ultra`, com antisserrilhado de verdade (MSAA 4× no `ultra`, 2× no `balanced`). Sem _bloom_ e sem HDR: o _bloom_ em HDR espalhava um pixel inválido (NaN) num quadrado preto na tela e deixava a imagem lavada; o FXAA borrava as lâminas.
- Chão todo coberto (2026-12-11, pedido do responsável: "o chão deve ser completamente recheado de gramas"): onde o bioma deixa terra sem tapete (por exemplo o chão da floresta), entra uma grama baixinha (≈10 a 25 cm) que tapa os buracos marrons (`bare` em [`world-ground-cover.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-ground-cover.model.ts), 9 / 6 / 3 tufos por m² perto e 0,6 / 0,45 / 0,3 longe). E o próprio chão vira um tapete de grama pintado: nas camadas de solo (grama, folhas, musgo, grama seca e grama com flores; trilha, praça, rocha, areia e cascalho ficam como estão), o shader do terreno puxa a cor para a mesma cor de campo das lâminas, com traços da textura de grama, 55% por baixo das lâminas e 90% depois do fim da grama 3D (130 / 85 / 45 m), para a grama não terminar numa linha visível de longe nem de cima.
- Grama até o horizonte e trilha limpa (2026-12-12, pedido do responsável: "mais juntas", "aumente a distância até cobrir toda a tela" e o bug do mato que "sobe" no meio da estrada): terceiro anel de grama, o **horizonte** (blocos de 32 m, tufos largos e ralos), vai até 240 / 160 / 75 m (`ultra` / `balanced` / `lite`), cerca de 85% além do anel de longe; mais tufos perto (16 / 11 por m² no `ultra` / `balanced`); a camada `terra` também recebe a cor do campo e a mistura perto sobe para 0,8, para a terra não aparecer como buraco. O mato na trilha vinha da grama de longe, que lia o chão só a cada 4 m e não via a trilha estreita: agora o chão de cada bloco é lido nos cantos das células e cada tufo confere o solo onde nasce, com uma máscara da trilha a cada 1 m (perto) ou 2 m (longe e horizonte), em [`world-grass-batch.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-grass-batch.model.ts) e `roadWeightAt` em [`world-terrain-surface.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-terrain-surface.model.ts).
- Grama encostada na trilha (2026-12-12, prints de produção do responsável com uma faixa de terra sem grama dos dois lados da trilha): a máscara da trilha usava o pico dos quatro pontos vizinhos e limpava a grama a partir de 10% de peso de caminho, o que abria cerca de 1,5 m de chão pelado de cada lado. Agora a máscara é interpolada e só limpa onde o caminho aparece de fato (de 40% a 65% de peso), e a grama vai até a borda da trilha, sem voltar para o meio dela.
- [`world-terrain-splat.material.ts`](../apps/web/src/app/features/world-sandbox/services/world-terrain-splat.material.ts) acalma o detalhe das texturas do chão com a distância (de 22 a 130 m, até 70% puxado para a cor média da textura), para o chão de longe não virar ruído.

Os modelos do Tripo ficam para as peças médias (arbusto, folhas largas), usados perto do original, e entram por lote aprovado.

### 8.5. Árvores do Tripo e mata fechada (implementado)

As árvores feitas por código no Blender (2026-12-11) foram recusadas pelo responsável ("horripilantes"). Em 2026-12-12 ele aprovou 14 prévias (fal z-image turbo) e a geração das 14 no Tripo H3.0 (≈350 créditos, uma geração cada, textura padrão). Os originais ficam em `art-source/tripo-arvores/v1/` no PC do responsável.

A web recebe uma versão reduzida de cada árvore por perfil, sem gasto de créditos:

1. [`scripts/blender/env_tree_tripo_shell.py`](../scripts/blender/env_tree_tripo_shell.py) transforma a árvore (≈1 milhão de triângulos, folhas soltas) numa casca fechada: grade de voxels (112 / 80 / 56 divisões), fechamento de 2 voxels, suavização e _marching cubes_. As folhas soltas não se deixam reduzir direto (emendas de UV e lâminas finas viram cacos).
2. [`scripts/blender/tree-simplify.mjs`](../scripts/blender/tree-simplify.mjs) solda por posição e reduz a casca com o meshoptimizer até 6.000 / 2.500 / 1.000 triângulos.
3. [`scripts/blender/env_tree_tripo_bake.py`](../scripts/blender/env_tree_tripo_bake.py) abre UV na casca e assa nela a cor original do Tripo (Cycles, selecionado para ativo), em 1024² / 512² / 256², com a base no centro da origem; exporta Draco + WebP.

Saída: `models/env/arvores/env_arvore_<espécie>-<perfil>.glb` (manifesto `env_tree_tripo`, ≈2,9 MB os 42 arquivos; o jogo baixa só os 14 do perfil).

| Espécie                | Altura | Onde entra                |
| :--------------------- | -----: | :------------------------ |
| carvalho               |    7 m | árvore                    |
| jovem de tronco fino   |    5 m | árvore                    |
| retorcida              |  5,5 m | árvore                    |
| raízes expostas        |  7,5 m | árvore                    |
| bordo vermelho/amarelo |  6,5 m | árvore                    |
| ipê amarelo            |    7 m | árvore                    |
| gigante                |   13 m | árvore                    |
| bétula (casca branca)  |    9 m | árvore                    |
| ipê roxo               |  6,5 m | árvore                    |
| cerejeira              |  5,5 m | árvore                    |
| salgueiro              |    7 m | árvore                    |
| acácia                 |  7,5 m | árvore                    |
| pinheiro               |   11 m | pinheiro                  |
| muda                   |  1,6 m | arbusto (entre as moitas) |

- [`world-nature-kit.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-nature-kit.view.ts) carrega o arquivo do perfil (`loadNatureKit(scene, tier)`); as árvores e pinheiros antigos (Quaternius) saíram da lista. Tamanho e giro já variam por instância no sorteio do cenário, que agora tem 24 variações (`VARIANT_COUNT` em `world-scenery.model.ts`) para caberem as 12 espécies com peso: dois terços das árvores sorteadas são verdes e um terço colorido (bordo, ipês e cerejeira).
- [`world-foliage.material.ts`](../apps/web/src/app/features/world-sandbox/services/world-foliage.material.ts) ganhou o modo pintado (`createPaintedFoliageMaterial`): mantém a cor da textura do Tripo, clareada no jogo (a cor base do Tripo é escura e só fica viva com a luz do render dele: fator de 1,15 na sombra a 1,6 no sol), balanço de vento mais calmo (35% do da folhagem, só no alto da árvore) e um tom um pouco diferente por árvore (±8% de luz e de quente/frio, tirado da posição), para a mata não parecer carimbada.
- O mesmo material abre uma linha de visão: as folhas (e agora a árvore inteira) que ficam entre a câmera e o personagem (raio de 2 a 2,8 m) ou a menos de 2,5 m da câmera somem com pontilhado suave, para a mata fechada não esconder o herói.
- Mata fechada ([`world-biome-ecology.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-biome-ecology.model.ts) e [`world-scenery.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-scenery.model.ts)): a floresta sorteia duas peças por hexágono (`propRolls`), com mais pinheiros, três sorteios de sub-bosque (samambaia e arbusto) e tapete de grama alta; trilhas continuam abertas.

## 9. Fluxo de produção com IA (modelos 3D e texturas)

> **Regra de créditos:** nenhuma geração, texturização ou remalha paga roda sem o OK escrito do responsável para aquele lote. Cada lote é proposto com o que será gerado, ferramenta e modelo, quantidade e custo estimado.

1. **Prévia (§8.1):** reaproveitar recortes já aprovados (folha de referência) sempre que possível; quando faltar, gerar a prévia no Gemini com o bloco de estilo da skill `arte-prompts-ia`, mudando só o assunto. Só segue com o OK do responsável.
2. **Modelo 3D (imagem → 3D, Tripo H3.0 com 1 geração, §8.2):** formas robustas e legíveis (evitar peças finas que quebram ao decimar), textura ligada no padrão (sem 4K/8K) e iluminação removida da textura (_delight_). Exportar `.glb`.
3. **Blender (gratuito), automatizado por `scripts/blender/process_tripo_asset.py` (a criar):** importa o `.glb` bruto (a IA entrega 30–100 mil triângulos, UV fragmentada e luz assada), gera LOD0 (`ultra`), LOD1 e LOD2 pelos tetos do §4.1 mantendo a silhueta, põe a origem no centro da base (Y = 0 no jogo), gera a máscara de quina/curvatura, faz Smart UV + bake 1024² nos props (rochas pulam a UV e usam triplanar), gera as texturas nos tamanhos do §4.3 e exporta `--preset web --draco` (`blender-export-pipelines`), sempre passando pelo `blender-asset-qa`.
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
