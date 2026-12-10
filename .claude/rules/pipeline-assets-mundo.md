---
trigger: model_decision
description: Aplique antes de gerar, otimizar ou integrar qualquer asset do mundo aberto (texturas de chão, árvores, plantas, rochas, props e construções), inclusive com IA de modelos 3D ou de imagem.
---

# Pipeline de assets do mundo

Fonte de verdade: [docs/30-guia-de-estilo-do-mundo.md](../../docs/30-guia-de-estilo-do-mundo.md) (direção "Pintado com Relevo", aprovada em 2026-12-10).

- **Créditos:** nunca gaste créditos de geração, texturização ou remalha sem o OK escrito do responsável para aquele lote (o que, ferramenta/modelo, quantidade, custo estimado).
- **Prévia:** toda peça tem prévia visual 2D aprovada pelo responsável antes de qualquer gasto (preferir o app do Gemini dele, sem custo; fal só com pedido explícito).
- **Tripo (economia primeiro):** cenário em H3.0 (15 créditos) e o Blender reduz e faz os LODs de graça; P1.0 (35) só se o H3.0 sair ruim; P2.0 (100, quads e peças separadas) só para personagens modulares e criaturas; número de gerações sempre 1; nunca Textura 4K/8K nem passes extras de textura pagos no cenário; um objeto isolado por geração, fundo branco, sem base de terra. O Tripo não faz chão.
- **Variação:** milhares de plantas saem de poucos modelos base + tint, escala, rotação e vento por instância (`ThinInstances`), num raio por perfil (50 / 35 / 20 m).
- **Estilo:** forma estilizada e legível, cor pintada à mão, relevo leve; paleta ATLAS por bioma; sem contorno em props de cenário.
- **Leve agora, original guardado:** a web só recebe o que roda bem do `lite` ao `ultra` (medido no `PerfHUD`). O arquivo que sai da IA, sem gasto extra, fica em `art-source/` (fora do git) para um remaster futuro feito no Blender, sem gerar de novo.
- **Orçamento web por perfil (ultra / balanced e celular / lite):** árvore 6.000 / 2.500 / 1.000; rocha 1.500 / 800 / 300; tufo de flores 1.500 / 600 / 200; texturas de props 1024² / 512² / 256², terreno, atlas e _trim sheets_ 1024² / 1024² / 512² (2048² só num remaster futuro, com KTX2). Se o teto do `ultra` não rodar bem, o `ultra` usa o LOD do `balanced`. Tabelas completas no doc 30 §4.
- **Formato:** `.glb` com Draco; texturas `.ktx2` quando o carregamento KTX2 estiver ligado, WebP até lá; cada material em `_cor` + `_nar`.
- **Rochas:** triplanar com as camadas do chão (ignorar a UV da IA). **Props:** Smart UV + bake 1024² (reduzido por perfil). Origem no centro da base.
- **Chão:** duas escalas + ruído macro; hex-tiling fora do padrão.
- **Entrada no jogo:** `blender-asset-qa`, `arte-portao-de-qualidade`, manifesto + `npm run assets:gate`, antes × depois a 1440×900 e 375×812.
