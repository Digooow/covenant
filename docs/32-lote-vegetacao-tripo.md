# 32 — Lote de vegetação no Tripo (vegetacao-v2)

> **Status:** proposta, nenhum crédito gasto. **Fase atual: 1, só biomas verdes** (floresta, bosque, campo, campo florido e capins), pedido do responsável em 18/12. Os outros biomas ficam para a fase 2, depois que a fase 1 estiver boa no jogo. Segue o [doc 30](30-guia-de-estilo-do-mundo.md) ("Pintado com Relevo") e a regra [`pipeline-assets-mundo.md`](../.claude/rules/pipeline-assets-mundo.md): nada é gerado sem prévia 2D aprovada e OK escrito do responsável para o lote (o que, ferramenta, quantidade e custo).
>
> **Atualização (2026-12-19):** o responsável decidiu começar pela idealização e gerar os modelos só no fim, e aprovou a [escala real da natureza](design-de-jogo/escala-real-da-natureza.md) e os biomas de [biomas e ecologia](design-de-jogo/biomas-e-ecologia.md) (incluindo arbustos e cactos no deserto). As alturas da tabela do §2 seguem a escala antiga e a lista de itens deve sair daquelas tabelas antes de qualquer geração.
>
> **Atualização (2026-12-22):** o responsável pediu a leva de flores, arbustos e elementos da floresta e escolheu os 16 itens prontos que não são árvore mais 10 sugestões novas (rochas com musgo, seixos, muda, samambaiaçu, bromélia, helicônia, costela-de-adão, hortênsia e azaleia). Ele gera as prévias no Gemini e os modelos no Tripo Studio, no mesmo fluxo das árvores floridas (doc 30 §8.5), e sobe o `.glb` com textura no release `arvores-tripo-ai`. Como nas árvores, os orçamentos da tabela são o ponto de partida: a versão de perto pode subir se o modelo do Tripo pedir.
>
> Plano em JSON (fonte de verdade dos itens, prompts e orçamentos): [`scripts/tripo/lote-vegetacao-v2.json`](../scripts/tripo/lote-vegetacao-v2.json).

## 1. O que falta hoje

As 14 árvores do Tripo (doc 30 §8.5) já cobrem campo, bosque e floresta. O resto da vegetação ainda é do pacote CC0 temporário em `models/env/nature/` ([`world-nature-kit.view.ts`](../apps/web/src/app/features/world-sandbox/services/world-nature-kit.view.ts)):

| Peça no jogo (`SceneryKind`) | Hoje                         | Falta                                            |
| :--------------------------- | :--------------------------- | :----------------------------------------------- |
| `pine`                       | 1 pinheiro Tripo             | variação de coníferas na floresta                |
| `bush`                       | 2 arbustos CC0               | arbustos no estilo, por bioma                    |
| `fern`                       | 1 samambaia e 1 cogumelo CC0 | samambaias, cogumelos, toco e tronco caído       |
| `flowers`                    | 2 grupos de flores CC0       | tufos de flores claras para _tint_ (doc 30 §8.3) |
| `grass` / `tallGrass`        | 2 tufos de capim CC0         | tufos de capim no estilo e capim alto claro      |
| `reed`                       | grama CC0 recolorida         | juncos e taboa de pântano                        |
| `deadTree`                   | 1 árvore retorcida CC0       | árvores mortas de pântano e carbonizada          |
| deserto                      | nenhuma planta               | arbustos secos (decisão de ecologia, §4)         |

O tapete de grama e as florzinhas miúdas continuam feitos por código (doc 30 §8.4) e ficam fora do lote; entram só os tufos de capim que hoje são modelos CC0 (`grass` e `tallGrass`). O Tripo não faz chão: as texturas do solo seguem o fluxo de textura 2D (doc 30 §5.2).

## 2. Itens do lote (37, em duas fases)

O campo `fase` de cada item no plano diz quando ele entra, e `faseAtual` diz qual fase o script usa quando não recebe `--ids`:

- **Fase 1 (agora):** biomas verdes, 29 itens (3 árvores e 26 flores, arbustos, plantas, rochas e peças de chão da floresta).
- **Fase 2 (depois):** pântano, deserto e vulcânico, 8 itens. Só começa quando a fase 1 estiver aprovada no jogo.

Orçamento de cada classe (triângulos `ultra` / `balanced` / `lite`, doc 30 §4.1): árvore 14.000 / 6.500 / 2.400; árvore morta 6.000 / 2.500 / 1.000; arbusto 3.000 / 1.200 / 400; tufo de flores 1.500 / 600 / 200; capim 1.000 / 400 / 150; rocha 4.000 / 1.500 / 600; chão 1.000 / 500 / 200.

| Fase | Bioma         | Item                           | Peça        | Classe       | Altura | Risco |
| ---: | :------------ | :----------------------------- | :---------- | :----------- | -----: | :---- |
|    1 | Floresta      | `floresta-abeto`               | `pine`      | árvore       |   11 m | baixo |
|    1 | Floresta      | `floresta-pinheiro-jovem`      | `pine`      | árvore       |    7 m | baixo |
|    1 | Floresta      | `floresta-faia`                | `tree`      | árvore       |  9,5 m | baixo |
|    1 | Campo         | `campo-arbusto-redondo-a`      | `bush`      | arbusto      |  1,1 m | baixo |
|    1 | Campo         | `campo-arbusto-redondo-b`      | `bush`      | arbusto      |  0,9 m | baixo |
|    1 | Bosque        | `bosque-arbusto-frutinhas`     | `bush`      | arbusto      |  1,2 m | baixo |
|    1 | Floresta      | `floresta-folhas-largas`       | `bush`      | arbusto      |    1 m | médio |
|    1 | Floresta      | `floresta-samambaia-a`         | `fern`      | chão         |  0,8 m | médio |
|    1 | Floresta      | `floresta-samambaia-b`         | `fern`      | chão         |    1 m | médio |
|    1 | Floresta      | `floresta-cogumelos`           | `fern`      | chão         | 0,35 m | baixo |
|    1 | Floresta      | `floresta-tronco-caido`        | novo        | arbusto      |  0,6 m | baixo |
|    1 | Floresta      | `floresta-toco-musgo`          | novo        | chão         |  0,6 m | baixo |
|    1 | Campo florido | `campoFlorido-tufo-tulipas`    | `flowers`   | tufo flores  | 0,45 m | médio |
|    1 | Campo florido | `campoFlorido-tufo-margaridas` | `flowers`   | tufo flores  | 0,35 m | médio |
|    1 | Campo florido | `campoFlorido-tufo-lavanda`    | `flowers`   | tufo flores  |  0,5 m | médio |
|    1 | Campo florido | `campoFlorido-tufo-campanulas` | `flowers`   | tufo flores  |  0,4 m | médio |
|    1 | Campo         | `campo-tufo-capim`             | `grass`     | capim        |  0,5 m | médio |
|    1 | Bosque        | `bosque-tufo-capim-fino`       | `grass`     | capim        | 0,45 m | médio |
|    1 | Capim alto    | `capimAlto-tufo-capim-alto`    | `tallGrass` | capim        |  1,1 m | médio |
|    1 | Floresta      | `floresta-rocha-musgo-a`       | `rock`      | rocha        |  1,2 m | baixo |
|    1 | Floresta      | `floresta-rocha-musgo-b`       | `rock`      | rocha        |  0,7 m | baixo |
|    1 | Floresta      | `floresta-seixos`              | `rock`      | rocha        | 0,25 m | baixo |
|    1 | Floresta      | `floresta-muda`                | `tree`      | arbusto      |  1,6 m | médio |
|    1 | Floresta      | `floresta-samambaia-acu`       | `fern`      | árvore       |  4,5 m | médio |
|    1 | Floresta      | `floresta-bromelia`            | `fern`      | chão         |  0,5 m | baixo |
|    1 | Floresta      | `floresta-heliconia`           | `fern`      | arbusto      |  1,6 m | médio |
|    1 | Floresta      | `floresta-costela-de-adao`     | `fern`      | arbusto      |  1,2 m | baixo |
|    1 | Bosque        | `bosque-hortensia`             | `bush`      | arbusto      |  1,1 m | baixo |
|    1 | Bosque        | `bosque-azaleia`               | `bush`      | arbusto      |  0,9 m | baixo |
|    2 | Pântano       | `pantano-arvore-morta-a`       | `deadTree`  | árvore morta |    5 m | médio |
|    2 | Pântano       | `pantano-arvore-morta-b`       | `deadTree`  | árvore morta |  3,5 m | baixo |
|    2 | Vulcânico     | `vulcanico-arvore-carbonizada` | `deadTree`  | árvore morta |    4 m | baixo |
|    2 | Pântano       | `pantano-arbusto`              | `bush`      | arbusto      |  0,9 m | baixo |
|    2 | Deserto       | `deserto-arbusto-seco-a`       | `bush`      | arbusto      |  0,7 m | médio |
|    2 | Deserto       | `deserto-tufo-seco-b`          | `bush`      | capim        |  0,6 m | médio |
|    2 | Pântano       | `pantano-taboa`                | `reed`      | capim        |  1,2 m | alto  |
|    2 | Pântano       | `pantano-juncos`               | `reed`      | capim        |  0,9 m | alto  |

Risco médio ou alto = peças finas (galhos, caules, lâminas) que podem quebrar ao reduzir. Se o H3.0 sair ruim nessas, a regra é refazer só aquela peça no P1.0.

Flores, hortênsia, azaleia e o capim alto saem em cor clara (creme, palha ou lilás bem claro) para virar várias cores por _tint_ por instância.

## 3. Custo

- **Studio (assinatura):** H3.0 com 1 geração e textura padrão = 15 créditos por item (doc 30 §8.2). **Fase 1 (29 itens): 435 créditos**, dos quais a leva de 22/12 sem as 3 árvores (26 itens) dá **390**. Reserva para refazer até 4 peças finas no P1.0 (35 cada): +140, teto de **575**. A fase 2 (8 itens) soma mais 120 depois; as duas juntas dão 555.
- **API (script):** a página de preços da API não lista o v3.0; o H3.1 com textura padrão custa ¥2,10 = **30 créditos de API** (1 crédito = ¥0,07). **Teto da fase 1 pela API: 870 créditos (≈ ¥61).** O script grava o gasto real de cada tarefa (`credits_consumed`) e para antes de passar do teto dado.
- **A confirmar na conta:** a documentação da API não diz se o saldo da API é o mesmo da assinatura do Studio. Antes de usar o script, ver no painel do Tripo se a chave de API gasta do saldo da assinatura. Se não gastar, o caminho barato é gerar pelo Studio web (§4, caminho A).

## 4. Como rodar (versão local)

1. **Prévias 2D (sem custo):** `npm run assets:tripo-lote -- --prompts` imprime o prompt de cada item da fase atual (bloco de estilo + assunto + negativo). `--fase 2` ou `--fase todas` troca a seleção. Gerar no app do Gemini e salvar em `art-source/tripo-vegetacao/v2/previas/<id>.png` (fora do git). Para um item só: `-- --prompts --ids floresta-abeto`.
2. **Aprovação:** o responsável aprova as prévias e o teto do lote. Para cada prévia aprovada, `"previaAprovada": true` no plano.
3. **Geração (gasta crédito, só com o OK):**
   - **Caminho A, Studio web:** imagem → 3D, H3.0, 1 geração, textura padrão (sem 4K/8K), privacidade ligada. Baixar o `.glb` como `art-source/tripo-vegetacao/v2/<id>.glb`.
   - **Caminho B, API:** com `TRIPO_API_KEY` no ambiente do PC, começar por um piloto de 1 ou 2 itens para conferir preço e qualidade: `npm run assets:tripo-lote -- --ids campo-arbusto-redondo-a --run --max-credits 30`. Sem `--run` o script só mostra o resumo. Uma tarefa já criada nunca é criada de novo: rodar outra vez só retoma a espera e o download (registro em `art-source/tripo-vegetacao/v2/registro.json`).
4. **LODs web (sem custo):** `npm run assets:tripo-vegetacao` gera `ultra` / `balanced` / `lite` de cada original baixado, com o orçamento da classe (Blender + gltfpack, mesmo pipeline das árvores em [`tripo-lod-lib.mjs`](../scripts/blender/tripo-lod-lib.mjs)). Para um item: `-- scripts/tripo/lote-vegetacao-v2.json floresta-abeto`.
5. **Portão:** `blender-asset-qa`, `arte-portao-de-qualidade`, entradas no `asset-manifest.json` + `npm run assets:gate`.
6. **No jogo (PR de código separado, depois dos modelos aprovados):** trocar os modelos CC0 no catálogo de `world-nature-kit.view.ts`, antes × depois a 1440×900 e 375×812. Itens `novo` (tronco caído, toco) e, na fase 2, os arbustos do deserto pedem mudança de ecologia em [`world-biome-catalog.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-biome-catalog.model.ts): hoje o deserto não tem planta (decisão do responsável).

## 5. Arquivos

```text
art-source/tripo-vegetacao/v2/previas/<id>.png       prévias aprovadas (fora do git)
art-source/tripo-vegetacao/v2/<id>.glb               original do Tripo (fora do git)
art-source/tripo-vegetacao/v2/registro.json          tarefas e créditos gastos (fora do git)
apps/web/public/assets/game/<saida>-<perfil>.glb      LODs web (saída de cada item no plano)
```
