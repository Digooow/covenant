# Gerar texturas de terreno "na hora"

"Na hora" aqui quer dizer: uma camada nova pronta em minutos, por um fluxo repetível, **offline**. Não quer dizer gerar textura dentro do navegador enquanto o jogo roda. Por quê: o doc 29 mostra que o gargalo hoje é a thread principal; gerar imagem no cliente gastaria CPU de quem joga para produzir um arquivo que pode ser estático. A cavidade de uma camada 1024² leva ~0,7 s em numpy; num Web Worker seria possível, mas sem ganho, já que o resultado não muda entre jogadores.

Antes de qualquer camada nova entrar no jogo: `arte-direcao-atlas` (sem textura fotográfica crua, sem asset de IA direto como final), Regra Zero de UI (antes × depois e OK do responsável), `npm run assets:gate` e manifesto em `apps/web/public/assets/game/asset-manifest.json`.

## 1. Rotas e custos

| Rota                                       | Entrega                                                                    | Custo                                                                      | Licença                                                                        | Limite                                                                  |
| :----------------------------------------- | :------------------------------------------------------------------------- | :------------------------------------------------------------------------- | :----------------------------------------------------------------------------- | :---------------------------------------------------------------------- |
| **A. Poly Haven** (scan PBR)               | cor, normal, rugosidade e altura reais                                     | US$ 0                                                                      | Assets CC0 (uso comercial livre, crédito opcional)                             | Cor fotográfica: precisa ser estilizada.                                |
| **B. fal** (`fal-ai/z-image/turbo/tiling`) | só cor, sem emenda, no estilo pintado                                      | US$ 0,02 por megapixel (1024² ≈ US$ 0,021; +0,0025 com expansão de prompt) | Saída gerada; o manifesto registra `ia-fal`, `proprietario`, `temporary: true` | Sem altura nem normal reais; IA não é asset final pela direção de arte. |
| **C. Híbrida (recomendada)**               | estrutura do scan (A) + cor pintada (B ou pintura à mão) alinhada à altura | US$ 0 a ~0,02 por camada                                                   | CC0 + saída própria                                                            | Precisa de curadoria para a cor bater com as pedras do relevo.          |

Referência de gasto já feito: lote v1 de 20 imagens ~US$ 0,42; lote v2 ~US$ 0,38. Refazer as 13 camadas em 1024² pela rota B custaria ~US$ 0,30.

**Regra de crédito:** nenhuma chamada paga ao fal sem um OK escrito do responsável para aquele lote. Os hosts do fal são bloqueados na nuvem e na VM de pastas; a geração roda no PC do responsável (Remote Control), com o script fora do Git em `art-source/`.

## 2. Rota A: Poly Haven em lote

1. Escolher materiais por camada (ex.: `cascalho`, `lama`, `terra-rachada`, `folhas`) no site ou pela API pública (`api.polyhaven.com`: `/assets?t=textures&categories=<cat>` lista; `/files/<id>` traz, por mapa, as URLs por resolução e formato). Conferir na resposta o nome de cada mapa (cor difusa, normal **GL**, rugosidade, deslocamento); não adivinhe as chaves.
2. Regras da API: cabeçalho `User-Agent` único e genérico (ex.: `TerrainLayerFetch/1.0`, sem dados pessoais), pouco volume, nada de raspar o site (os termos proíbem _scraping_ sem permissão). O crédito "Powered by Poly Haven" só é exigido de quem usa a API **ao vivo** no produto; baixar offline e embutir os arquivos não exige, mas registre `author: "Poly Haven (CC0)"` no manifesto.
3. Baixar em **1k** para `lite`/`balanced` e **2k** para o `ultra` (o `ultra` em 2048 é alvo do doc 29 §8.2). Guardar os originais em `art-source/terreno-pbr/<camada>/` (fora do jogo).
4. Estilizar a cor (rota C) antes de empacotar.

## 3. Rota B: fal para cor sem emenda

- Modelo: `fal-ai/z-image/turbo/tiling`, `tiling_mode: "both"`, `image_size: "square_hd"` (1024²).
- Prompt: montar com a skill `arte-prompts-ia` (bloco de estilo fixo + bloco negativo); vista de cima, luz chapada e sem sombra direcional (a luz vem do jogo), sem objetos isolados grandes que denunciem repetição.
- Altura a partir só da cor (cinza + passa-alta + desfoque) é aproximação fraca: serve para mistura entre camadas, não para deslocamento.
- Registrar prompt, semente e custo junto do lote em `art-source/`.

## 4. Pré-processar e empacotar

```bash
python -I .claude/skills/terreno-3d-pbr/scripts/cavidade_empacotar.py \
  --cor art-source/terreno-pbr/cascalho/cor_estilizada.png \
  --altura art-source/terreno-pbr/cascalho/altura.png \
  --normal art-source/terreno-pbr/cascalho/normal_gl.png \
  --rugosidade art-source/terreno-pbr/cascalho/rugosidade.png \
  --nome cascalho --saida art-source/terreno-pbr/empacotado --tamanho 1024
```

Saída: `<camada>_cor.png` (sRGB, cor × cavidade) e `<camada>_nar.png` (linear: normal XY, altura, rugosidade). Ajustes: `--relevo-texels` (contraste da cavidade) e `--forca` (0 = sem cavidade). Precisa de Python 3.10+, numpy e Pillow.

Conversão para o jogo:

- `_cor`: WebP com perda (como hoje, `tex_terreno_<camada>.webp`).
- `_nar`: **WebP sem perda ou PNG.** WebP com perda subamostra a cor e estraga dados empacotados (normal e altura viram ruído).
- KTX2/Basis (~4× menos memória de GPU) só depois de confirmar o suporte a array 2D (ver `SKILL.md` §3.3).

## 5. Armadilhas ao carregar no jogo

- O carregador atual (`world-terrain-texture-array.ts`) decodifica por `createImageBitmap` + canvas 2D. Para a `nar`, isso é perigoso: o canvas guarda pixels pré-multiplicados pelo alfa (a rugosidade) e o navegador pode aplicar conversão de cor. Use `premultiplyAlpha: 'none'` e `colorSpaceConversion: 'none'` e, de preferência, um decodificador que entregue bytes crus (WebCodecs `ImageDecoder` ou KTX2). Cubra com spec que compara bytes decodificados com os do arquivo.
- A `nar` é um segundo `RawTexture2DArray` (linear, sem sRGB); a cor continua no array atual.
- **Trocar** a imagem de uma camada existente custa zero em desempenho. **Adicionar** uma 14ª camada custa um 4º atributo de vértice `vec4` (`splatD`, +16 bytes por vértice em todo pedaço e bloco do horizonte), mais uma fatia em cada array (~5 MB por array em 1024 com mips) e o grupo `terrainTilesD`, que já existe no shader. As regras de bioma (`world-biome-ground.model.ts`) também precisam reservar peso para ela.
- Manifesto: um item por lote, com `source` (`terceiro-cc0`, `ia-fal` ou próprio), `license`, `author`, `temporary` e a lista de arquivos; depois `npm run assets:gate`.

## 6. Checklist de entrega de uma camada

1. Rota escolhida e custo (US$ e MB de GPU) escritos no PR.
2. Originais em `art-source/`, empacotados gerados pelo script, sem emenda visível em 3×3.
3. Antes × depois no jogo a 1440×900 e 375×812, perto e longe, com a camada ao lado das vizinhas de bioma.
4. `arte-portao-de-qualidade` aprovado; manifesto atualizado; `assets:gate` limpo.
5. OK do responsável para trocar o visual.
