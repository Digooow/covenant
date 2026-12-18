# 32 — Lote de vegetação no Tripo (vegetacao-v2)

> **Status:** proposta, nenhum crédito gasto. Segue o [doc 30](30-guia-de-estilo-do-mundo.md) ("Pintado com Relevo") e a regra [`pipeline-assets-mundo.md`](../.claude/rules/pipeline-assets-mundo.md): nada é gerado sem prévia 2D aprovada e OK escrito do responsável para o lote (o que, ferramenta, quantidade e custo).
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
| `reed`                       | grama CC0 recolorida         | juncos e taboa de pântano                        |
| `deadTree`                   | 1 árvore retorcida CC0       | árvores mortas de pântano e carbonizada          |
| deserto                      | nenhuma planta               | arbustos secos (decisão de ecologia, §4)         |

Grama e florzinhas miúdas continuam feitas por código (doc 30 §8.4) e ficam fora do lote. O Tripo não faz chão: as texturas do solo seguem o fluxo de textura 2D (doc 30 §5.2).

## 2. Itens do lote (24)

Orçamento de cada classe (triângulos `ultra` / `balanced` / `lite`, doc 30 §4.1): árvore 14.000 / 6.500 / 2.400; árvore morta 6.000 / 2.500 / 1.000; arbusto 3.000 / 1.200 / 400; tufo de flores 1.500 / 600 / 200; capim 1.000 / 400 / 150; chão 1.000 / 500 / 200.

| Bioma         | Item                           | Peça       | Classe       | Altura | Risco |
| :------------ | :----------------------------- | :--------- | :----------- | -----: | :---- |
| Floresta      | `floresta-abeto`               | `pine`     | árvore       |   11 m | baixo |
| Floresta      | `floresta-pinheiro-jovem`      | `pine`     | árvore       |    7 m | baixo |
| Floresta      | `floresta-faia`                | `tree`     | árvore       |  9,5 m | baixo |
| Pântano       | `pantano-arvore-morta-a`       | `deadTree` | árvore morta |    5 m | médio |
| Pântano       | `pantano-arvore-morta-b`       | `deadTree` | árvore morta |  3,5 m | baixo |
| Vulcânico     | `vulcanico-arvore-carbonizada` | `deadTree` | árvore morta |    4 m | baixo |
| Campo         | `campo-arbusto-redondo-a`      | `bush`     | arbusto      |  1,1 m | baixo |
| Campo         | `campo-arbusto-redondo-b`      | `bush`     | arbusto      |  0,9 m | baixo |
| Bosque        | `bosque-arbusto-frutinhas`     | `bush`     | arbusto      |  1,2 m | baixo |
| Floresta      | `floresta-folhas-largas`       | `bush`     | arbusto      |    1 m | médio |
| Pântano       | `pantano-arbusto`              | `bush`     | arbusto      |  0,9 m | baixo |
| Deserto       | `deserto-arbusto-seco-a`       | `bush`     | arbusto      |  0,7 m | médio |
| Deserto       | `deserto-tufo-seco-b`          | `bush`     | capim        |  0,6 m | médio |
| Floresta      | `floresta-samambaia-a`         | `fern`     | chão         |  0,8 m | médio |
| Floresta      | `floresta-samambaia-b`         | `fern`     | chão         |    1 m | médio |
| Floresta      | `floresta-cogumelos`           | `fern`     | chão         | 0,35 m | baixo |
| Floresta      | `floresta-tronco-caido`        | novo       | arbusto      |  0,6 m | baixo |
| Floresta      | `floresta-toco-musgo`          | novo       | chão         |  0,6 m | baixo |
| Campo florido | `campoFlorido-tufo-tulipas`    | `flowers`  | tufo flores  | 0,45 m | médio |
| Campo florido | `campoFlorido-tufo-margaridas` | `flowers`  | tufo flores  | 0,35 m | médio |
| Campo florido | `campoFlorido-tufo-lavanda`    | `flowers`  | tufo flores  |  0,5 m | médio |
| Campo florido | `campoFlorido-tufo-campanulas` | `flowers`  | tufo flores  |  0,4 m | médio |
| Pântano       | `pantano-taboa`                | `reed`     | capim        |  1,2 m | alto  |
| Pântano       | `pantano-juncos`               | `reed`     | capim        |  0,9 m | alto  |

Risco médio ou alto = peças finas (galhos, caules, lâminas) que podem quebrar ao reduzir. Se o H3.0 sair ruim nessas, a regra é refazer só aquela peça no P1.0.

Flores saem em cor clara (creme ou lilás bem claro) para virar várias cores por _tint_ por instância.

## 3. Custo

- **Studio (assinatura):** H3.0 com 1 geração e textura padrão = 15 créditos por item (doc 30 §8.2). Lote inteiro: **360 créditos**. Reserva para refazer até 4 peças finas no P1.0 (35 cada): +140, teto de **500**.
- **API (script):** a página de preços da API não lista o v3.0; o H3.1 com textura padrão custa ¥2,10 = **30 créditos de API** (1 crédito = ¥0,07). Teto do lote inteiro pela API: **720 créditos (≈ ¥50)**. O script grava o gasto real de cada tarefa (`credits_consumed`) e para antes de passar do teto dado.
- **A confirmar na conta:** a documentação da API não diz se o saldo da API é o mesmo da assinatura do Studio. Antes de usar o script, ver no painel do Tripo se a chave de API gasta do saldo da assinatura. Se não gastar, o caminho barato é gerar pelo Studio web (§4, caminho A).

## 4. Como rodar (versão local)

1. **Prévias 2D (sem custo):** `npm run assets:tripo-lote -- --prompts` imprime o prompt de cada item (bloco de estilo + assunto + negativo). Gerar no app do Gemini e salvar em `art-source/tripo-vegetacao/v2/previas/<id>.png` (fora do git). Para um item só: `-- --prompts --ids floresta-abeto`.
2. **Aprovação:** o responsável aprova as prévias e o teto do lote. Para cada prévia aprovada, `"previaAprovada": true` no plano.
3. **Geração (gasta crédito, só com o OK):**
   - **Caminho A, Studio web:** imagem → 3D, H3.0, 1 geração, textura padrão (sem 4K/8K), privacidade ligada. Baixar o `.glb` como `art-source/tripo-vegetacao/v2/<id>.glb`.
   - **Caminho B, API:** com `TRIPO_API_KEY` no ambiente do PC, começar por um piloto de 1 ou 2 itens para conferir preço e qualidade: `npm run assets:tripo-lote -- --ids campo-arbusto-redondo-a --run --max-credits 30`. Sem `--run` o script só mostra o resumo. Uma tarefa já criada nunca é criada de novo: rodar outra vez só retoma a espera e o download (registro em `art-source/tripo-vegetacao/v2/registro.json`).
4. **LODs web (sem custo):** `npm run assets:tripo-vegetacao` gera `ultra` / `balanced` / `lite` de cada original baixado, com o orçamento da classe (Blender + gltfpack, mesmo pipeline das árvores em [`tripo-lod-lib.mjs`](../scripts/blender/tripo-lod-lib.mjs)). Para um item: `-- scripts/tripo/lote-vegetacao-v2.json floresta-abeto`.
5. **Portão:** `blender-asset-qa`, `arte-portao-de-qualidade`, entradas no `asset-manifest.json` + `npm run assets:gate`.
6. **No jogo (PR de código separado, depois dos modelos aprovados):** trocar os modelos CC0 no catálogo de `world-nature-kit.view.ts`, antes × depois a 1440×900 e 375×812. Itens `novo` (tronco caído, toco) e os arbustos do deserto pedem mudança de ecologia em [`world-biome-catalog.model.ts`](../apps/web/src/app/features/world-sandbox/services/world-biome-catalog.model.ts): hoje o deserto não tem planta (decisão do responsável).

## 5. Arquivos

```text
art-source/tripo-vegetacao/v2/previas/<id>.png       prévias aprovadas (fora do git)
art-source/tripo-vegetacao/v2/<id>.glb               original do Tripo (fora do git)
art-source/tripo-vegetacao/v2/registro.json          tarefas e créditos gastos (fora do git)
apps/web/public/assets/game/<saida>-<perfil>.glb      LODs web (saída de cada item no plano)
```
